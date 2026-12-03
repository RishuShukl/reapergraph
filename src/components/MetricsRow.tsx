"use client";

import { DollarSign, Flame, ShieldCheck, Sparkles, TrendingDown } from "lucide-react";
import type { ScanSummary } from "@/types/reaper";

interface MetricsRowProps {
  metrics: ScanSummary["metrics"];
}

export function MetricsRow({ metrics }: MetricsRowProps) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div className="rounded-xl border border-rose-500/25 bg-slate-900/80 p-4 shadow-lg shadow-black/20">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium tracking-wider text-slate-400 uppercase">
            Total Monthly Waste
          </span>
          <span className="rounded-lg bg-rose-500/15 p-2 text-rose-400">
            <Flame className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-2xl font-bold text-rose-400">
            ${metrics.totalMonthlyWasteUsd.toFixed(2)}
          </span>
          <span className="text-xs text-slate-400">/ month</span>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {metrics.orphanCount} active orphan(s){" "}
          {metrics.snoozedCount > 0 ? `(${metrics.snoozedCount} snoozed excluded)` : ""}
        </p>
      </div>

      <div className="rounded-xl border border-amber-500/25 bg-slate-900/80 p-4 shadow-lg shadow-black/20">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium tracking-wider text-slate-400 uppercase">
            Annualized Burn Rate
          </span>
          <span className="rounded-lg bg-amber-500/15 p-2 text-amber-400">
            <DollarSign className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-2xl font-bold text-amber-300">
            ${metrics.annualizedWasteUsd.toFixed(2)}
          </span>
          <span className="text-xs text-slate-400">/ year</span>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Projected 12-month unrecovered AWS spend
        </p>
      </div>

      <div className="rounded-xl border border-emerald-500/25 bg-slate-900/80 p-4 shadow-lg shadow-black/20">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium tracking-wider text-slate-400 uppercase">
            Savings Reclaimed
          </span>
          <span className="rounded-lg bg-emerald-500/15 p-2 text-emerald-400">
            <TrendingDown className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-2xl font-bold text-emerald-400">
            ${metrics.reclaimedMonthlyUsd.toFixed(2)}
          </span>
          <span className="text-xs text-slate-400">
            / mo (${metrics.reclaimedAnnualUsd.toFixed(0)}/yr)
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {metrics.reapedCount} zombie resource(s) safely reaped
        </p>
      </div>

      <div className="rounded-xl border border-sky-500/25 bg-slate-900/80 p-4 shadow-lg shadow-black/20">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium tracking-wider text-slate-400 uppercase">
            Blast-Radius Guardrails
          </span>
          <span className="rounded-lg bg-sky-500/15 p-2 text-sky-400">
            <ShieldCheck className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-2xl font-bold text-sky-300">
            {metrics.protectedCount}
          </span>
          <span className="text-xs text-slate-400">
            protected / {metrics.totalResources} total
          </span>
        </div>
        <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
          <Sparkles className="h-3 w-3 text-sky-400" />
          Active prod & DoNotDelete locked by default
        </p>
      </div>
    </div>
  );
}
