import type { AwsResource, LineageCluster } from "@/types/reaper";
import { roundUsd } from "@/lib/pricing";

const DEPLOYMENT_WINDOW_MS = 15 * 60 * 1000; // 15-minute CloudTrail correlation window

interface ClusterSeed {
  id: string;
  parentName: string;
  parentType: LineageCluster["parentType"];
  parentStatus: LineageCluster["parentStatus"];
  region: string;
  correlationMethod: LineageCluster["correlationMethod"];
  actor?: string;
  timestamps: number[];
  resourceIds: string[];
}

function extractTagParent(tags: Record<string, string>): {
  parentName: string;
  parentType: LineageCluster["parentType"];
} | null {
  if (tags["aws:eks:cluster-name"]) {
    return { parentName: tags["aws:eks:cluster-name"], parentType: "EKS_CLUSTER" };
  }
  const k8sKey = Object.keys(tags).find((k) => k.startsWith("kubernetes.io/cluster/"));
  if (k8sKey) {
    return {
      parentName: k8sKey.replace("kubernetes.io/cluster/", ""),
      parentType: "EKS_CLUSTER",
    };
  }
  if (tags["aws:cloudformation:stack-name"]) {
    return {
      parentName: tags["aws:cloudformation:stack-name"],
      parentType: "CLOUDFORMATION_STACK",
    };
  }
  if (tags["sagemaker:domain-arn"] || tags["SageMakerDomain"]) {
    return {
      parentName: tags["SageMakerDomain"] ?? tags["sagemaker:domain-arn"].split("/").pop() ?? "sagemaker-domain",
      parentType: "SAGEMAKER_DOMAIN",
    };
  }
  if (tags["Project"]) {
    return {
      parentName: tags["Environment"] ? `${tags["Project"]} (${tags["Environment"]})` : tags["Project"],
      parentType: "EC2_DEPLOYMENT",
    };
  }
  return null;
}

/**
 * Reconstructs parent-to-child lineage clusters using IaC/AWS system tags
 * and CloudTrail creation actor + deployment timestamp window correlation,
 * and populates dependency edges (blockedByIds / blocksIds).
 */
