import { NextResponse } from "next/server";
import type { EventStatus } from "@/lib/config";
import { updateEvent } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_STATUS: EventStatus[] = ["pending", "confirmed", "dismissed"];

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const eventId = Number(id);
  if (!Number.isFinite(eventId)) {
    return NextResponse.json({ ok: false, error: "Invalid event id." }, { status: 400 });
  }
  try {
    const body = (await request.json()) as {
      status?: string;
      notes?: string;
      reviewer?: string;
    };
    if (body.status && !VALID_STATUS.includes(body.status as EventStatus)) {
      return NextResponse.json({ ok: false, error: "Invalid review status." }, { status: 400 });
    }
    const updated = await updateEvent(eventId, {
      status: body.status as EventStatus | undefined,
      notes: typeof body.notes === "string" ? body.notes : undefined,
      reviewer: typeof body.reviewer === "string" ? body.reviewer : undefined,
    });
    if (!updated) {
      return NextResponse.json({ ok: false, error: "Event not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, event: updated });
  } catch (error) {
    console.error("event update failed", error);
    return NextResponse.json({ ok: false, error: "Could not save the review." }, { status: 500 });
  }
}
