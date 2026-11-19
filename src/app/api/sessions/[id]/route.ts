import { NextResponse } from "next/server";
import { advanceProcessing, deleteSession, getSessionBundle } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const url = new URL(request.url);
  try {
    let summary = null;
    if (url.searchParams.get("advance") === "1") {
      summary = await advanceProcessing(id);
    }
    const bundle = await getSessionBundle(id);
    if (!bundle) {
      return NextResponse.json({ ok: false, error: "Session not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, ...bundle, summary: summary ?? bundle.session });
  } catch (error) {
    console.error("session read failed", error);
    return NextResponse.json({ ok: false, error: "Could not load the session." }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    const removed = await deleteSession(id);
    if (!removed) {
      return NextResponse.json({ ok: false, error: "Session not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("session delete failed", error);
    return NextResponse.json({ ok: false, error: "Could not delete session data." }, { status: 500 });
  }
}
