import { evaluateResource, type RawResourceInput } from "@/lib/engine/detector";
import { reconstructLineageAndDependencies } from "@/lib/engine/lineage";
import { buildTeardownPlan, type TeardownOptions } from "@/lib/engine/dag";
import { calculateAnnualCostUsd, roundUsd } from "@/lib/pricing";
import { createChaosSandboxResources } from "@/lib/sandbox-data";
import {
  executeLiveAwsStep,
  scanLiveAwsAccount,
  type AwsCredentialsInput,
} from "@/lib/aws/live-scanner";
import type {
  AuditLogEntry,
  AwsResource,
  DryRunResult,
  ReapExecutionStepResult,
  ReapResult,
  ScanMode,
  ScanSummary,
  ServiceWarning,
} from "@/types/reaper";

interface SnoozeRecord {
  until: string;
  reason: string;
}

interface ReaperStoreState {
  sandboxRaw: RawResourceInput[];
  deletedIds: Set<string>;
  createdSnapshots: Map<string, string>;
  snoozes: Map<string, SnoozeRecord>;
  reclaimedMonthlyUsd: number;
  reapedCount: number;
  auditLogs: AuditLogEntry[];
  // Strictly in-memory session credentials; NEVER written to disk or logged
  liveSessions: Map<string, AwsCredentialsInput>;
  liveCachedRaw: Map<string, { accountLabel: string; raw: RawResourceInput[]; warnings: ServiceWarning[] }>;
  lastScan: ScanSummary | null;
  lastDryRun: DryRunResult | null;
}

const globalForStore = globalThis as unknown as { __reapergraphStore?: ReaperStoreState };

function createInitialStore(): ReaperStoreState {
  return {
    sandboxRaw: createChaosSandboxResources(),
    deletedIds: new Set<string>(),
    createdSnapshots: new Map<string, string>(),
    snoozes: new Map<string, SnoozeRecord>(),
    reclaimedMonthlyUsd: 0,
    reapedCount: 0,
    auditLogs: [],
    liveSessions: new Map<string, AwsCredentialsInput>(),
    liveCachedRaw: new Map(),
    lastScan: null,
    lastDryRun: null,
  };
}

export function getStore(): ReaperStoreState {
  if (!globalForStore.__reapergraphStore) {
    globalForStore.__reapergraphStore = createInitialStore();
  }
  return globalForStore.__reapergraphStore;
}

export function getEnvAwsCredentials(): AwsCredentialsInput | null {
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.trim();
  if (!accessKeyId || !secretAccessKey) return null;
  return {
    accessKeyId,
    secretAccessKey,
    sessionToken: process.env.AWS_SESSION_TOKEN?.trim() || undefined,
    regions: (process.env.AWS_REGION || "us-east-1,ap-south-1")
      .split(",")
      .map((r) => r.trim())
      .filter(Boolean),
  };
}

export function resolveSessionCredentials(sessionTokenId?: string | null): AwsCredentialsInput | null {
  const store = getStore();
  if (sessionTokenId && store.liveSessions.has(sessionTokenId)) {
    return store.liveSessions.get(sessionTokenId)!;
  }
  return getEnvAwsCredentials();
}

