"use client";

import { useState } from "react";
import {
  AlertOctagon,
  Camera,
  CheckCircle2,
  Download,
  Play,
  ShieldAlert,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type { DryRunResult, ReapResult } from "@/types/reaper";

interface TeardownModalProps {
  isOpen: boolean;
  dryRun: DryRunResult | null;
  reapResult: ReapResult | null;
  loading: boolean;
  onClose: () => void;
  onExecuteReap: (overrideProtection: boolean, protectionConfirmation: string) => Promise<void>;
  onDownloadBash: () => Promise<void>;
}

const TIER_LABELS: Record<number, string> = {
  1: "Tier 1 · EIPs",
  2: "Tier 2 · NAT Gateways",
  3: "Tier 3 · ENIs",
  4: "Tier 4 · Security Groups",
  5: "Tier 5 · Snapshot + EBS",
  6: "Tier 6 · Log Groups",
};

export function TeardownModal({
  isOpen,
  dryRun,
  reapResult,
  loading,
  onClose,
  onExecuteReap,
  onDownloadBash,
}: TeardownModalProps) {
  const [overrideProtection, setOverrideProtection] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [showCli, setShowCli] = useState(false);

  if (!isOpen || !dryRun) return null;

  const hasProtectedBlocked = dryRun.blockedOrProtected.length > 0;
  const canSubmitReap =
    dryRun.steps.length > 0 &&
    (!overrideProtection || confirmText.trim() === "CONFIRM_OVERRIDE");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-emerald-500/15 p-2 text-emerald-400">
              {reapResult ? <CheckCircle2 className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100">
                {reapResult
                  ? "Topological Teardown Executed"
                  : "Dry-Run Simulation & Dependency-Ordered DAG Plan"}
              </h2>
              <p className="text-xs text-slate-400">
                Mode: <span className="font-mono text-slate-200">{dryRun.mode}</span> ·{" "}
                {dryRun.steps.length} topological step(s) · Projected savings:{" "}
                <span className="font-mono font-semibold text-emerald-400">
                  ${dryRun.projectedMonthlySavingsUsd.toFixed(2)}/mo
                </span>{" "}
                (${dryRun.projectedAnnualSavingsUsd.toFixed(2)}/yr)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {/* Result Banner */}
          {reapResult && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  {reapResult.auditEntry.summary}
                </div>
                <span className="font-mono text-sm font-bold text-emerald-300">
                  Session Reclaimed: ${reapResult.reclaimedMonthlyUsd.toFixed(2)}/mo
                </span>
              </div>
              <div className="mt-3 space-y-1.5">
                {reapResult.executedSteps.map((st) => (
                  <div
                    key={`${st.stepOrder}-${st.resourceId}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/20 bg-slate-950/60 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                        #{st.stepOrder} {st.status}
                      </span>
                      <span className="font-mono text-slate-200">{st.resourceId}</span>
                      <span className="text-slate-400">{st.detail}</span>
                    </div>
                    {st.snapshotId && (
                      <span className="font-mono text-[11px] text-amber-300">
                        Snapshot: {st.snapshotId}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Notes & Auto-Added Dependencies */}
          {dryRun.notes.length > 0 && (
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-sky-200">
              {dryRun.notes.map((n, i) => (
                <div key={i}>• {n}</div>
              ))}
            </div>
          )}

          {/* Blocked / Protected Guardrails */}
          {hasProtectedBlocked && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
                <ShieldAlert className="h-4 w-4" />
                Protected / Blocked Resources Excluded by Guardrail ({dryRun.blockedOrProtected.length})
              </div>
              <ul className="mt-2 space-y-1 text-xs text-rose-200/90">
                {dryRun.blockedOrProtected.map((b) => (
                  <li key={b.resourceId} className="font-mono">
                    • {b.resourceId} ({b.name}) — {b.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Topological Steps */}
          {!reapResult && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                  Topological Execution Order (Zero DependencyViolation)
                </h3>
                <button
                  type="button"
                  onClick={() => setShowCli((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-500"
                >
                  <Terminal className="h-3 w-3" />
                  {showCli ? "Hide AWS CLI Commands" : "Show AWS CLI Commands"}
                </button>
              </div>

              <div className="space-y-2">
                {dryRun.steps.map((step) => (
                  <div
                    key={step.resourceId}
                    className="rounded-xl border border-slate-800 bg-slate-950/75 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20 font-mono text-xs font-bold text-emerald-300">
                          {step.stepOrder}
                        </span>
                        <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                          {TIER_LABELS[step.phaseTier] ?? `Tier ${step.phaseTier}`}
                        </span>
                        <div>
                          <div className="text-xs font-semibold text-slate-100">
                            {step.action}: <span className="font-mono">{step.resourceName}</span>
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {step.resourceId} · {step.region}
                            {step.dependsOnCompletedSteps.length > 0 && (
                              <span className="ml-2 text-amber-400">
                                (waits for step {step.dependsOnCompletedSteps.join(", ")})
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {step.createSnapshotFirst && (
                          <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                            <Camera className="h-3 w-3" />
                            Snapshot First
                          </span>
                        )}
                        <span className="font-mono text-xs font-bold text-emerald-400">
                          +${step.monthlySavingsUsd.toFixed(2)}/mo
                        </span>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {step.apiCalls.map((api, idx) => (
                        <span
                          key={idx}
                          className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-sky-300"
                        >
                          {api}
                        </span>
                      ))}
                    </div>

                    {showCli && (
                      <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-800 bg-black/50 p-2 font-mono text-[11px] text-slate-300">
                        {step.awsCliCommands.join("\n")}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Optional Protected Override Guard */}
          {!reapResult && hasProtectedBlocked && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-amber-300">
                <input
                  type="checkbox"
                  checked={overrideProtection}
                  onChange={(e) => setOverrideProtection(e.target.checked)}
                  className="rounded border-amber-500/50 bg-slate-950"
                />
                <AlertOctagon className="h-4 w-4" />
                Override protection guardrail (unsafe — requires typing CONFIRM_OVERRIDE)
              </label>
              {overrideProtection && (
                <input
                  type="text"
                  placeholder="Type CONFIRM_OVERRIDE to unlock"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  className="mt-2 w-full rounded-lg border border-amber-500/40 bg-slate-950 px-3 py-1.5 font-mono text-xs text-amber-200 focus:outline-none"
                />
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-950/60 px-6 py-4">
          <button
            type="button"
            onClick={onDownloadBash}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-500"
          >
            <Download className="h-3.5 w-3.5" />
            Export AWS CLI Bash Script (.sh)
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              {reapResult ? "Close" : "Cancel"}
            </button>
            {!reapResult && (
              <button
                type="button"
                disabled={loading || !canSubmitReap}
                onClick={() => onExecuteReap(overrideProtection, confirmText)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-rose-950/50 hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {loading
                  ? "Executing Topological Reap..."
                  : `Confirm & Reap ${dryRun.steps.length} Resource(s)`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