export function reconstructLineageAndDependencies(resources: AwsResource[]): {
  resources: AwsResource[];
  clusters: LineageCluster[];
} {
  const activeResources = resources.filter((r) => !r.deleted);
  const byId = new Map(resources.map((r) => [r.id, { ...r, blockedByIds: [...r.blockedByIds], blocksIds: [...r.blocksIds] }]));

  // 1. Wire deterministic AWS dependency edges among non-deleted resources
  for (const res of byId.values()) {
    if (res.deleted) continue;

    // ENI -> Security Groups: ENI must be deleted BEFORE its attached Security Groups
    if (res.type === "ENI" && res.securityGroupIds?.length) {
      for (const sgId of res.securityGroupIds) {
        const sg = byId.get(sgId);
        if (sg && !sg.deleted && !sg.blockedByIds.includes(res.id)) {
          sg.blockedByIds.push(res.id);
        }
      }
    }

    // SG cross-reference: if sgA is referenced by sgB, sgB (or revoking sgB's rule) precedes sgA
    if (res.type === "SECURITY_GROUP" && res.referencedBySecurityGroupIds?.length) {
      for (const refSgId of res.referencedBySecurityGroupIds) {
        const refSg = byId.get(refSgId);
        if (refSg && !refSg.deleted && !res.blockedByIds.includes(refSg.id)) {
          res.blockedByIds.push(refSg.id);
        }
      }
    }

    // EIP -> NAT Gateway: Enforce Tier 1 (EIP) before Tier 2 (NAT Gateway) when linked
    if (res.type === "EIP" && res.attachedResourceId) {
      const nat = byId.get(res.attachedResourceId);
      if (nat && nat.type === "NAT_GATEWAY" && !nat.deleted && !nat.blockedByIds.includes(res.id)) {
        nat.blockedByIds.push(res.id);
      }
    }
  }

  // Compute reverse blocksIds edges
  for (const res of byId.values()) {
    res.blocksIds = [];
  }
  for (const res of byId.values()) {
    if (res.deleted) continue;
    for (const blockerId of res.blockedByIds) {
      const blocker = byId.get(blockerId);
      if (blocker && !blocker.deleted && !blocker.blocksIds.includes(res.id)) {
        blocker.blocksIds.push(res.id);
      }
    }
  }

  // 2. Reconstruct Lineage Clusters (Phase A: Tag attribution, Phase B: CloudTrail deployment window)
  const clusterSeeds: ClusterSeed[] = [];

  for (const res of byId.values()) {
    const tagParent = extractTagParent(res.tags);
    const createdMs = Date.parse(res.cloudTrail?.eventTime ?? res.createdAt) || Date.now();
    const actor = res.cloudTrail?.username ?? res.cloudTrail?.iamRoleArn;

    // Protected / active production resources get grouped under Active Production Workload if no deleted parent
    if (!res.isOrphan) {
      const prodParentName = tagParent?.parentName ?? "prod-core-workload";
      let seed = clusterSeeds.find(
        (c) => c.parentStatus === "ACTIVE" && c.region === res.region && c.parentName === prodParentName
      );
      if (!seed) {
        seed = {
          id: `cluster-active-${res.region}-${prodParentName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
          parentName: prodParentName,
          parentType: tagParent?.parentType ?? "ACTIVE_PROD",
          parentStatus: "ACTIVE",
          region: res.region,
          correlationMethod: tagParent ? "SYSTEM_TAG" : "CLOUDTRAIL_WINDOW",
          actor,
          timestamps: [createdMs],
          resourceIds: [],
        };
        clusterSeeds.push(seed);
      }
      seed.resourceIds.push(res.id);
      seed.timestamps.push(createdMs);
      res.lineageClusterId = seed.id;
      res.inferredParentName = seed.parentName;
      res.inferredParentType = seed.parentType;
      continue;
    }

    if (tagParent) {
      let seed = clusterSeeds.find(
        (c) =>
          c.parentStatus === "DELETED" &&
          c.region === res.region &&
          c.parentName === tagParent.parentName
      );
      if (!seed) {
        seed = {
          id: `cluster-${res.region}-${tagParent.parentName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
          parentName: tagParent.parentName,
          parentType: tagParent.parentType,
          parentStatus: "DELETED",
          region: res.region,
          correlationMethod: res.cloudTrail ? "HYBRID" : "SYSTEM_TAG",
          actor,
          timestamps: [createdMs],
          resourceIds: [],
        };
        clusterSeeds.push(seed);
      } else {
        if (res.cloudTrail && seed.correlationMethod === "SYSTEM_TAG") {
          seed.correlationMethod = "HYBRID";
        }
        if (!seed.actor && actor) seed.actor = actor;
      }
      seed.resourceIds.push(res.id);
      seed.timestamps.push(createdMs);
      res.lineageClusterId = seed.id;
      res.inferredParentName = seed.parentName;
      res.inferredParentType = seed.parentType;
      continue;
    }

    // Phase B: CloudTrail actor + deployment timestamp window correlation
    if (actor) {
      let seed = clusterSeeds.find(
        (c) =>
          c.parentStatus === "DELETED" &&
          c.region === res.region &&
          c.actor === actor &&
          c.timestamps.some((t) => Math.abs(t - createdMs) <= DEPLOYMENT_WINDOW_MS)
      );

      if (!seed) {
        const shortActor = actor.split("/").pop() ?? actor;
        seed = {
          id: `cluster-ct-${res.region}-${shortActor.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Math.floor(createdMs / DEPLOYMENT_WINDOW_MS)}`,
          parentName: `deployment:${shortActor}`,
          parentType: "EC2_DEPLOYMENT",
          parentStatus: "DELETED",
          region: res.region,
          correlationMethod: "CLOUDTRAIL_WINDOW",
          actor,
          timestamps: [createdMs],
          resourceIds: [],
        };
        clusterSeeds.push(seed);
      }
      seed.resourceIds.push(res.id);
      seed.timestamps.push(createdMs);
      res.lineageClusterId = seed.id;
      res.inferredParentName = seed.parentName;
      res.inferredParentType = seed.parentType;
      continue;
    }

    // Fallback: Unattributed orphans in region
    let unattr = clusterSeeds.find(
      (c) => c.parentType === "UNATTRIBUTED" && c.region === res.region
    );
    if (!unattr) {
      unattr = {
        id: `cluster-unattributed-${res.region}`,
        parentName: `unattributed-${res.region}`,
        parentType: "UNATTRIBUTED",
        parentStatus: "DELETED",
        region: res.region,
        correlationMethod: "CLOUDTRAIL_WINDOW",
        timestamps: [createdMs],
        resourceIds: [],
      };
      clusterSeeds.push(unattr);
    }
    unattr.resourceIds.push(res.id);
    unattr.timestamps.push(createdMs);
    res.lineageClusterId = unattr.id;
    res.inferredParentName = unattr.parentName;
    res.inferredParentType = unattr.parentType;
  }

  // Second pass: if an untagged CloudTrail resource falls inside an existing tagged cluster's
  // actor + 15-min deployment window in the same region, merge it into that parent cluster!
  const taggedSeeds = clusterSeeds.filter(
    (c) => c.parentStatus === "DELETED" && c.correlationMethod !== "CLOUDTRAIL_WINDOW" && c.actor
  );
  const ctOnlySeeds = clusterSeeds.filter((c) => c.correlationMethod === "CLOUDTRAIL_WINDOW");

  for (const ctSeed of ctOnlySeeds) {
    if (!ctSeed.actor) continue;
    const ctTime = ctSeed.timestamps[0];
    const match = taggedSeeds.find(
      (ts) =>
        ts.region === ctSeed.region &&
        ts.actor === ctSeed.actor &&
        ts.timestamps.some((t) => Math.abs(t - ctTime) <= DEPLOYMENT_WINDOW_MS)
    );
    if (match) {
      match.correlationMethod = "HYBRID";
      for (const rId of ctSeed.resourceIds) {
        if (!match.resourceIds.includes(rId)) match.resourceIds.push(rId);
        const r = byId.get(rId);
        if (r) {
          r.lineageClusterId = match.id;
          r.inferredParentName = match.parentName;
          r.inferredParentType = match.parentType;
        }
      }
      match.timestamps.push(...ctSeed.timestamps);
      ctSeed.resourceIds = [];
    }
  }

  const finalClusters: LineageCluster[] = clusterSeeds
    .filter((c) => c.resourceIds.length > 0)
    .map((c) => {
      const minTs = Math.min(...c.timestamps);
      const maxTs = Math.max(...c.timestamps);
      const clusterResources = c.resourceIds
        .map((id) => byId.get(id))
        .filter((r): r is AwsResource => Boolean(r) && !r!.deleted);

      const totalMonthlyWasteUsd = roundUsd(
        clusterResources
          .filter((r) => r.isOrphan && !r.snoozedUntil)
          .reduce((acc, r) => acc + r.monthlyCostUsd, 0)
      );
      const orphanCount = clusterResources.filter((r) => r.isOrphan).length;

      return {
        id: c.id,
        parentName: c.parentName,
        parentType: c.parentType,
        parentStatus: c.parentStatus,
        region: c.region,
        correlationMethod: c.correlationMethod,
        actor: c.actor,
        deploymentWindowStart: new Date(minTs).toISOString(),
        deploymentWindowEnd: new Date(maxTs).toISOString(),
        resourceIds: c.resourceIds,
        totalMonthlyWasteUsd,
        orphanCount,
      };
    });

  // Preserve original order of resources updated with lineage & dependencies
  const updatedResources = activeResources
    .map((orig) => byId.get(orig.id)!)
    .concat(resources.filter((r) => r.deleted).map((r) => byId.get(r.id)!));

  return {
    resources: updatedResources,
    clusters: finalClusters,
  };
}
