"use client";

import { Fragment, useMemo, useState } from "react";
import {
  AlertTriangle,
  BellOff,
  BellRing,
  Camera,
  ChevronDown,
  ChevronRight,
  Lock,
  Search,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import type { AwsResource, ConfidenceLevel, ResourceType } from "@/types/reaper";

interface ResourceTableProps {
  resources: AwsResource[];
  selectedIds: Set<string>;
  snapshotOverrides: Record<string, boolean>;
  focusedResourceId: string | null;
  onToggleSelect: (id: string) => void;
  onSelectAllSafe: () => void;
  onClearSelection: () => void;
  onToggleSnapshot: (id: string, nextVal: boolean) => void;
  onToggleSnooze: (id: string, snooze: boolean) => Promise<void>;
}

const TYPE_LABELS: Record<ResourceType, string> = {
  EBS_VOLUME: "EBS Volume",
  EIP: "Elastic IP",
  NAT_GATEWAY: "NAT Gateway",
  ENI: "Network Interface",
  SECURITY_GROUP: "Security Group",
  LOG_GROUP: "CloudWatch Log",
};

function ConfidenceBadge({ level }: { level: ConfidenceLevel }) {
  if (level === "SAFE_TO_REAP") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
        SAFE TO REAP
      </span>
    );
  }
  if (level === "NEEDS_SNAPSHOT") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
        <Camera className="h-3 w-3" />
        NEEDS SNAPSHOT
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300">
      <Lock className="h-3 w-3" />
      IN-USE / PROTECTED
    </span>
  );
}

