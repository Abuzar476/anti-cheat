import { NextResponse } from "next/server";
import { buildScenario } from "@/lib/demo";
import { statusAt } from "@/lib/rules";
import {
  appendLiveEvents,
  createLiveSession,
  finalizeLiveSession,
  getSessionBundle,
  getSettings,
  type NewLiveEvent,
} from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIVE_DURATION_SEC = 60;

function scenarioForLive(settings: Awaited<ReturnType<typeof getSettings>>) {
  return buildScenario({
    compact: true,
    durationSec: LIVE_DURATION_SEC,
    fps: settings.fps,
    settings,
  });
}

export async function POST(request: Request) {
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const action = String(body.action ?? "start");
  const settings = await getSettings();

  try {
    if (action === "start") {
      const title =
        typeof body.title === "string" && body.title.trim().length > 0
          ? body.title.trim().slice(0, 120)
          : `Live session · ${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
      const sessionId = await createLiveSession(title);
      return NextResponse.json({ ok: true, sessionId, durationSec: LIVE_DURATION_SEC });
    }

    const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
    if (!sessionId) {
      return NextResponse.json({ ok: false, error: "sessionId is required." }, { status: 400 });
    }
    const rawT = Number(body.t ?? 0);
    const t = Math.max(0, Math.min(LIVE_DURATION_SEC, Number.isFinite(rawT) ? rawT : 0));
    const scenario = scenarioForLive(settings);
    const eventsUpTo = scenario.events.filter((event) => event.videoTimeSec <= t);

    if (action === "end") {
      const stored = await getSessionBundle(sessionId);
      const existing = stored?.events ?? [];
      const merged = [
        ...existing.map((event) => ({
          studentKey: event.studentKey,
          studentLabel: event.studentLabel,
          code: event.code,
          reason: event.reason,
          severity: event.severity,
          weight: event.weight,
          videoTimeSec: event.videoTimeSec,
          windowStart: event.windowStart,
          windowEnd: event.windowEnd,
          details: event.details,
          bbox: event.bbox,
          dismissed: event.status === "dismissed",
        })),
      ];
      const finalStudents = scenario.students.map((student) => {
        const studentEvents = merged.filter((event) => event.studentKey === student.id);
        return {
          id: student.id,
          label: student.label,
          seat: student.seat,
          status: statusAt(
            t,
            studentEvents.map((event) => ({
              videoTimeSec: event.videoTimeSec,
              weight: event.weight,
              dismissed: event.dismissed,
            })),
            settings,
          ),
        };
      });
      const overlay = scenario.overlay.filter((frame) => frame.t <= Math.max(1, Math.ceil(t)));
      const summary = {
        totalFlags: merged.length,
        red: finalStudents.filter((student) => student.status === "red").length,
        yellow: finalStudents.filter((student) => student.status === "yellow").length,
        blue: finalStudents.filter((student) => student.status === "blue").length,
      };
      const session = await finalizeLiveSession(sessionId, {
        durationSec: Math.max(1, t),
        overlay,
        students: finalStudents,
        summary,
      });
      return NextResponse.json({
        ok: true,
        session,
        analysisUrl: `/analysis/${sessionId}`,
        summary,
      });
    }

    // Default action: tick
    const incoming: NewLiveEvent[] = eventsUpTo.map((event) => ({
      studentKey: event.studentId,
      studentLabel: event.studentLabel,
      code: event.code,
      reason: event.reason,
      severity: event.severity,
      weight: event.weight,
      videoTimeSec: event.videoTimeSec,
      windowStart: event.windowStart,
      windowEnd: event.windowEnd,
      details: event.details,
      bbox: event.bbox,
    }));
    const allEvents = await appendLiveEvents(sessionId, incoming);
    const frameIndex = Math.min(scenario.overlay.length - 1, Math.floor(t));
    const baseFrame = scenario.overlay[frameIndex];
    const boxes = baseFrame.boxes.map((box) => {
      const studentEvents = allEvents
        .filter((event) => event.studentKey === box.id)
        .map((event) => ({
          videoTimeSec: event.videoTimeSec,
          weight: event.weight,
          dismissed: event.status === "dismissed",
        }));
      const status = statusAt(t, studentEvents, settings);
      const activeEvent = allEvents
        .filter(
          (event) =>
            event.studentKey === box.id &&
            event.status !== "dismissed" &&
            event.videoTimeSec <= t &&
            t - event.videoTimeSec <= settings.statusWindowSec,
        )
        .sort((a, b) => b.videoTimeSec - a.videoTimeSec)[0];
      return {
        ...box,
        status,
        reason: status !== "blue" && activeEvent ? activeEvent.reason : undefined,
      };
    });
    return NextResponse.json({
      ok: true,
      t,
      boxes,
      events: allEvents,
      durationSec: LIVE_DURATION_SEC,
      statuses: boxes.reduce<Record<string, string>>((acc, box) => {
        acc[box.id] = box.status;
        return acc;
      }, {}),
    });
  } catch (error) {
    console.error("live action failed", error);
    return NextResponse.json(
      { ok: false, error: "Live session request failed." },
      { status: 500 },
    );
  }
}
