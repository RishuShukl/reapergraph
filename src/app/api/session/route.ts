import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  clearLiveSessionCredentials,
  getStore,
  resolveSessionCredentials,
  runScan,
  setLiveSessionCredentials,
} from "@/lib/store";

function getSessionId(req: NextRequest): string | null {
  return req.headers.get("x-reaper-session") ?? req.cookies.get("reaper_sid")?.value ?? null;
}

export async function GET(req: NextRequest) {
  const sid = getSessionId(req);
  const creds = resolveSessionCredentials(sid);
  return NextResponse.json({
    connected: Boolean(creds),
    mode: creds ? "LIVE_AWS" : "DEMO",
    regions: creds?.regions ?? ["us-east-1", "ap-south-1"],
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const accessKeyId = typeof body?.accessKeyId === "string" ? body.accessKeyId.trim() : "";
    const secretAccessKey =
      typeof body?.secretAccessKey === "string" ? body.secretAccessKey.trim() : "";
    const sessionToken =
      typeof body?.sessionToken === "string" && body.sessionToken.trim()
        ? body.sessionToken.trim()
        : undefined;
    const regions: string[] =
      Array.isArray(body?.regions) && body.regions.length > 0
        ? body.regions
        : typeof body?.region === "string" && body.region.trim()
          ? body.region
              .split(",")
              .map((s: string) => s.trim())
              .filter(Boolean)
          : ["us-east-1", "ap-south-1"];

    if (!accessKeyId || !secretAccessKey) {
      return NextResponse.json(
        { error: "AWS Access Key ID and Secret Access Key are required." },
        { status: 400 }
      );
    }

    const sid = getSessionId(req) ?? crypto.randomUUID();
    // Stored strictly in server memory; never logged or persisted to disk
    setLiveSessionCredentials(sid, {
      accessKeyId,
      secretAccessKey,
      sessionToken,
      regions,
    });

    try {
      const scan = await runScan({ sessionTokenId: sid, regions });
      const store = getStore();
      const res = NextResponse.json({
        connected: true,
        scan,
        auditLogs: store.auditLogs,
      });
      res.cookies.set("reaper_sid", sid, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
      });
      return res;
    } catch (scanErr) {
      clearLiveSessionCredentials(sid);
      return NextResponse.json(
        { error: (scanErr as Error).message || "Failed to authenticate with AWS" },
        { status: 401 }
      );
    }
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Invalid AWS session request" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const sid = getSessionId(req);
  clearLiveSessionCredentials(sid);
  const scan = await runScan({ forceDemo: true });
  const store = getStore();
  const res = NextResponse.json({
    connected: false,
    scan,
    auditLogs: store.auditLogs,
  });
  res.cookies.delete("reaper_sid");
  return res;
}
