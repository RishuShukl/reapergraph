import type { AwsResource, ConfidenceLevel } from "@/types/reaper";
import { calculateAnnualCostUsd, calculateMonthlyCostUsd, formatBytes } from "@/lib/pricing";

const PROTECTION_TAG_KEYS = ["DoNotDelete", "do-not-delete", "Protected", "KeepAlive"];
const PROD_ENV_VALUES = new Set(["prod", "production", "prd"]);

export interface RawResourceInput extends Omit<
  AwsResource,
  | "monthlyCostUsd"
  | "annualCostUsd"
  | "isOrphan"
  | "confidence"
  | "confidenceReasons"
  | "protectionReasons"
  | "recommendedSnapshot"
  | "blockedByIds"
  | "blocksIds"
> {
  blockedByIds?: string[];
  blocksIds?: string[];
}

function hasProtectionTags(tags: Record<string, string>): string[] {
  const reasons: string[] = [];
  for (const key of PROTECTION_TAG_KEYS) {
    const foundKey = Object.keys(tags).find((k) => k.toLowerCase() === key.toLowerCase());
    if (foundKey && tags[foundKey]?.toLowerCase() === "true") {
      reasons.push(`Tagged ${foundKey}=${tags[foundKey]}`);
    }
  }
  const envKey = Object.keys(tags).find((k) =>
    ["env", "environment", "stage"].includes(k.toLowerCase())
  );
  if (envKey && PROD_ENV_VALUES.has((tags[envKey] ?? "").toLowerCase())) {
    reasons.push(`Tagged ${envKey}=${tags[envKey]}`);
  }
  return reasons;
}

/**
 * Evaluates orphan rules, blast-radius protection, and confidence score
 * across EBS, EIP, NAT Gateway, ENI, Security Group, and CloudWatch Log Groups.
 */
