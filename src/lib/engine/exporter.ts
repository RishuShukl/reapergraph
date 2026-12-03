import type { AuditLogEntry, DryRunResult, ScanSummary } from "@/types/reaper";

export function generateAuditMarkdown(
  scan: ScanSummary,
  auditLogs: AuditLogEntry[],
  dryRun?: DryRunResult | null
): string {
  const lines: string[] = [];
  lines.push("# ReaperGraph — AWS Orphan Cleanup & Audit Report");
  lines.push("");
  lines.push(`- **Generated At:** ${new Date().toISOString()}`);
  lines.push(`- **Mode:** ${scan.mode}`);
  lines.push(`- **Account:** ${scan.accountLabel}`);
  lines.push(`- **Regions Scanned:** ${scan.regions.join(", ")}`);
  lines.push(`- **Active Orphans Remaining:** ${scan.metrics.orphanCount}`);
  lines.push(`- **Current Monthly Waste:** $${scan.metrics.totalMonthlyWasteUsd.toFixed(2)}/mo ($${scan.metrics.annualizedWasteUsd.toFixed(2)}/yr)`);
  lines.push(`- **Savings Reclaimed (Session):** $${scan.metrics.reclaimedMonthlyUsd.toFixed(2)}/mo ($${scan.metrics.reclaimedAnnualUsd.toFixed(2)}/yr)`);
  lines.push("");

  if (scan.warnings.length > 0) {
    lines.push("## Permission & Service Warnings");
    for (const w of scan.warnings) {
      lines.push(`- **[${w.region}] ${w.service}** (${w.code}): ${w.message}`);
    }
    lines.push("");
  }

  lines.push("## Detected Lineage Clusters");
  for (const cluster of scan.clusters) {
    lines.push(
      `- **${cluster.parentName}** (${cluster.parentType}, ${cluster.parentStatus}, \`${cluster.region}\`) — ${cluster.orphanCount} orphan(s), **$${cluster.totalMonthlyWasteUsd.toFixed(2)}/mo** via \`${cluster.correlationMethod}\`${cluster.actor ? ` (actor: \`${cluster.actor}\`)` : ""}`
    );
  }
  lines.push("");

  if (dryRun && dryRun.steps.length > 0) {
    lines.push("## Topological Teardown Plan (Dry-Run)");
    lines.push(`- **Projected Monthly Savings:** $${dryRun.projectedMonthlySavingsUsd.toFixed(2)}/mo`);
    lines.push(`- **Snapshots Planned:** ${dryRun.snapshotsPlanned}`);
    lines.push("");
    lines.push("| Step | Tier | Resource ID | Type | Region | Action | Savings/mo |");
    lines.push("|---:|---:|---|---|---|---|---:|");
    for (const step of dryRun.steps) {
      lines.push(
        `| ${step.stepOrder} | ${step.phaseTier} | \`${step.resourceId}\` | ${step.resourceType} | ${step.region} | ${step.action} | $${step.monthlySavingsUsd.toFixed(2)} |`
      );
    }
    lines.push("");
  }

  lines.push("## Session Audit Trail");
  if (auditLogs.length === 0) {
    lines.push("_No audit events recorded yet._");
  } else {
    for (const entry of auditLogs) {
      lines.push(
        `- \`${entry.timestamp}\` **[${entry.action}]** ${entry.summary}${entry.monthlySavingsUsd ? ` (+$${entry.monthlySavingsUsd.toFixed(2)}/mo reclaimed)` : ""}`
      );
    }
  }
  lines.push("");
  return lines.join("\n");
}

export function generateAwsCliBashScript(dryRun: DryRunResult): string {
  const lines: string[] = [];
  lines.push("#!/usr/bin/env bash");
  lines.push("# ============================================================================");
  lines.push("# ReaperGraph — Dependency-Ordered AWS CLI Teardown Script");
  lines.push(`# Generated: ${new Date().toISOString()}`);
  lines.push(`# Projected Savings: $${dryRun.projectedMonthlySavingsUsd.toFixed(2)}/mo ($${dryRun.projectedAnnualSavingsUsd.toFixed(2)}/yr)`);
  lines.push("# Usage: ./reapergraph-cleanup.sh [--execute]");
  lines.push("# Default mode is DRY-RUN (prints commands without mutating AWS).");
  lines.push("# ============================================================================");
  lines.push("set -euo pipefail");
  lines.push("");
  lines.push('EXECUTE="${1:-}"');
  lines.push("run_cmd() {");
  lines.push('  if [[ "$EXECUTE" == "--execute" ]]; then');
  lines.push('    echo "[EXEC] $*"');
  lines.push('    eval "$@"');
  lines.push("  else");
  lines.push('    echo "[DRY-RUN] $*"');
  lines.push("  fi");
  lines.push("}");
  lines.push("");

  for (const step of dryRun.steps) {
    lines.push(
      `# Step ${step.stepOrder} (Tier ${step.phaseTier}): ${step.action} — ${step.resourceName} (${step.resourceId}) [$${step.monthlySavingsUsd.toFixed(2)}/mo]`
    );
    if (step.dependsOnCompletedSteps.length > 0) {
      lines.push(
        `#   Depends on completed step(s): ${step.dependsOnCompletedSteps.join(", ")}`
      );
    }
    for (const cmd of step.awsCliCommands) {
      if (cmd.startsWith("#")) {
        lines.push(cmd);
      } else {
        const escaped = cmd.replace(/'/g, "'\\''");
        lines.push(`run_cmd '${escaped}'`);
      }
    }
    lines.push("");
  }

  lines.push('echo "Done. Projected monthly savings: $' + dryRun.projectedMonthlySavingsUsd.toFixed(2) + '/mo"');
  return lines.join("\n");
}
