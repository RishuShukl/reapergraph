import type {
  AwsResource,
  DryRunResult,
  ResourceType,
  ScanMode,
  TeardownStep,
} from "@/types/reaper";
import { calculateAnnualCostUsd, roundUsd } from "@/lib/pricing";

/**
 * Strict teardown phase tiers (Topological Priority):
 * 1. Disassociate/Release Elastic IPs
 * 2. Delete NAT Gateways
 * 3. Detach/Delete ENIs
 * 4. Revoke cross-references & Delete Security Groups
 * 5. Create EBS Snapshot (if toggled) -> Delete EBS Volumes
 * 6. Delete CloudWatch Log Groups
 */
export const TEARDOWN_TIER: Record<ResourceType, number> = {
  EIP: 1,
  NAT_GATEWAY: 2,
  ENI: 3,
  SECURITY_GROUP: 4,
  EBS_VOLUME: 5,
  LOG_GROUP: 6,
};

export interface TeardownOptions {
  resourceIds: string[];
  snapshotOverrides?: Record<string, boolean>; // resourceId -> createSnapshotFirst
  overrideProtection?: boolean;
  protectionConfirmation?: string; // Must equal "CONFIRM_OVERRIDE" when overrideProtection is true
  mode: ScanMode;
}

function buildApiAndCliForResource(
  res: AwsResource,
  createSnapshotFirst: boolean
): { action: string; apiCalls: string[]; awsCliCommands: string[] } {
  switch (res.type) {
    case "EIP": {
      const cmds: string[] = [];
      const apis: string[] = [];
      if (res.associationId) {
        apis.push(`ec2:DisassociateAddress(${res.associationId})`);
        cmds.push(
          `aws ec2 disassociate-address --association-id ${res.associationId} --region ${res.region}`
        );
      }
      apis.push(`ec2:ReleaseAddress(${res.allocationId ?? res.id})`);
      cmds.push(
        `aws ec2 release-address --allocation-id ${res.allocationId ?? res.id} --region ${res.region}`
      );
      return {
        action: res.associationId ? "Disassociate & Release Elastic IP" : "Release Unassociated Elastic IP",
        apiCalls: apis,
        awsCliCommands: cmds,
      };
    }

    case "NAT_GATEWAY":
      return {
        action: "Delete Idle NAT Gateway",
        apiCalls: [`ec2:DeleteNatGateway(${res.id})`],
        awsCliCommands: [
          `aws ec2 delete-nat-gateway --nat-gateway-id ${res.id} --region ${res.region}`,
        ],
      };

    case "ENI":
      return {
        action: "Delete Orphaned Network Interface (ENI)",
        apiCalls: [`ec2:DeleteNetworkInterface(${res.id})`],
        awsCliCommands: [
          `aws ec2 delete-network-interface --network-interface-id ${res.id} --region ${res.region}`,
        ],
      };

    case "SECURITY_GROUP": {
      const apis: string[] = [];
      const cmds: string[] = [];
      if ((res.referencedBySecurityGroupIds?.length ?? 0) > 0 || (res.referencesSecurityGroupIds?.length ?? 0) > 0) {
        apis.push(`ec2:RevokeSecurityGroupIngress/Egress(${res.id})`);
        cmds.push(
          `# Revoke cross-referenced rules for ${res.id} before deletion`,
          `aws ec2 describe-security-groups --group-ids ${res.id} --region ${res.region} --query 'SecurityGroups[0].IpPermissions' > /tmp/${res.id}-ingress.json || true`
        );
        for (const refId of res.referencedBySecurityGroupIds ?? []) {
          apis.push(`ec2:RevokeSecurityGroupIngress(${refId} -> ${res.id})`);
          cmds.push(
            `aws ec2 revoke-security-group-ingress --group-id ${refId} --source-group ${res.id} --protocol all --region ${res.region} || true`
          );
        }
      }
      apis.push(`ec2:DeleteSecurityGroup(${res.id})`);
      cmds.push(
        `aws ec2 delete-security-group --group-id ${res.id} --region ${res.region}`
      );
      return {
        action:
          apis.length > 1
            ? "Revoke Cross-References & Delete Security Group"
            : "Delete Orphaned Security Group",
        apiCalls: apis,
        awsCliCommands: cmds,
      };
    }

    case "EBS_VOLUME": {
      const apis: string[] = [];
      const cmds: string[] = [];
      if (createSnapshotFirst) {
        apis.push(`ec2:CreateSnapshot(${res.id})`);
        cmds.push(
          `aws ec2 create-snapshot --volume-id ${res.id} --description "ReaperGraph pre-delete backup for ${res.name}" --region ${res.region}`
        );
      }
      apis.push(`ec2:DeleteVolume(${res.id})`);
      cmds.push(`aws ec2 delete-volume --volume-id ${res.id} --region ${res.region}`);
      return {
        action: createSnapshotFirst
          ? "Create EBS Snapshot -> Delete EBS Volume"
          : "Delete Unattached EBS Volume",
        apiCalls: apis,
        awsCliCommands: cmds,
      };
    }

    case "LOG_GROUP":
      return {
        action: "Delete Stale CloudWatch Log Group",
        apiCalls: [`logs:DeleteLogGroup(${res.id})`],
        awsCliCommands: [
          `aws logs delete-log-group --log-group-name "${res.id}" --region ${res.region}`,
        ],
      };
  }
}

