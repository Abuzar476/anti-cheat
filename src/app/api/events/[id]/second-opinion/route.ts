import { NextResponse } from "next/server";
import { getEvent, setEventAiOpinion } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-5";
const DISCLAIMER = "AI assistance only. Final decision rests with the invigilator.";

const SYSTEM_PROMPT = `You are a neutral review assistant for an exam invigilation system.
You never accuse anyone of cheating and never infer intent, emotion, or identity.
Describe only what is physically visible in the supplied snapshot and structured detections.
Assess whether the flagged behaviour may be innocent (for example: thinking, stretching,
reading the question paper, reaching for a pen) or whether it warrants closer human review.
Output 3 short bullet points and one closing sentence. Be factual, calm and non-judgemental.
Never recommend disciplinary action.`;

async function fetchSnapshotImage(snapshotUrl: string | null): Promise<string | null> {
  if (!snapshotUrl || !/^https?:\/\//.test(snapshotUrl)) return null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(snapshotUrl, { signal: controller.signal });
    clearTimeout(timeout);
    if (!response.ok) return null;
    const contentType = response.headers.get("content-type") ?? "image/jpeg";
    if (!contentType.startsWith("image/")) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > 4 * 1024 * 1024) return null;
    return buffer.toString("base64");
  } catch {
    return null;
  }
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const eventId = Number(id);
  if (!Number.isFinite(eventId)) {
    return NextResponse.json({ ok: false, error: "Invalid event id." }, { status: 400 });
  }
  const event = await getEvent(eventId);
  if (!event) {
    return NextResponse.json({ ok: false, error: "Event not found." }, { status: 404 });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    await setEventAiOpinion(eventId, {
      opinion: null,
      model: null,
      status: "unavailable",
    });
    return NextResponse.json({
      ok: true,
      available: false,
      status: "unavailable",
      opinion: null,
      disclaimer: DISCLAIMER,
      message:
        "AI second opinion skipped: ANTHROPIC_API_KEY is not configured. Human review is still fully available.",
    });
  }

  const image = await fetchSnapshotImage(event.snapshotUrl);
  const contextText = [
    `Flag for human review: ${event.reason}`,
    `Severity weight: ${event.weight} (${event.severity})`,
    `Timestamp in recording: ${event.videoTimeSec.toFixed(1)}s`,
    `Student track: ${event.studentLabel} (anonymous track id ${event.studentKey})`,
    `Observable detail from the rule engine: ${event.details}`,
    `Reviewer decision so far: ${event.status}`,
    "Reminder: the person has not been accused of anything. Provide an observational second opinion only.",
  ].join("\n");

  const content: Array<Record<string, unknown>> = [
    image
      ? {
          type: "image",
          source: { type: "base64", media_type: "image/jpeg", data: image },
        }
      : { type: "text", text: "No snapshot image is available for this event." },
    { type: "text", text: contextText },
  ];

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 420,
        temperature: 0.2,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content }],
      }),
      signal: AbortSignal.timeout(45000),
    });

    if (!response.ok) {
      const detail = await response.text();
      console.error("anthropic error", response.status, detail.slice(0, 400));
      await setEventAiOpinion(eventId, { opinion: null, model: MODEL, status: "error" });
      return NextResponse.json({
        ok: true,
        available: false,
        status: "error",
        opinion: null,
        disclaimer: DISCLAIMER,
        message: `AI second opinion unavailable (${response.status}). The flag stays open for human review.`,
      });
    }

    const payload = (await response.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    const opinion =
      payload.content
        ?.filter((block) => block.type === "text" && block.text)
        .map((block) => block.text)
        .join("\n")
        .trim() ?? "";

    await setEventAiOpinion(eventId, {
      opinion: opinion || null,
      model: MODEL,
      status: opinion ? "ready" : "error",
    });
    return NextResponse.json({
      ok: true,
      available: Boolean(opinion),
      status: opinion ? "ready" : "error",
      opinion: opinion || null,
      model: MODEL,
      disclaimer: DISCLAIMER,
      message: opinion ? undefined : "The AI returned an empty response.",
    });
  } catch (error) {
    console.error("second opinion failed", error);
    await setEventAiOpinion(eventId, { opinion: null, model: MODEL, status: "error" });
    return NextResponse.json({
      ok: true,
      available: false,
      status: "error",
      opinion: null,
      disclaimer: DISCLAIMER,
      message: "AI second opinion request failed or timed out. Human review is unaffected.",
    });
  }
}
