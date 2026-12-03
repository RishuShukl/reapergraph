import { NextResponse } from "next/server";
import { getStore, resetChaosSandbox } from "@/lib/store";

export async function POST() {
  try {
    const scan = await resetChaosSandbox();
    const store = getStore();
    return NextResponse.json({
      scan,
      auditLogs: store.auditLogs,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to reset Chaos Sandbox" },
      { status: 500 }
    );
  }
}
