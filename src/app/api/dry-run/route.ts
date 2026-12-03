import { NextRequest, NextResponse } from "next/server";
import { getStore, runDryRun } from "@/lib/store";

function getSessionId(req: NextRequest): string | null {
  return req.headers.get("x-reaper-session") ?? req.cookies.get("reaper_sid")?.value ?? null;
}

export async function POST(req: NextRequest) {
  try {
    const sid = getSessionId(req);
    const body = await req.json().catch(() => ({}));
    const resourceIds: string[] = Array.isArray(body?.resourceIds) ? body.resourceIds : [];
    const snapshotOverrides: Record<string, boolean> | undefined =
      body?.snapshotOverrides && typeof body.snapshotOverrides === "object"
        ? body.snapshotOverrides
        : undefined;
    const overrideProtection = Boolean(body?.overrideProtection);
    const protectionConfirmation =
      typeof body?.protectionConfirmation === "string" ? body.protectionConfirmation : undefined;

    if (resourceIds.length === 0) {
      return NextResponse.json(
        { error: "At least one resourceId must be provided for dry-run." },
        { status: 400 }
      );
    }

    const dryRun = await runDryRun({
      resourceIds,
      snapshotOverrides,
      overrideProtection,
      protectionConfirmation,
      sessionTokenId: sid,
    });

    const store = getStore();
    return NextResponse.json({ dryRun, auditLogs: store.auditLogs });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Dry-run failed" },
      { status: 500 }
    );
  }
}
