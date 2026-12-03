import { NextRequest, NextResponse } from "next/server";
import { buildTeardownPlan } from "@/lib/engine/dag";
import { generateAuditMarkdown, generateAwsCliBashScript } from "@/lib/engine/exporter";
import { getCurrentScan, getStore } from "@/lib/store";

function getSessionId(req: NextRequest): string | null {
  return req.headers.get("x-reaper-session") ?? req.cookies.get("reaper_sid")?.value ?? null;
}

export async function POST(req: NextRequest) {
  try {
    const sid = getSessionId(req);
    const body = await req.json().catch(() => ({}));
    const format: "json" | "markdown" | "bash" = body?.format ?? "json";
    const resourceIds: string[] = Array.isArray(body?.resourceIds) ? body.resourceIds : [];
    const snapshotOverrides: Record<string, boolean> | undefined = body?.snapshotOverrides;

    const scan = await getCurrentScan({ sessionTokenId: sid });
    const store = getStore();

    const targetIds =
      resourceIds.length > 0
        ? resourceIds
        : scan.resources
            .filter((r) => r.isOrphan && r.confidence !== "IN_USE_PROTECTED" && !r.snoozedUntil)
            .map((r) => r.id);

    const dryRun =
      targetIds.length > 0
        ? buildTeardownPlan(scan.resources, {
            resourceIds: targetIds,
            snapshotOverrides,
            mode: scan.mode,
          })
        : store.lastDryRun;

    if (format === "bash") {
      if (!dryRun || dryRun.steps.length === 0) {
        return NextResponse.json(
          { error: "No eligible orphan resources available to generate cleanup script." },
          { status: 400 }
        );
      }
      const script = generateAwsCliBashScript(dryRun);
      return new NextResponse(script, {
        status: 200,
        headers: {
          "Content-Type": "text/x-shellscript; charset=utf-8",
          "Content-Disposition": 'attachment; filename="reapergraph-cleanup.sh"',
        },
      });
    }

    if (format === "markdown") {
      const md = generateAuditMarkdown(scan, store.auditLogs, dryRun);
      return new NextResponse(md, {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": 'attachment; filename="reapergraph-audit-report.md"',
        },
      });
    }

    const jsonReport = {
      generatedAt: new Date().toISOString(),
      scan,
      plannedTeardown: dryRun,
      auditLogs: store.auditLogs,
    };
    return new NextResponse(JSON.stringify(jsonReport, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="reapergraph-audit-report.json"',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Export failed" },
      { status: 500 }
    );
  }
}
