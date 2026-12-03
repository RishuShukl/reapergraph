import { NextRequest, NextResponse } from "next/server";
import { executeReap, getCurrentScan, getStore } from "@/lib/store";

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
        { error: "At least one resourceId must be provided to reap." },
        { status: 400 }
      );
    }

    // Enforce explicit guard if caller directly targets ONLY protected resources without valid confirmation
    const current = await getCurrentScan({ sessionTokenId: sid });
    const targeted = current.resources.filter((r) => resourceIds.includes(r.id));
    const hasProtected = targeted.some((r) => r.confidence === "IN_USE_PROTECTED");
    const validOverride = overrideProtection && protectionConfirmation === "CONFIRM_OVERRIDE";

    if (hasProtected && !validOverride && targeted.every((r) => r.confidence === "IN_USE_PROTECTED")) {
      return NextResponse.json(
        {
          error:
            "Blocked by safety guardrail: IN_USE_PROTECTED resources cannot be deleted without overrideProtection=true and protectionConfirmation='CONFIRM_OVERRIDE'.",
        },
        { status: 403 }
      );
    }

    const result = await executeReap({
      resourceIds,
      snapshotOverrides,
      overrideProtection,
      protectionConfirmation,
      sessionTokenId: sid,
    });

    const store = getStore();
    return NextResponse.json({
      result,
      scan: result.scan,
      auditLogs: store.auditLogs,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Reap execution failed" },
      { status: 500 }
    );
  }
}
