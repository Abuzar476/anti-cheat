import { NextResponse } from "next/server";
import { createUploadSession, listSessions } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FILE_BYTES = 160 * 1024 * 1024;

export async function GET() {
  try {
    const sessions = await listSessions();
    return NextResponse.json({ ok: true, sessions });
  } catch (error) {
    console.error("list sessions failed", error);
    return NextResponse.json({ ok: false, error: "Could not load sessions." }, { status: 500 });
  }
}

function decodeDataUrl(value: string): Buffer | null {
  const match = /^data:image\/(?:jpeg|jpg|png);base64,(.+)$/i.exec(value);
  if (!match) return null;
  try {
    return Buffer.from(match[1], "base64");
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("video");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { ok: false, error: "Attach a video file (mp4, avi, mov, webm)." },
        { status: 400 },
      );
    }
    if (file.size === 0) {
      return NextResponse.json({ ok: false, error: "The uploaded file is empty." }, { status: 400 });
    }
    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { ok: false, error: "File too large. Limit is 160 MB." },
        { status: 413 },
      );
    }
    const extension = (file.name.split(".").pop() ?? "").toLowerCase();
    if (!["mp4", "avi", "mov", "webm", "mkv"].includes(extension)) {
      return NextResponse.json(
        { ok: false, error: "Unsupported format. Use mp4, avi, mov, mkv or webm." },
        { status: 415 },
      );
    }
    const durationRaw = Number(form.get("durationSec") ?? 0);
    const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : 90;
    const titleRaw = String(form.get("title") ?? "").trim();
    const title = titleRaw.length > 0 ? titleRaw.slice(0, 120) : `Upload · ${file.name}`;
    const posterDataUrl = String(form.get("poster") ?? "");
    const poster = posterDataUrl ? decodeDataUrl(posterDataUrl) : null;

    const video = Buffer.from(await file.arrayBuffer());
    const id = await createUploadSession({
      title,
      fileName: file.name,
      durationSec,
      video,
      poster,
    });
    return NextResponse.json({ ok: true, sessionId: id, progressUrl: `/api/sessions/${id}` });
  } catch (error) {
    console.error("upload failed", error);
    return NextResponse.json(
      { ok: false, error: "Upload failed while saving the file." },
      { status: 500 },
    );
  }
}