export function evaluateResource(
  raw: RawResourceInput,
  allResources: RawResourceInput[]
): AwsResource {
  const monthlyCostUsd = calculateMonthlyCostUsd(raw);
  const annualCostUsd = calculateAnnualCostUsd(monthlyCostUsd);
  const confidenceReasons: string[] = [];
  const protectionReasons: string[] = [];

  let isOrphan = false;
  let recommendedSnapshot = false;

  // Check explicit protection tags
  const tagProtections = hasProtectionTags(raw.tags);

  switch (raw.type) {
    case "EBS_VOLUME": {
      if (raw.state === "available" && !raw.attachedResourceId) {
        isOrphan = true;
        confidenceReasons.push(
          `EBS volume is 'available' (unattached) for ${raw.daysIdle} days`
        );
        if (raw.hasData !== false && (raw.sizeGiB ?? 0) > 0) {
          recommendedSnapshot = true;
          confidenceReasons.push(
            `Contains ${raw.sizeGiB} GiB ${raw.volumeType ?? "gp3"} block data — EBS snapshot recommended before deletion`
          );
        }
      } else {
        protectionReasons.push(
          `Volume state is '${raw.state}'${raw.attachedResourceId ? ` (attached to ${raw.attachedResourceId})` : ""}`
        );
      }
      break;
    }

    case "EIP": {
      if (!raw.associationId) {
        isOrphan = true;
        confidenceReasons.push(
          `Elastic IP ${raw.publicIp ?? raw.id} has no AssociationId (unassociated for ${raw.daysIdle}d)`
        );
      } else {
        // Check if associated to an idle NAT Gateway that is itself orphaned
        const attachedNat = allResources.find(
          (r) => r.id === raw.attachedResourceId && r.type === "NAT_GATEWAY"
        );
        const natIsIdle =
          attachedNat &&
          attachedNat.state === "available" &&
          (attachedNat.bytesLast7Days ?? 0) < 1_048_576 &&
          !attachedNat.hasActiveRouteTargets;

        if (natIsIdle) {
          isOrphan = true;
          confidenceReasons.push(
            `Associated only with idle NAT Gateway ${attachedNat.id} (${formatBytes(attachedNat.bytesLast7Days ?? 0)}/7d)`
          );
        } else {
          protectionReasons.push(
            `Actively associated (${raw.associationId}) to ${raw.attachedResourceId ?? "live interface"}`
          );
        }
      }
      break;
    }

    case "NAT_GATEWAY": {
      const bytes7d = raw.bytesLast7Days ?? 0;
      const isLowTraffic = bytes7d < 1_048_576; // < 1 MB over 7 days
      if (raw.state === "available" && (isLowTraffic || raw.hasActiveRouteTargets === false)) {
        isOrphan = true;
        confidenceReasons.push(
          `NAT Gateway has near-zero traffic (${formatBytes(bytes7d)} over last 7 days)`
        );
        if (raw.hasActiveRouteTargets === false) {
          confidenceReasons.push("Parent subnet/route table has zero active EC2/EKS targets");
        }
      } else {
        protectionReasons.push(
          `Active NAT Gateway traffic (${formatBytes(bytes7d)} over last 7 days)`
        );
      }
      break;
    }

    case "ENI": {
      if (raw.state === "available" && !raw.attachedResourceId) {
        isOrphan = true;
        confidenceReasons.push(
          `Network interface status is 'available' (detached for ${raw.daysIdle} days)`
        );
      } else {
        protectionReasons.push(
          `ENI status is '${raw.state}' (attached to ${raw.attachedResourceId ?? "active instance"})`
        );
      }
      break;
    }

    case "SECURITY_GROUP": {
      if (raw.isDefaultSg) {
        protectionReasons.push("Default VPC Security Group cannot be deleted");
        break;
      }
      const attachedActive = (raw.attachedResourceId ? [raw.attachedResourceId] : []).filter(Boolean);
      const activeReferrers = (raw.referencedBySecurityGroupIds ?? []).filter((refId) => {
        const refSg = allResources.find((r) => r.id === refId);
        // Active if not itself orphaned/detached
        return refSg && (Boolean(refSg.attachedResourceId) || hasProtectionTags(refSg.tags).length > 0);
      });

      if (attachedActive.length === 0 && activeReferrers.length === 0) {
        isOrphan = true;
        confidenceReasons.push("Non-default Security Group with zero attached ENIs/EC2/RDS/ELBs");
        if ((raw.referencedBySecurityGroupIds ?? []).length > 0) {
          confidenceReasons.push(
            `Cross-referenced only by orphaned SG(s): ${raw.referencedBySecurityGroupIds?.join(", ")} (rules will be revoked first)`
          );
        }
      } else {
        if (attachedActive.length > 0) {
          protectionReasons.push(`Attached to active resource(s): ${attachedActive.join(", ")}`);
        }
        if (activeReferrers.length > 0) {
          protectionReasons.push(`Referenced by active Security Group(s): ${activeReferrers.join(", ")}`);
        }
      }
      break;
    }

    case "LOG_GROUP": {
      const stored = raw.storedBytes ?? 0;
      const neverExpires = raw.retentionInDays === null || raw.retentionInDays === undefined;
      const staleDays = raw.daysIdle;
      if (stored > 0 && staleDays > 30 && neverExpires) {
        isOrphan = true;
        confidenceReasons.push(
          `Log Group holds ${formatBytes(stored)} with no events for ${staleDays} days (>30d) and Retention set to 'Never Expire'`
        );
      } else {
        protectionReasons.push(
          staleDays <= 30
            ? `Received log events ${staleDays} days ago`
            : `Retention policy set to ${raw.retentionInDays} days`
        );
      }
      break;
    }
  }

  // Evaluate protection tags: if resource is actively in-use OR tagged DoNotDelete=true -> IN_USE_PROTECTED.
  // Note: If parent cluster is deleted AND resource is detached, env=prod tag from deleted cluster alone
  // shouldn't hide dead orphans unless DoNotDelete=true or resource is actually attached/active.
  const explicitDoNotDelete = tagProtections.filter((r) => !r.toLowerCase().includes("env="));
  const prodTagOnly = tagProtections.filter((r) => r.toLowerCase().includes("env="));

  if (explicitDoNotDelete.length > 0) {
    protectionReasons.push(...explicitDoNotDelete);
  }
  if (!isOrphan && prodTagOnly.length > 0) {
    protectionReasons.push(...prodTagOnly);
  }

  let confidence: ConfidenceLevel;
  if (!isOrphan || explicitDoNotDelete.length > 0) {
    confidence = "IN_USE_PROTECTED";
    if (isOrphan && explicitDoNotDelete.length > 0) {
      // Marked protected because of DoNotDelete=true guardrail
      confidenceReasons.push("Guardrail locked by explicit DoNotDelete protection tag");
    }
  } else if (recommendedSnapshot) {
    confidence = "NEEDS_SNAPSHOT";
  } else if (raw.daysIdle >= 7) {
    confidence = "SAFE_TO_REAP";
  } else {
    confidence = "NEEDS_SNAPSHOT";
    confidenceReasons.push(`Idle for ${raw.daysIdle} days (<7d grace threshold) — review before reaping`);
  }

  return {
    ...raw,
    monthlyCostUsd,
    annualCostUsd,
    isOrphan,
    confidence,
    confidenceReasons,
    protectionReasons,
    recommendedSnapshot,
    blockedByIds: raw.blockedByIds ?? [],
    blocksIds: raw.blocksIds ?? [],
  };
}
