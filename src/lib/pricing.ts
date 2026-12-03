import type { AwsResource } from "@/types/reaper";

export function roundUsd(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/**
 * Calculates estimated monthly USD cost for an AWS resource.
 * Uses standard us-east-1 on-demand baseline pricing:
 * - EBS gp3: $0.08/GB-mo
 * - EBS gp2: $0.10/GB-mo
 * - EBS io1/io2: $0.125/GB-mo (+ $0.065/IOPS-mo when provisioned)
 * - EBS st1: $0.045/GB-mo, sc1: $0.015/GB-mo
 * - Unassociated/Idle Elastic IP: $0.005/hr * 730 hrs = $3.65/mo
 * - NAT Gateway: $0.045/hr * 730 hrs = $32.85/mo (+ $0.045/GB processed)
 * - CloudWatch Log Group: $0.03/GB-mo stored
 * - ENI & Security Group: $0.00/mo (structural/quota/dependency blockers)
 */
export function calculateMonthlyCostUsd(
  resource: Pick<
    AwsResource,
    "type" | "volumeType" | "sizeGiB" | "iops" | "storedBytes" | "bytesLast7Days" | "associationId" | "state"
  >
): number {
  switch (resource.type) {
    case "EBS_VOLUME": {
      const size = resource.sizeGiB ?? 0;
      const volType = (resource.volumeType ?? "gp3").toLowerCase();
      let ratePerGb = 0.08;
      if (volType === "gp2") ratePerGb = 0.1;
      else if (volType === "io1" || volType === "io2") ratePerGb = 0.125;
      else if (volType === "st1") ratePerGb = 0.045;
      else if (volType === "sc1") ratePerGb = 0.015;
      else if (volType === "standard") ratePerGb = 0.05;

      let cost = size * ratePerGb;
      if ((volType === "io1" || volType === "io2") && resource.iops) {
        cost += resource.iops * 0.065;
      }
      return roundUsd(cost);
    }

    case "EIP": {
      // Unassociated EIPs cost $0.005/hr = $3.65/mo (and AWS charges $0.005/hr for all public IPv4 since Feb 2024)
      return 3.65;
    }

    case "NAT_GATEWAY": {
      // $0.045/hr * 730h = $32.85/mo + $0.045/GB data processing
      const monthlyDataGb = ((resource.bytesLast7Days ?? 0) / (1024 ** 3)) * (30 / 7);
      return roundUsd(32.85 + monthlyDataGb * 0.045);
    }

    case "LOG_GROUP": {
      const storedGb = (resource.storedBytes ?? 0) / (1024 ** 3);
      return roundUsd(storedGb * 0.03);
    }

    case "ENI":
    case "SECURITY_GROUP":
    default:
      return 0;
  }
}

export function calculateAnnualCostUsd(monthlyCostUsd: number): number {
  return roundUsd(monthlyCostUsd * 12);
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / 1024 ** idx;
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}