export function ResourceTable({
  resources,
  selectedIds,
  snapshotOverrides,
  focusedResourceId,
  onToggleSelect,
  onSelectAllSafe,
  onClearSelection,
  onToggleSnapshot,
  onToggleSnooze,
}: ResourceTableProps) {
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<"ALL" | "ORPHANS" | "PROTECTED" | "SNOOZED">(
    "ALL"
  );
  const [filterRegion, setFilterRegion] = useState<string>("ALL");
  const [filterType, setFilterType] = useState<string>("ALL");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [snoozingId, setSnoozingId] = useState<string | null>(null);

  const regions = useMemo(
    () => Array.from(new Set(resources.map((r) => r.region))),
    [resources]
  );

  const filtered = useMemo(() => {
    return resources.filter((r) => {
      if (filterStatus === "ORPHANS" && (!r.isOrphan || r.snoozedUntil)) return false;
      if (filterStatus === "PROTECTED" && r.confidence !== "IN_USE_PROTECTED") return false;
      if (filterStatus === "SNOOZED" && !r.snoozedUntil) return false;
      if (filterRegion !== "ALL" && r.region !== filterRegion) return false;
      if (filterType !== "ALL" && r.type !== filterType) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${r.id} ${r.name} ${r.inferredParentName ?? ""} ${r.cloudTrail?.username ?? ""} ${JSON.stringify(r.tags)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [resources, filterStatus, filterRegion, filterType, search]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 shadow-xl">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              placeholder="Search ID, name, parent, actor, tag..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-64 rounded-lg border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <select
            value={filterStatus}
            onChange={(e) =>
              setFilterStatus(e.target.value as "ALL" | "ORPHANS" | "PROTECTED" | "SNOOZED")
            }
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
          >
            <option value="ALL">All Resources ({resources.length})</option>
            <option value="ORPHANS">Active Orphans</option>
            <option value="PROTECTED">Protected / In-Use</option>
            <option value="SNOOZED">Snoozed</option>
          </select>

          <select
            value={filterRegion}
            onChange={(e) => setFilterRegion(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
          >
            <option value="ALL">All Regions</option>
            {regions.map((reg) => (
              <option key={reg} value={reg}>
                {reg}
              </option>
            ))}
          </select>

          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
          >
            <option value="ALL">All Types</option>
            {Object.entries(TYPE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSelectAllSafe}
            className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
          >
            Select All Safe Orphans
          </button>
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={onClearSelection}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Clear ({selectedIds.size})
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            <tr>
              <th className="w-10 px-4 py-3">Sel</th>
              <th className="px-3 py-3">Resource</th>
              <th className="px-3 py-3">Type / Region</th>
              <th className="px-3 py-3">Parent Lineage</th>
              <th className="px-3 py-3">Confidence & Guardrail</th>
              <th className="px-3 py-3">Snapshot</th>
              <th className="px-3 py-3 text-right">Monthly Burn</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {filtered.map((res) => {
              const isProtected = res.confidence === "IN_USE_PROTECTED";
              const isSelected = selectedIds.has(res.id);
              const isExpanded = expandedIds.has(res.id) || focusedResourceId === res.id;
              const snapshotEnabled =
                res.type === "EBS_VOLUME"
                  ? snapshotOverrides[res.id] ?? res.recommendedSnapshot
                  : false;

              return (
                <Fragment key={res.id}>
                  <tr
                    className={`transition hover:bg-slate-800/40 ${
                      focusedResourceId === res.id ? "bg-sky-500/10" : ""
                    } ${res.snoozedUntil ? "opacity-60" : ""}`}
                  >
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={isProtected || Boolean(res.snoozedUntil)}
                        onChange={() => onToggleSelect(res.id)}
                        title={
                          isProtected
                            ? `Locked: ${res.protectionReasons.join("; ")}`
                            : res.snoozedUntil
                              ? "Snoozed resource"
                              : "Select for Dry-Run / Reap"
                        }
                        className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-emerald-500 focus:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-35"
                      />
                    </td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => toggleExpand(res.id)}
                        className="flex items-start gap-2 text-left"
                      >
                        {isExpanded ? (
                          <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                        ) : (
                          <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                        )}
                        <div>
                          <div className="font-medium text-slate-100">{res.name}</div>
                          <div className="font-mono text-[11px] text-slate-500">{res.id}</div>
                        </div>
                      </button>
                    </td>
                    <td className="px-3 py-3">
                      <div className="text-slate-200">{TYPE_LABELS[res.type]}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {res.region} · {res.daysIdle}d idle
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-slate-200">
                        {res.inferredParentName ?? "unattributed"}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {res.cloudTrail?.username ? `by ${res.cloudTrail.username}` : "Tag match"}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <ConfidenceBadge level={res.confidence} />
                      {res.blockedByIds.length > 0 && (
                        <div className="mt-1 font-mono text-[10px] text-amber-400">
                          Waits on: {res.blockedByIds.join(", ")}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {res.type === "EBS_VOLUME" && !isProtected ? (
                        <button
                          type="button"
                          onClick={() => onToggleSnapshot(res.id, !snapshotEnabled)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                            snapshotEnabled
                              ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                              : "border-slate-700 bg-slate-950 text-slate-400"
                          }`}
                        >
                          <Camera className="h-3 w-3" />
                          {snapshotEnabled ? "Snap First: ON" : "Snap First: OFF"}
                        </button>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="font-mono font-semibold text-slate-100">
                        ${res.monthlyCostUsd.toFixed(2)}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        ${res.annualCostUsd.toFixed(0)}/yr
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {res.isOrphan && !isProtected ? (
                        <button
                          type="button"
                          disabled={snoozingId === res.id}
                          onClick={async () => {
                            setSnoozingId(res.id);
                            await onToggleSnooze(res.id, !res.snoozedUntil);
                            setSnoozingId(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-500 hover:text-white"
                        >
                          {res.snoozedUntil ? (
                            <>
                              <BellRing className="h-3 w-3 text-emerald-400" />
                              Unsnooze
                            </>
                          ) : (
                            <>
                              <BellOff className="h-3 w-3 text-slate-400" />
                              Snooze 7d
                            </>
                          )}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                          <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
                          Locked
                        </span>
                      )}
                    </td>
                  </tr>

                  {isExpanded && (
                    <tr key={`${res.id}-details`} className="bg-slate-950/75">
                      <td colSpan={8} className="px-6 py-3">
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                          <div>
                            <div className="mb-1 text-[11px] font-semibold text-slate-400 uppercase">
                              Detection & Safety Analysis
                            </div>
                            <ul className="space-y-1 text-xs text-slate-300">
                              {res.confidenceReasons.map((reason, i) => (
                                <li key={i} className="flex items-start gap-1.5">
                                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
                                  <span>{reason}</span>
                                </li>
                              ))}
                              {res.protectionReasons.map((reason, i) => (
                                <li key={i} className="flex items-start gap-1.5 text-rose-300">
                                  <Lock className="mt-0.5 h-3 w-3 shrink-0" />
                                  <span>{reason}</span>
                                </li>
                              ))}
                            </ul>
                          </div>

                          <div>
                            <div className="mb-1 text-[11px] font-semibold text-slate-400 uppercase">
                              CloudTrail & IaC Tags
                            </div>
                            {res.cloudTrail ? (
                              <div className="mb-2 font-mono text-[11px] text-sky-300">
                                {res.cloudTrail.eventName} by {res.cloudTrail.username} at{" "}
                                {new Date(res.cloudTrail.eventTime).toLocaleDateString()}
                              </div>
                            ) : (
                              <div className="mb-2 text-[11px] text-slate-500">
                                No CloudTrail creation event cached
                              </div>
                            )}
                            <div className="flex flex-wrap gap-1">
                              {Object.keys(res.tags).length === 0 ? (
                                <span className="text-[11px] text-slate-500">
                                  No tags (attributed via CloudTrail window)
                                </span>
                              ) : (
                                Object.entries(res.tags).map(([k, v]) => (
                                  <span
                                    key={k}
                                    className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
                                  >
                                    {k}={v}
                                  </span>
                                ))
                              )}
                            </div>
                          </div>

                          <div>
                            <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-400 uppercase">
                              <Terminal className="h-3 w-3" />
                              Resource Metadata
                            </div>
                            <div className="space-y-0.5 font-mono text-[11px] text-slate-400">
                              <div>State: {res.state}</div>
                              {res.sizeGiB !== undefined && (
                                <div>
                                  Volume: {res.sizeGiB} GiB ({res.volumeType})
                                </div>
                              )}
                              {res.publicIp && <div>Public IP: {res.publicIp}</div>}
                              {res.vpcId && <div>VPC: {res.vpcId}</div>}
                              {res.blocksIds.length > 0 && (
                                <div className="text-amber-300">
                                  Must delete before: {res.blocksIds.join(", ")}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
