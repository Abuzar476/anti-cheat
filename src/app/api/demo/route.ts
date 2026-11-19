import { NextResponse } from "next/server";
import { createDemoSession } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const id = await createDemoSession();
    return NextResponse.json({ ok: true, sessionId: id, analysisUrl: `/analysis/${id}` });
  } catch (error) {
    console.error("demo session failed", error);
    return NextResponse.json(
      { ok: false, error: "Could not prepare the demo session." },
      { status: 500 },
    );
  }
}