/**
 * Computes a dependency-ordered teardown DAG using Kahn's topological sort
 * paired with a strict priority queue ordered by TEARDOWN_TIER (1..6).
 */
export function buildTeardownPlan(
  allResources: AwsResource[],
  options: TeardownOptions
): DryRunResult {
  const dryRunId = `dryrun-${Date.now().toString(36)}`;
  const timestamp = new Date().toISOString();
  const byId = new Map(allResources.filter((r) => !r.deleted).map((r) => [r.id, r]));

  const blockedOrProtected: DryRunResult["blockedOrProtected"] = [];
  const autoAddedDependencies: DryRunResult["autoAddedDependencies"] = [];
  const notes: string[] = [];

  const allowProtectedOverride =
    options.overrideProtection === true &&
    options.protectionConfirmation === "CONFIRM_OVERRIDE";

  if (options.overrideProtection && !allowProtectedOverride) {
    notes.push(
      "Protection override requested without valid confirmation token ('CONFIRM_OVERRIDE'); protected resources remain locked."
    );
  }

  // Filter requested resources & enforce protection guardrails
  const selectedSet = new Set<string>();
  for (const id of options.resourceIds) {
    const res = byId.get(id);
    if (!res) {
      blockedOrProtected.push({
        resourceId: id,
        name: id,
        reason: "Resource not found or already deleted",
      });
      continue;
    }
    if (res.confidence === "IN_USE_PROTECTED" && !allowProtectedOverride) {
      blockedOrProtected.push({
        resourceId: res.id,
        name: res.name,
        reason:
          res.protectionReasons.join("; ") ||
          "Resource is IN_USE_PROTECTED (requires explicit override confirmation)",
      });
      continue;
    }
    selectedSet.add(res.id);
  }

  // Resolve transitive dependencies: if selected node depends on a non-selected orphan blocker, auto-add
  // or if it depends on a PROTECTED blocker, block the selected node to prevent DependencyViolation!
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of Array.from(selectedSet)) {
      const res = byId.get(id)!;
      for (const blockerId of res.blockedByIds) {
        const blocker = byId.get(blockerId);
        if (!blocker || blocker.deleted) continue;

        if (!selectedSet.has(blockerId)) {
          if (blocker.confidence === "IN_USE_PROTECTED" && !allowProtectedOverride) {
            // Cannot delete res because its blocker is protected!
            selectedSet.delete(id);
            blockedOrProtected.push({
              resourceId: res.id,
              name: res.name,
              reason: `Blocked by protected dependency ${blocker.id} (${blocker.name})`,
            });
            changed = true;
            break;
          } else {
            selectedSet.add(blockerId);
            autoAddedDependencies.push({
              resourceId: blocker.id,
              name: blocker.name,
              requiredForId: res.id,
            });
            changed = true;
          }
        }
      }
    }
  }

  // Kahn's topological sort with priority tier tie-breaking:
  // Edge: blocker -> res (blocker MUST execute before res)
  const nodes = Array.from(selectedSet).map((id) => byId.get(id)!);
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  for (const n of nodes) {
    inDegree.set(n.id, 0);
    adjacency.set(n.id, []);
  }

  for (const n of nodes) {
    for (const blockerId of n.blockedByIds) {
      if (selectedSet.has(blockerId)) {
        inDegree.set(n.id, (inDegree.get(n.id) ?? 0) + 1);
        adjacency.get(blockerId)!.push(n.id);
      }
    }
  }

  // Available nodes (inDegree == 0), always pick lowest TEARDOWN_TIER first, then ID for determinism
  const available: AwsResource[] = nodes.filter((n) => (inDegree.get(n.id) ?? 0) === 0);
  const sortAvailable = () =>
    available.sort((a, b) => {
      const tierDiff = TEARDOWN_TIER[a.type] - TEARDOWN_TIER[b.type];
      if (tierDiff !== 0) return tierDiff;
      return a.id.localeCompare(b.id);
    });

  const ordered: AwsResource[] = [];
  while (available.length > 0) {
    sortAvailable();
    const current = available.shift()!;
    ordered.push(current);

    for (const dependentId of adjacency.get(current.id) ?? []) {
      const nextDeg = (inDegree.get(dependentId) ?? 1) - 1;
      inDegree.set(dependentId, nextDeg);
      if (nextDeg === 0) {
        available.push(byId.get(dependentId)!);
      }
    }
  }

  // Cycle breaker (e.g. mutual SG-to-SG reference): break cycle by tier and emit revoke warning
  if (ordered.length < nodes.length) {
    const remaining = nodes
      .filter((n) => !ordered.some((o) => o.id === n.id))
      .sort((a, b) => TEARDOWN_TIER[a.type] - TEARDOWN_TIER[b.type]);
    ordered.push(...remaining);
    notes.push(
      "Mutual Security Group reference cycle detected; cross-reference revocation commands inserted prior to deletion."
    );
  }

  const stepIndexById = new Map<string, number>();
  ordered.forEach((n, idx) => stepIndexById.set(n.id, idx + 1));

  let snapshotsPlanned = 0;
  const steps: TeardownStep[] = ordered.map((res, idx) => {
    const stepOrder = idx + 1;
    const createSnapshotFirst =
      res.type === "EBS_VOLUME"
        ? options.snapshotOverrides?.[res.id] ?? res.recommendedSnapshot
        : false;
    if (createSnapshotFirst) snapshotsPlanned += 1;

    const { action, apiCalls, awsCliCommands } = buildApiAndCliForResource(
      res,
      createSnapshotFirst
    );

    const dependsOnResourceIds = res.blockedByIds.filter((id) => selectedSet.has(id));
    const dependsOnCompletedSteps = dependsOnResourceIds
      .map((id) => stepIndexById.get(id))
      .filter((s): s is number => typeof s === "number");

    return {
      stepOrder,
      phaseTier: TEARDOWN_TIER[res.type],
      resourceId: res.id,
      resourceName: res.name,
      resourceType: res.type,
      region: res.region,
      action,
      apiCalls,
      awsCliCommands,
      createSnapshotFirst,
      dependsOnCompletedSteps,
      dependsOnResourceIds,
      monthlySavingsUsd: res.monthlyCostUsd,
      confidence: res.confidence,
      warning:
        res.confidence === "IN_USE_PROTECTED"
          ? "OVERRIDE ACTIVE: Protected resource targeted via explicit confirmation"
          : undefined,
    };
  });

  const projectedMonthlySavingsUsd = roundUsd(
    steps.reduce((sum, s) => sum + s.monthlySavingsUsd, 0)
  );
  const projectedAnnualSavingsUsd = calculateAnnualCostUsd(projectedMonthlySavingsUsd);

  if (autoAddedDependencies.length > 0) {
    notes.push(
      `Auto-included ${autoAddedDependencies.length} upstream dependency resource(s) to prevent AWS DependencyViolation.`
    );
  }

  return {
    dryRunId,
    timestamp,
    mode: options.mode,
    requestedIds: options.resourceIds,
    steps,
    blockedOrProtected,
    autoAddedDependencies,
    projectedMonthlySavingsUsd,
    projectedAnnualSavingsUsd,
    snapshotsPlanned,
    canProceed: steps.length > 0,
    notes,
  };
}
