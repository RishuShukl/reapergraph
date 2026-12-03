import { NextRequest, NextResponse } from "next/server";
import { getStore, toggleSnoozeResource } from "@/lib/store";

function getSessionId(req: NextRequest): string | null {
  return req.headers.get("x-reaper-session") ?? req.cookies.get("reaper_sid")?.value ?? null;
}

export async function POST(req: NextRequest) {
  try {
    const sid = getSessionId(req);
    const body = await req.json().catch(() => ({}));
    const resourceId = typeof body?.resourceId === "string" ? body.resourceId : "";
    const snooze = body?.snooze !== false;
    const days = typeof body?.days === "number" ? body.days : 7;
    const reason = typeof body?.reason === "string" ? body.reason : undefined;

    if (!resourceId) {
      return NextResponse.json({ error: "resourceId is required" }, { status: 400 });
    }

    const scan = await toggleSnoozeResource({
      resourceId,
      snooze,
      days,
      reason,
      sessionTokenId: sid,
    });

    const store = getStore();
    return NextResponse.json({ scan, auditLogs: store.auditLogs });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to update snooze status" },
      { status: 500 }
    );
  }
}
