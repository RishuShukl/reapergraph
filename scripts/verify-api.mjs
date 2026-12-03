import assert from "node:assert/strict";

const BASE_URL = process.env.REAPER_URL || "http://127.0.0.1:3000";

async function api(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // raw text response (e.g. markdown/bash)
  }
  return { status: res.status, text, json };
}

async function main() {
  console.log(`Running ReaperGraph API verification against ${BASE_URL}...`);

  // 0. Reset Chaos Sandbox to guarantee clean baseline
  const reset0 = await api("/api/reset", { method: "POST" });
  assert.equal(reset0.status, 200, "Initial /api/reset failed");

  // 1. Scan & Lineage verification
  const scanRes = await api("/api/scan", { method: "POST", body: JSON.stringify({}) });
  assert.equal(scanRes.status, 200, "/api/scan should return 200");
  const { scan } = scanRes.json;
  assert.equal(scan.mode, "DEMO");
  assert.equal(scan.resources.length, 16, "Expected 16 Chaos Sandbox resources");
  assert.equal(scan.metrics.orphanCount, 13, "Expected 13 orphans");
  assert.equal(scan.metrics.protectedCount, 3, "Expected 3 protected prod resources");

  // Verify untagged CloudWatch log group was correlated into prod-eks-alpha via CloudTrail window
  const cleanupHookLg = scan.resources.find((r) => r.id === "/aws/lambda/eks-alpha-cleanup-hook");
  assert.ok(cleanupHookLg, "Missing untagged Lambda log group");
  assert.equal(
    cleanupHookLg.inferredParentName,
    "prod-eks-alpha",
    "Untagged log group should correlate to prod-eks-alpha via CloudTrail window"
  );

  // Verify monthly waste math
  const expectedWaste = Math.round(
    scan.resources
      .filter((r) => r.isOrphan && !r.snoozedUntil)
      .reduce((sum, r) => sum + r.monthlyCostUsd, 0) * 100
  ) / 100;
  assert.equal(scan.metrics.totalMonthlyWasteUsd, expectedWaste, "Monthly waste sum mismatch");
  assert.equal(
    scan.metrics.annualizedWasteUsd,
    Math.round(expectedWaste * 12 * 100) / 100,
    "Annualized waste mismatch"
  );
  console.log(`✓ Scan verified: ${scan.metrics.orphanCount} orphans, $${expectedWaste}/mo waste`);

  // 2. Verify Protected resources CANNOT be deleted without explicit override confirmation
  const protectedIds = [
    "vol-0prod998877665501",
    "nat-0prod998877665502",
    "sg-0prod998877665503",
  ];
  const reapProtectedFail = await api("/api/reap", {
    method: "POST",
    body: JSON.stringify({ resourceIds: protectedIds }),
  });
  assert.equal(
    reapProtectedFail.status,
    403,
    "Deleting protected resources without override MUST return 403"
  );
  console.log("✓ Protection guardrail verified: 403 returned on protected-only reap");

  // 3. Verify Snooze excludes resource from waste & unsnooze restores it
  const snoozeRes = await api("/api/snooze", {
    method: "POST",
    body: JSON.stringify({ resourceId: "vol-0a1b2c3d4e5f0002", snooze: true, days: 7 }),
  });
  assert.equal(snoozeRes.status, 200);
  assert.equal(
    snoozeRes.json.scan.metrics.totalMonthlyWasteUsd,
    Math.round((expectedWaste - 8.0) * 100) / 100,
    "Snoozing $8/mo volume should reduce active waste by $8.00"
  );
  const unsnoozeRes = await api("/api/snooze", {
    method: "POST",
    body: JSON.stringify({ resourceId: "vol-0a1b2c3d4e5f0002", snooze: false }),
  });
  assert.equal(unsnoozeRes.json.scan.metrics.totalMonthlyWasteUsd, expectedWaste);
  console.log("✓ Snooze / Unsnooze waste math verified");

  // 4. Verify Dry-Run Topological Order (including mixed protected + all orphans)
  const allIds = scan.resources.map((r) => r.id);
  const dryRunRes = await api("/api/dry-run", {
    method: "POST",
    body: JSON.stringify({ resourceIds: allIds }),
  });
  assert.equal(dryRunRes.status, 200);
  const { dryRun } = dryRunRes.json;

  assert.equal(dryRun.blockedOrProtected.length, 3, "3 protected resources should be excluded");
  assert.equal(dryRun.steps.length, 13, "13 orphan steps should be planned");
  assert.equal(dryRun.projectedMonthlySavingsUsd, expectedWaste);

  // Verify strict tier ordering: EIP < NAT_GATEWAY < ENI < SECURITY_GROUP < EBS_VOLUME < LOG_GROUP
  const stepById = new Map(dryRun.steps.map((s) => [s.resourceId, s]));
  for (let i = 1; i < dryRun.steps.length; i++) {
    assert.ok(
      dryRun.steps[i].phaseTier >= dryRun.steps[i - 1].phaseTier,
      `Phase tier violation at step ${dryRun.steps[i].stepOrder}`
    );
  }
  assert.ok(
    stepById.get("eipalloc-0123456789abc001").stepOrder <
      stepById.get("nat-09f8e7d6c5b4a001").stepOrder,
    "EIP must precede NAT Gateway"
  );
  assert.ok(
    stepById.get("eni-0a9b8c7d6e5f0003").stepOrder <
      stepById.get("sg-0a9b8c7d6e5f0001").stepOrder,
    "ENI must precede its Security Group"
  );
  assert.ok(
    stepById.get("sg-0a9b8c7d6e5f0002").stepOrder <
      stepById.get("sg-0a9b8c7d6e5f0001").stepOrder,
    "Referencing SG must precede referenced SG"
  );
  assert.equal(
    stepById.get("vol-0a1b2c3d4e5f0001").createSnapshotFirst,
    true,
    "Data-bearing EBS volume should plan snapshot first"
  );
  console.log("✓ Dry-Run DAG topological sort & dependency ordering verified");

  // 5. Verify Export endpoints (JSON, Markdown, Bash)
  const bashExport = await api("/api/export", {
    method: "POST",
    body: JSON.stringify({ format: "bash", resourceIds: allIds }),
  });
  assert.equal(bashExport.status, 200);
  assert.ok(bashExport.text.includes("#!/usr/bin/env bash"));
  assert.ok(bashExport.text.includes("aws ec2 release-address"));
  assert.ok(bashExport.text.includes("aws ec2 create-snapshot"));

  const mdExport = await api("/api/export", {
    method: "POST",
    body: JSON.stringify({ format: "markdown" }),
  });
  assert.equal(mdExport.status, 200);
  assert.ok(mdExport.text.includes("# ReaperGraph"));
  console.log("✓ Audit Report & AWS CLI Bash exports verified");

  // 6. Execute Reap on all orphans & verify savings math before/after
  const orphanIds = scan.resources.filter((r) => r.isOrphan).map((r) => r.id);
  const reapRes = await api("/api/reap", {
    method: "POST",
    body: JSON.stringify({ resourceIds: orphanIds }),
  });
  assert.equal(reapRes.status, 200);
  const { result, scan: afterScan } = reapRes.json;
  assert.equal(result.executedSteps.length, 13);
  assert.equal(afterScan.metrics.orphanCount, 0);
  assert.equal(afterScan.metrics.totalMonthlyWasteUsd, 0);
  assert.equal(afterScan.metrics.reclaimedMonthlyUsd, expectedWaste);
  assert.equal(afterScan.resources.length, 3, "Only 3 protected prod resources should remain");
  console.log(
    `✓ Reap verified: 13 orphans reaped, $${afterScan.metrics.reclaimedMonthlyUsd}/mo reclaimed, 3 prod resources untouched`
  );

  // 7. Reset Chaos Sandbox back to clean state
  const resetFinal = await api("/api/reset", { method: "POST" });
  assert.equal(resetFinal.status, 200);
  assert.equal(resetFinal.json.scan.resources.length, 16);
  assert.equal(resetFinal.json.scan.metrics.reclaimedMonthlyUsd, 0);
  assert.equal(resetFinal.json.scan.metrics.totalMonthlyWasteUsd, expectedWaste);
  console.log("✓ Chaos Sandbox reset verified");
  console.log("ALL REAPERGRAPH VERIFICATION CHECKS PASSED!");
}

main().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