export function setLiveSessionCredentials(sessionTokenId: string, creds: AwsCredentialsInput): void {
  const store = getStore();
  store.liveSessions.set(sessionTokenId, creds);
  store.auditLogs.unshift({
    id: `audit-${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    action: "AWS_CONNECT",
    mode: "LIVE_AWS",
    summary: `Connected session-only AWS credentials for regions: ${creds.regions.join(", ")}`,
    resourcesAffected: [],
  });
}

export function clearLiveSessionCredentials(sessionTokenId?: string | null): void {
  const store = getStore();
  if (sessionTokenId) {
    store.liveSessions.delete(sessionTokenId);
    store.liveCachedRaw.delete(sessionTokenId);
  } else {
    store.liveSessions.clear();
    store.liveCachedRaw.clear();
  }
  store.auditLogs.unshift({
    id: `audit-${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    action: "AWS_DISCONNECT",
    mode: "DEMO",
    summary: "Disconnected live AWS session; reverted to Chaos Sandbox (Demo Mode).",
    resourcesAffected: [],
  });
}

function buildScanSummaryFromRaw(
  rawList: RawResourceInput[],
  mode: ScanMode,
  accountLabel: string,
  warnings: ServiceWarning[]
): ScanSummary {
  const store = getStore();
  const activeRaw = rawList.filter((r) => !store.deletedIds.has(r.id));

  const evaluated: AwsResource[] = activeRaw.map((raw) => {
    const res = evaluateResource(raw, activeRaw);
    const snooze = store.snoozes.get(res.id);
    if (snooze && Date.parse(snooze.until) > Date.now()) {
      res.snoozedUntil = snooze.until;
      res.snoozeReason = snooze.reason;
    }
    if (store.createdSnapshots.has(res.id)) {
      res.createdSnapshotId = store.createdSnapshots.get(res.id)!;
    }
    return res;
  });

  const { resources, clusters } = reconstructLineageAndDependencies(evaluated);
  const regions = Array.from(new Set(resources.map((r) => r.region)));

  const orphans = resources.filter((r) => r.isOrphan && !r.deleted);
  const activeWasteOrphans = orphans.filter((r) => !r.snoozedUntil);
  const protectedCount = resources.filter((r) => r.confidence === "IN_USE_PROTECTED" && !r.deleted).length;
  const snoozedCount = resources.filter((r) => Boolean(r.snoozedUntil) && !r.deleted).length;

  const totalMonthlyWasteUsd = roundUsd(
    activeWasteOrphans.reduce((sum, r) => sum + r.monthlyCostUsd, 0)
  );
  const annualizedWasteUsd = calculateAnnualCostUsd(totalMonthlyWasteUsd);
  const reclaimedMonthlyUsd = roundUsd(store.reclaimedMonthlyUsd);
  const reclaimedAnnualUsd = calculateAnnualCostUsd(reclaimedMonthlyUsd);

  const summary: ScanSummary = {
    scanId: `scan-${Date.now().toString(36)}`,
    scannedAt: new Date().toISOString(),
    mode,
    accountLabel,
    regions: regions.length > 0 ? regions : ["us-east-1", "ap-south-1"],
    resources,
    clusters,
    warnings,
    metrics: {
      totalResources: resources.length,
      orphanCount: orphans.length,
      protectedCount,
      snoozedCount,
      totalMonthlyWasteUsd,
      annualizedWasteUsd,
      reclaimedMonthlyUsd,
      reclaimedAnnualUsd,
      reapedCount: store.reapedCount,
    },
  };

  store.lastScan = summary;
  return summary;
}

export async function runScan(options?: {
  sessionTokenId?: string | null;
  forceDemo?: boolean;
  regions?: string[];
}): Promise<ScanSummary> {
  const store = getStore();
  const creds = options?.forceDemo ? null : resolveSessionCredentials(options?.sessionTokenId);

  if (creds) {
    const regions = options?.regions?.length ? options.regions : creds.regions;
    const liveResult = await scanLiveAwsAccount({ ...creds, regions });
    const cacheKey = options?.sessionTokenId || "__env__";
    store.liveCachedRaw.set(cacheKey, {
      accountLabel: liveResult.accountLabel,
      raw: liveResult.rawResources,
      warnings: liveResult.warnings,
    });
    const scan = buildScanSummaryFromRaw(
      liveResult.rawResources,
      "LIVE_AWS",
      liveResult.accountLabel,
      liveResult.warnings
    );
    store.auditLogs.unshift({
      id: `audit-${Date.now().toString(36)}`,
      timestamp: new Date().toISOString(),
      action: "SCAN",
      mode: "LIVE_AWS",
      summary: `Scanned ${scan.metrics.totalResources} live AWS resources across ${scan.regions.join(", ")} (${scan.metrics.orphanCount} orphans, $${scan.metrics.totalMonthlyWasteUsd.toFixed(2)}/mo waste).`,
      resourcesAffected: [],
    });
    return scan;
  }

  // Demo / Chaos Sandbox mode
  const rawFiltered = options?.regions?.length
    ? store.sandboxRaw.filter((r) => options.regions!.includes(r.region))
    : store.sandboxRaw;

  const scan = buildScanSummaryFromRaw(
    rawFiltered,
    "DEMO",
    "Chaos Sandbox (Simulated AWS: 4829-1038-4712)",
    []
  );
  store.auditLogs.unshift({
    id: `audit-${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    action: "SCAN",
    mode: "DEMO",
    summary: `Scanned Chaos Sandbox (${scan.metrics.totalResources} resources, ${scan.metrics.orphanCount} orphans, $${scan.metrics.totalMonthlyWasteUsd.toFixed(2)}/mo waste).`,
    resourcesAffected: [],
  });
  return scan;
}

export async function getCurrentScan(options?: {
  sessionTokenId?: string | null;
}): Promise<ScanSummary> {
  const store = getStore();
  const creds = resolveSessionCredentials(options?.sessionTokenId);
  const cacheKey = options?.sessionTokenId || "__env__";

  if (creds && store.liveCachedRaw.has(cacheKey)) {
    const cached = store.liveCachedRaw.get(cacheKey)!;
    return buildScanSummaryFromRaw(cached.raw, "LIVE_AWS", cached.accountLabel, cached.warnings);
  }
  if (!creds) {
    return buildScanSummaryFromRaw(
      store.sandboxRaw,
      "DEMO",
      "Chaos Sandbox (Simulated AWS: 4829-1038-4712)",
      []
    );
  }
  return runScan(options);
}

export async function runDryRun(
  options: Omit<TeardownOptions, "mode"> & { sessionTokenId?: string | null }
): Promise<DryRunResult> {
  const store = getStore();
  const currentScan = await getCurrentScan({ sessionTokenId: options.sessionTokenId });
  const dryRun = buildTeardownPlan(currentScan.resources, {
    ...options,
    mode: currentScan.mode,
  });
  store.lastDryRun = dryRun;
  store.auditLogs.unshift({
    id: `audit-${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    action: "DRY_RUN",
    mode: currentScan.mode,
    summary: `Dry-Run planned ${dryRun.steps.length} topological step(s) projecting $${dryRun.projectedMonthlySavingsUsd.toFixed(2)}/mo savings (${dryRun.blockedOrProtected.length} protected/blocked).`,
    resourcesAffected: dryRun.steps.map((s) => s.resourceId),
  });
  return dryRun;
}

export async function executeReap(
  options: Omit<TeardownOptions, "mode"> & { sessionTokenId?: string | null }
): Promise<ReapResult> {
  const store = getStore();
  const currentScan = await getCurrentScan({ sessionTokenId: options.sessionTokenId });
  const creds = resolveSessionCredentials(options.sessionTokenId);
  const plan = buildTeardownPlan(currentScan.resources, {
    ...options,
    mode: currentScan.mode,
  });

  const byId = new Map(currentScan.resources.map((r) => [r.id, r]));
  const executedSteps: ReapExecutionStepResult[] = [];
  let sessionSavingsAdded = 0;

  for (const step of plan.steps) {
    const res = byId.get(step.resourceId);
    if (!res) {
      executedSteps.push({
        stepOrder: step.stepOrder,
        resourceId: step.resourceId,
        resourceName: step.resourceName,
        resourceType: step.resourceType,
        region: step.region,
        action: step.action,
        status: "SKIPPED",
        detail: "Resource not found in current state",
        monthlySavingsUsd: 0,
      });
      continue;
    }

    if (currentScan.mode === "LIVE_AWS" && creds) {
      try {
        const liveRes = await executeLiveAwsStep(creds, step, res);
        store.deletedIds.add(res.id);
        if (liveRes.snapshotId) {
          store.createdSnapshots.set(res.id, liveRes.snapshotId);
        }
        if (res.isOrphan && !res.snoozedUntil) {
          sessionSavingsAdded = roundUsd(sessionSavingsAdded + step.monthlySavingsUsd);
        }
        store.reapedCount += 1;
        executedSteps.push({
          stepOrder: step.stepOrder,
          resourceId: step.resourceId,
          resourceName: step.resourceName,
          resourceType: step.resourceType,
          region: step.region,
          action: step.action,
          status: "SUCCESS",
          snapshotId: liveRes.snapshotId,
          detail: liveRes.detail,
          monthlySavingsUsd: step.monthlySavingsUsd,
        });
      } catch (err) {
        executedSteps.push({
          stepOrder: step.stepOrder,
          resourceId: step.resourceId,
          resourceName: step.resourceName,
          resourceType: step.resourceType,
          region: step.region,
          action: step.action,
          status: "FAILED",
          detail: (err as Error).message,
          monthlySavingsUsd: 0,
        });
      }
    } else {
      // Simulated Chaos Sandbox execution
      let snapshotId: string | undefined;
      if (step.createSnapshotFirst) {
        snapshotId = `snap-reaper-${Date.now().toString(36).slice(-6)}${step.stepOrder}`;
        store.createdSnapshots.set(res.id, snapshotId);
      }
      store.deletedIds.add(res.id);
      if (!res.snoozedUntil) {
        sessionSavingsAdded = roundUsd(sessionSavingsAdded + step.monthlySavingsUsd);
      }
      store.reapedCount += 1;

      executedSteps.push({
        stepOrder: step.stepOrder,
        resourceId: step.resourceId,
        resourceName: step.resourceName,
        resourceType: step.resourceType,
        region: step.region,
        action: step.action,
        status: "SUCCESS",
        snapshotId,
        detail: snapshotId
          ? `[Simulated] Created EBS snapshot ${snapshotId} -> Deleted ${res.id}`
          : `[Simulated] Executed ${step.apiCalls.join(" -> ")}`,
        monthlySavingsUsd: step.monthlySavingsUsd,
      });
    }
  }

  store.reclaimedMonthlyUsd = roundUsd(store.reclaimedMonthlyUsd + sessionSavingsAdded);

  const auditEntry: AuditLogEntry = {
    id: `audit-${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    action: "REAP",
    mode: currentScan.mode,
    summary: `Reaped ${executedSteps.filter((s) => s.status === "SUCCESS").length}/${plan.steps.length} resource(s) in topological order; reclaimed $${sessionSavingsAdded.toFixed(2)}/mo.`,
    monthlySavingsUsd: sessionSavingsAdded,
    resourcesAffected: executedSteps
      .filter((s) => s.status === "SUCCESS")
      .map((s) => s.resourceId),
    steps: executedSteps,
  };
  store.auditLogs.unshift(auditEntry);

  const updatedScan = await getCurrentScan({ sessionTokenId: options.sessionTokenId });
  return {
    reapId: `reap-${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    mode: currentScan.mode,
    executedSteps,
    reclaimedMonthlyUsd: updatedScan.metrics.reclaimedMonthlyUsd,
    reclaimedAnnualUsd: updatedScan.metrics.reclaimedAnnualUsd,
    auditEntry,
    scan: updatedScan,
  };
}

export async function toggleSnoozeResource(options: {
  resourceId: string;
  snooze: boolean;
  days?: number;
  reason?: string;
  sessionTokenId?: string | null;
}): Promise<ScanSummary> {
  const store = getStore();
  if (options.snooze) {
    const days = options.days ?? 7;
    const until = new Date(Date.now() + days * 86_400_000).toISOString();
    store.snoozes.set(options.resourceId, {
      until,
      reason: options.reason?.trim() || `Snoozed for ${days}d`,
    });
    store.auditLogs.unshift({
      id: `audit-${Date.now().toString(36)}`,
      timestamp: new Date().toISOString(),
      action: "SNOOZE",
      mode: store.lastScan?.mode ?? "DEMO",
      summary: `Snoozed ${options.resourceId} for ${days} days (${options.reason?.trim() || "manual snooze"}).`,
      resourcesAffected: [options.resourceId],
    });
  } else {
    store.snoozes.delete(options.resourceId);
    store.auditLogs.unshift({
      id: `audit-${Date.now().toString(36)}`,
      timestamp: new Date().toISOString(),
      action: "UNSNOOZE",
      mode: store.lastScan?.mode ?? "DEMO",
      summary: `Unsnoozed ${options.resourceId}; returned to active orphan queue.`,
      resourcesAffected: [options.resourceId],
    });
  }
  return getCurrentScan({ sessionTokenId: options.sessionTokenId });
}

export async function resetChaosSandbox(): Promise<ScanSummary> {
  const store = getStore();
  store.sandboxRaw = createChaosSandboxResources();
  store.deletedIds.clear();
  store.createdSnapshots.clear();
  store.snoozes.clear();
  store.reclaimedMonthlyUsd = 0;
  store.reapedCount = 0;
  store.lastDryRun = null;
  store.auditLogs = [
    {
      id: `audit-${Date.now().toString(36)}`,
      timestamp: new Date().toISOString(),
      action: "RESET",
      mode: "DEMO",
      summary: "Chaos Sandbox reset to initial 16-resource state across us-east-1 and ap-south-1.",
      resourcesAffected: [],
    },
  ];
  return buildScanSummaryFromRaw(
    store.sandboxRaw,
    "DEMO",
    "Chaos Sandbox (Simulated AWS: 4829-1038-4712)",
    []
  );
}
