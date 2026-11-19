import { NextResponse } from "next/server";
import { getSettings, saveSettings } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const config = await getSettings();
    return NextResponse.json({ ok: true, settings: config });
  } catch (error) {
    console.error("settings read failed", error);
    return NextResponse.json({ ok: false, error: "Could not load settings." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const config = await saveSettings(body);
    return NextResponse.json({ ok: true, settings: config });
  } catch (error) {
    console.error("settings save failed", error);
    return NextResponse.json({ ok: false, error: "Could not save settings." }, { status: 400 });
  }
}
