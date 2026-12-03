"use client";

import { Download, FileCode2, FileJson, FileText, History } from "lucide-react";
import type { AuditLogEntry } from "@/types/reaper";

interface AuditExportPanelProps {
  auditLogs: AuditLogEntry[];
  onExport: (format: "json" | "markdown" | "bash") => Promise<void>;
}

export function AuditExportPanel({ auditLogs, onExport }: AuditExportPanelProps) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-slate-100">
            Audit Trail & CI/CD Exports
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onExport("json")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-300"
          >
            <FileJson className="h-3.5 w-3.5 text-sky-400" />
            Audit JSON
          </button>
          <button
            type="button"
            onClick={() => onExport("markdown")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300"
          >
            <FileText className="h-3.5 w-3.5 text-emerald-400" />
            Audit Markdown
          </button>
          <button
            type="button"
            onClick={() => onExport("bash")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300"
          >
            <FileCode2 className="h-3.5 w-3.5 text-amber-400" />
            <Download className="h-3 w-3" />
            AWS CLI Cleanup (.sh)
          </button>
        </div>
      </div>

      <div className="mt-3 max-h-56 space-y-2 overflow-y-auto pr-1">
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500">No audit events recorded in this session yet.</p>
        ) : (
          auditLogs.map((entry) => (
            <div
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/70 px-3 py-2 text-xs"
            >
              <div className="flex items-center gap-2.5">
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                  {entry.action}
                </span>
                <span className="text-slate-200">{entry.summary}</span>
              </div>
              <span className="font-mono text-[10px] text-slate-500">
                {new Date(entry.timestamp).toLocaleTimeString()}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
