import { NextRequest, NextResponse } from "next/server";
import { getCurrentScan, getStore, runScan } from "@/lib/store";

function getSessionId(req: NextRequest): string | null {
  return req.headers.get("x-reaper-session") ?? req.cookies.get("reaper_sid")?.value ?? null;
}

export async function GET(req: NextRequest) {
  try {
    const sid = getSessionId(req);
    const scan = await getCurrentScan({ sessionTokenId: sid });
    const store = getStore();
    return NextResponse.json({
      scan,
      auditLogs: store.auditLogs,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to retrieve scan state" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const sid = getSessionId(req);
    const body = await req.json().catch(() => ({}));
    const regions = Array.isArray(body?.regions) ? body.regions : undefined;
    const forceDemo = Boolean(body?.forceDemo);

    const scan = await runScan({
      sessionTokenId: sid,
      forceDemo,
      regions,
    });
    const store = getStore();

    return NextResponse.json({
      scan,
      auditLogs: store.auditLogs,
    });
  } catch (err) {
    const message = (err as Error).message || "Scan failed";
    const status = message.toLowerCase().includes("authentication failed") ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
