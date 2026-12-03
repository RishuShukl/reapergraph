"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Cloud,
  GitFork,
  KeyRound,
  Play,
  RefreshCw,
  RotateCcw,
  Skull,
  Table2,
  Trash2,
} from "lucide-react";
import { AuditExportPanel } from "@/components/AuditExportPanel";
import { AwsConnectModal } from "@/components/AwsConnectModal";
import { LineageGraph } from "@/components/LineageGraph";
import { MetricsRow } from "@/components/MetricsRow";
import { ResourceTable } from "@/components/ResourceTable";
import { TeardownModal } from "@/components/TeardownModal";
import type {
  AuditLogEntry,
  DryRunResult,
  ReapResult,
  ScanSummary,
} from "@/types/reaper";

export default function ReaperGraphPage() {
  const [scan, setScan] = useState<ScanSummary | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [snapshotOverrides, setSnapshotOverrides] = useState<Record<string, boolean>>({});
  const [focusedResourceId, setFocusedResourceId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<"SPLIT" | "GRAPH" | "TABLE">("SPLIT");

  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [awsModalOpen, setAwsModalOpen] = useState(false);
  const [teardownModalOpen, setTeardownModalOpen] = useState(false);
  const [dryRun, setDryRun] = useState<DryRunResult | null>(null);
  const [reapResult, setReapResult] = useState<ReapResult | null>(null);
  const [executingReap, setExecutingReap] = useState(false);

  const loadInitialScan = useCallback(async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await fetch("/api/scan");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load scan");
      setScan(data.scan);
      setAuditLogs(data.auditLogs ?? []);
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitialScan();
  }, [loadInitialScan]);

  const handleRescan = async () => {
    setScanning(true);
    setErrorBanner(null);
    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Scan failed");
      setScan(data.scan);
      setAuditLogs(data.auditLogs ?? []);
      setSelectedIds(new Set());
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setScanning(false);
    }
  };

  const handleResetSandbox = async () => {
    setScanning(true);
    setErrorBanner(null);
    try {
      const res = await fetch("/api/reset", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Reset failed");
      setScan(data.scan);
      setAuditLogs(data.auditLogs ?? []);
      setSelectedIds(new Set());
      setSnapshotOverrides({});
      setFocusedResourceId(null);
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setScanning(false);
    }
  };

  const handleToggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleSelectCluster = useCallback(
    (clusterId: string) => {
      if (!scan) return;
      const cluster = scan.clusters.find((c) => c.id === clusterId);
      if (!cluster) return;
      const eligibleIds = scan.resources
        .filter(
          (r) =>
            cluster.resourceIds.includes(r.id) &&
            r.isOrphan &&
            r.confidence !== "IN_USE_PROTECTED" &&
            !r.snoozedUntil
        )
        .map((r) => r.id);

      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of eligibleIds) next.add(id);
        return next;
      });
    },
    [scan]
  );

  const handleSelectAllSafe = useCallback(() => {
    if (!scan) return;
    const safeIds = scan.resources
      .filter((r) => r.isOrphan && r.confidence !== "IN_USE_PROTECTED" && !r.snoozedUntil)
      .map((r) => r.id);
    setSelectedIds(new Set(safeIds));
  }, [scan]);

  const handleToggleSnapshot = useCallback((id: string, nextVal: boolean) => {
    setSnapshotOverrides((prev) => ({ ...prev, [id]: nextVal }));
  }, []);

  const handleToggleSnooze = async (resourceId: string, snooze: boolean) => {
    setErrorBanner(null);
    try {
      const res = await fetch("/api/snooze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resourceId, snooze, days: 7 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Snooze update failed");
      setScan(data.scan);
      setAuditLogs(data.auditLogs ?? []);
      if (snooze) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(resourceId);
          return next;
        });
      }
    } catch (err) {
      setErrorBanner((err as Error).message);
    }
  };

  const handleDryRun = async () => {
    if (selectedIds.size === 0) return;
    setErrorBanner(null);
    setReapResult(null);
    try {
      const res = await fetch("/api/dry-run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resourceIds: Array.from(selectedIds),
          snapshotOverrides,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Dry-run failed");
      setDryRun(data.dryRun);
      setAuditLogs(data.auditLogs ?? []);
      setTeardownModalOpen(true);
    } catch (err) {
      setErrorBanner((err as Error).message);
    }
  };

  const handleExecuteReap = async (
    overrideProtection: boolean,
    protectionConfirmation: string
  ) => {
    if (selectedIds.size === 0) return;
    setExecutingReap(true);
    setErrorBanner(null);
    try {
      const res = await fetch("/api/reap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resourceIds: Array.from(selectedIds),
          snapshotOverrides,
          overrideProtection,
          protectionConfirmation,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Reap execution failed");
      setReapResult(data.result);
      setScan(data.scan);
      setAuditLogs(data.auditLogs ?? []);
      setSelectedIds(new Set());
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setExecutingReap(false);
    }
  };

  const handleConnectAws = async (payload: {
    accessKeyId: string;
    secretAccessKey: string;
    sessionToken?: string;
    regions: string[];
  }) => {
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to connect AWS");
    setScan(data.scan);
    setAuditLogs(data.auditLogs ?? []);
    setSelectedIds(new Set());
  };

  const handleDisconnectAws = async () => {
    const res = await fetch("/api/session", { method: "DELETE" });
    const data = await res.json();
    if (res.ok) {
      setScan(data.scan);
      setAuditLogs(data.auditLogs ?? []);
      setSelectedIds(new Set());
    }
  };

  const handleExport = async (format: "json" | "markdown" | "bash") => {
    setErrorBanner(null);
    try {
      const res = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format,
          resourceIds: Array.from(selectedIds),
          snapshotOverrides,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Export failed");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        format === "bash"
          ? "reapergraph-cleanup.sh"
          : format === "markdown"
            ? "reapergraph-audit-report.md"
            : "reapergraph-audit-report.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorBanner((err as Error).message);
    }
  };

  const selectedMonthlySavings = useMemo(() => {
    if (!scan) return 0;
    return scan.resources
      .filter((r) => selectedIds.has(r.id))
      .reduce((sum, r) => sum + r.monthlyCostUsd, 0);
  }, [scan, selectedIds]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top DevOps Console Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400 shadow-lg shadow-emerald-950/50">
              <Skull className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg font-bold tracking-tight text-white">ReaperGraph</h1>
                <span
                  className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                    scan?.mode === "LIVE_AWS"
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                      : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  }`}
                >
                  {scan?.mode === "LIVE_AWS" ? "LIVE AWS ACCOUNT" : "CHAOS SANDBOX · DEMO"}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {scan?.accountLabel ?? "Initializing AWS Orphan Lineage Engine..."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* View Switcher */}
            <div className="flex rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setActiveView("SPLIT")}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  activeView === "SPLIT"
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Split View
              </button>
              <button
                type="button"
                onClick={() => setActiveView("GRAPH")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  activeView === "GRAPH"
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <GitFork className="h-3 w-3" />
                Graph
              </button>
              <button
                type="button"
                onClick={() => setActiveView("TABLE")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  activeView === "TABLE"
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Table2 className="h-3 w-3" />
                Table
              </button>
            </div>

            {scan?.mode !== "LIVE_AWS" && (
              <button
                type="button"
                disabled={scanning}
                onClick={handleResetSandbox}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Chaos Sandbox
              </button>
            )}

            <button
              type="button"
              onClick={() => setAwsModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-300"
            >
              <KeyRound className="h-3.5 w-3.5 text-amber-400" />
              {scan?.mode === "LIVE_AWS" ? "AWS Session" : "Connect Live AWS"}
            </button>

            <button
              type="button"
              disabled={scanning}
              onClick={handleRescan}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${scanning ? "animate-spin" : ""}`} />
              {scanning ? "Scanning..." : "Run Deep Scan"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-6 px-6 py-6">
        {errorBanner && (
          <div className="flex items-center justify-between rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-400" />
              <span>{errorBanner}</span>
            </div>
            <button
              onClick={() => setErrorBanner(null)}
              className="text-rose-300 underline hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Per-Service AccessDenied Warnings (Live AWS Mode) */}
        {scan && scan.warnings.length > 0 && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
              <AlertTriangle className="h-4 w-4" />
              Partial IAM Permission Warnings ({scan.warnings.length} service scope(s) skipped gracefully)
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {scan.warnings.map((w, idx) => (
                <span
                  key={idx}
                  title={w.message}
                  className="rounded-md border border-amber-500/30 bg-slate-950/70 px-2.5 py-1 font-mono text-[11px] text-amber-200"
                >
                  [{w.region}] {w.service}: {w.code}
                </span>
              ))}
            </div>
          </div>
        )}

        {loading || !scan ? (
          <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/50">
            <div className="flex items-center gap-3 text-sm text-slate-400">
              <Activity className="h-5 w-5 animate-pulse text-emerald-400" />
              Reconstructing CloudTrail & Tag Lineage Graph...
            </div>
          </div>
        ) : (
          <>
            <MetricsRow metrics={scan.metrics} />

            {/* Sticky Action Bar when Orphans Selected */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-3">
              <div className="flex items-center gap-3 text-xs">
                <Cloud className="h-4 w-4 text-sky-400" />
                <span className="text-slate-300">
                  Regions:{" "}
                  <span className="font-mono text-slate-100">{scan.regions.join(", ")}</span>
                </span>
                <span className="text-slate-600">|</span>
                <span className="text-slate-300">
                  Selected for Teardown:{" "}
                  <span className="font-mono font-bold text-emerald-400">{selectedIds.size}</span>{" "}
                  resource(s)
                </span>
                {selectedIds.size > 0 && (
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-emerald-300">
                    +${selectedMonthlySavings.toFixed(2)}/mo projected
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={handleDryRun}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5" />
                  Dry-Run DAG Plan
                </button>
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={handleDryRun}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-rose-950/50 hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Safe Reap ({selectedIds.size})
                </button>
              </div>
            </div>

            {/* Lineage Graph */}
            {(activeView === "SPLIT" || activeView === "GRAPH") && (
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                    <GitFork className="h-4 w-4 text-emerald-400" />
                    Parent-to-Child Lineage & Topological Dependency Graph
                  </h2>
                  <span className="text-xs text-slate-500">
                    Click cluster button to queue orphans · Click any node to inspect
                  </span>
                </div>
                <LineageGraph
                  clusters={scan.clusters}
                  resources={scan.resources}
                  selectedIds={selectedIds}
                  focusedResourceId={focusedResourceId}
                  onToggleSelect={handleToggleSelect}
                  onSelectCluster={handleSelectCluster}
                  onFocusResource={(id) => setFocusedResourceId(id)}
                />
              </section>
            )}

            {/* Resource Inventory Table */}
            {(activeView === "SPLIT" || activeView === "TABLE") && (
              <section className="space-y-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                  <Table2 className="h-4 w-4 text-sky-400" />
                  Orphan Inventory, Confidence Guardrails & Snapshot Controls
                </h2>
                <ResourceTable
                  resources={scan.resources}
                  selectedIds={selectedIds}
                  snapshotOverrides={snapshotOverrides}
                  focusedResourceId={focusedResourceId}
                  onToggleSelect={handleToggleSelect}
                  onSelectAllSafe={handleSelectAllSafe}
                  onClearSelection={() => setSelectedIds(new Set())}
                  onToggleSnapshot={handleToggleSnapshot}
                  onToggleSnooze={handleToggleSnooze}
                />
              </section>
            )}

            {/* Audit Trail & Export Panel */}
            <AuditExportPanel auditLogs={auditLogs} onExport={handleExport} />
          </>
        )}
      </main>

      <AwsConnectModal
        isOpen={awsModalOpen}
        isConnected={scan?.mode === "LIVE_AWS"}
        onClose={() => setAwsModalOpen(false)}
        onConnect={handleConnectAws}
        onDisconnect={handleDisconnectAws}
      />

      <TeardownModal
        isOpen={teardownModalOpen}
        dryRun={dryRun}
        reapResult={reapResult}
        loading={executingReap}
        onClose={() => {
          setTeardownModalOpen(false);
          setReapResult(null);
        }}
        onExecuteReap={handleExecuteReap}
        onDownloadBash={() => handleExport("bash")}
      />
    </div>
  );
}
