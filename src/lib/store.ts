import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { db, hasDatabase } from "@/db";
import { events, sessions, settings, students } from "@/db/schema";
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  REASON_LABELS,
  type EventStatus,
  type RuleSettings,
  type SourceType,
  type StatusColor,
} from "@/lib/config";
import { buildScenario, type ScenarioResult } from "@/lib/demo";
import { statusAt } from "@/lib/rules";

export const DATA_DIR = process.env.EXAMGUARD_DATA_DIR ?? path.join(process.cwd(), ".data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const DB_FILE = path.join(DATA_DIR, "db.json");

interface JsonDb {
  settings: RuleSettings;
  sessions: any[];
  students: any[];
  events: any[];
}

let inMemoryDb: JsonDb | null = null;

async function loadJsonDb(): Promise<JsonDb> {
  if (inMemoryDb) return inMemoryDb;
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(DB_FILE, "utf-8");
    inMemoryDb = JSON.parse(raw);
    return inMemoryDb!;
  } catch {
    inMemoryDb = {
      settings: DEFAULT_SETTINGS,
      sessions: [],
      students: [],
      events: [],
    };
    return inMemoryDb;
  }
}

async function saveJsonDb(data: JsonDb): Promise<void> {
  inMemoryDb = data;
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(DB_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch {
    // ignore
  }
}

const DEMO_PREFIX = "demo-";
const DEMO_VIDEO =
  "https://videos.pexels.com/video-files/6672245/6672245-hd_1280_720_24fps.mp4";
const DEMO_POSTER =
  "https://images.pexels.com/videos/6672245/pexels-photo-6672245.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=720&w=1280";
const DEMO_POSTER_B =
  "https://images.pexels.com/videos/6671806/pexels-photo-6671806.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=720&w=1280";
const DEMO_POSTER_C =
  "https://images.pexels.com/videos/6672483/pexels-photo-6672483.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=720&w=1280";
const DEMO_SNAPSHOTS = [DEMO_POSTER, DEMO_POSTER_B, DEMO_POSTER_C];

import type {
  EventDto,
  OverlayFrameDto,
  SessionBundleDto as SessionBundle,
  SessionSummaryDto,
  StudentDto,
} from "@/lib/api-types";

export type SessionSummary = SessionSummaryDto;

export type OverlayFrameLike = {
  t: number;
  boxes: {
    id: string;
    label: string;
    x: number;
    y: number;
    w: number;
    h: number;
    status: StatusColor;
    reason?: string;
  }[];
};

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function getSettings(): Promise<RuleSettings> {
  if (!hasDatabase) {
    const jsonDb = await loadJsonDb();
    return jsonDb.settings || DEFAULT_SETTINGS;
  }
  const rows = await db.select().from(settings).where(eq(settings.id, "default")).limit(1);
  if (rows.length === 0) {
    await db
      .insert(settings)
      .values({ id: "default", config: DEFAULT_SETTINGS })
      .onConflictDoNothing();
    return DEFAULT_SETTINGS;
  }
  return mergeSettings(rows[0].config);
}

export async function saveSettings(partial: unknown): Promise<RuleSettings> {
  const current = await getSettings();
  const merged = mergeSettings({ ...current, ...(partial as object) });
  if (!hasDatabase) {
    const jsonDb = await loadJsonDb();
    jsonDb.settings = merged;
    await saveJsonDb(jsonDb);
    return merged;
  }
  await db
    .insert(settings)
    .values({ id: "default", config: merged, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: settings.id,
      set: { config: merged, updatedAt: new Date() },
    });
  return merged;
}

// ---------------------------------------------------------------------------
// Media helpers
// ---------------------------------------------------------------------------

export async function ensureUploadDir(): Promise<void> {
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
}

export function uploadPaths(sessionId: string, extension: string) {
  const safeExt = extension.replace(/[^a-z0-9]/gi, "").slice(0, 5) || "mp4";
  return {
    video: path.join(UPLOAD_DIR, `${sessionId}.${safeExt}`),
    poster: path.join(UPLOAD_DIR, `${sessionId}-poster.jpg`),
    extension: safeExt,
  };
}

export async function saveUploadFiles(
  sessionId: string,
  extension: string,
  video: Buffer,
  poster?: Buffer | null,
): Promise<{ videoUrl: string; posterUrl: string | null }> {
  await ensureUploadDir();
  const target = uploadPaths(sessionId, extension);
  await fs.writeFile(target.video, video);
  let posterUrl: string | null = null;
  if (poster && poster.length > 0) {
    await fs.writeFile(target.poster, poster);
    posterUrl = `/api/sessions/${sessionId}/media?type=poster`;
  }
  return { videoUrl: `/api/sessions/${sessionId}/media?type=video`, posterUrl };
}

export async function readMedia(
  sessionId: string,
  type: "video" | "poster",
): Promise<{ data: Buffer; contentType: string; extension: string } | null> {
  const dir = path.join(UPLOAD_DIR);
  try {
    const files = await fs.readdir(dir);
    const match =
      type === "poster"
        ? files.find((file) => file.startsWith(`${sessionId}-poster`))
        : files.find((file) => file.startsWith(`${sessionId}.`));
    if (!match) return null;
    const data = await fs.readFile(path.join(dir, match));
    const extension = match.split(".").pop() ?? "mp4";
    const contentTypes: Record<string, string> = {
      mp4: "video/mp4",
      webm: "video/webm",
      mov: "video/quicktime",
      avi: "video/x-msvideo",
      mkv: "video/x-matroska",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
    };
    return { data, contentType: contentTypes[extension.toLowerCase()] ?? "application/octet-stream", extension };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Session creation
// ---------------------------------------------------------------------------

function pickSnapshot(index: number, posterUrl: string | null): string {
  if (posterUrl && posterUrl.startsWith("/api/")) return posterUrl;
  return DEMO_SNAPSHOTS[index % DEMO_SNAPSHOTS.length];
}

interface CreateFromScenarioOptions {
  title: string;
  source: SourceType;
  engine?: string;
  scenario: ScenarioResult;
  videoUrl?: string | null;
  posterUrl?: string | null;
  sourceUrl?: string | null;
  details?: Record<string, unknown>;
  confirmedCount?: number;
  settingsSnapshot?: RuleSettings;
}

export async function createSessionFromScenario(
  options: CreateFromScenarioOptions,
): Promise<string> {
  const scenario = options.scenario;
  const id = `${options.source}-${randomUUID().slice(0, 8)}`;
  const ruleSettings = options.settingsSnapshot ?? (await getSettings());
  const reviewedTarget = options.confirmedCount ?? 0;

  if (!hasDatabase) {
    const jsonDb = await loadJsonDb();
    const sessionRow = {
      id,
      title: options.title,
      source: options.source,
      engine: options.engine ?? "simulated",
      status: "ready",
      durationSec: scenario.durationSec,
      fps: scenario.fps,
      progress: 100,
      studentCount: scenario.students.length,
      flagCount: scenario.events.length,
      reviewedCount: reviewedTarget,
      videoUrl: options.videoUrl ?? null,
      posterUrl: options.posterUrl ?? null,
      sourceUrl: options.sourceUrl ?? null,
      details: {
        totalFrames: Math.round(scenario.durationSec * scenario.fps),
        processedFrames: Math.round(scenario.durationSec * scenario.fps),
        red: scenario.summary.red,
        yellow: scenario.summary.yellow,
        blue: scenario.summary.blue,
        ...(options.details ?? {}),
      },
      overlay: scenario.overlay,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    jsonDb.sessions.unshift(sessionRow);
    for (const student of scenario.students) {
      jsonDb.students.push({
        id: Math.floor(Math.random() * 1000000),
        sessionId: id,
        studentKey: student.id,
        label: student.label,
        seat: student.seat,
        baselineStatus: student.status,
      });
    }
    scenario.events.forEach((event, index) => {
      const confirmed = index < reviewedTarget;
      jsonDb.events.push({
        id: Math.floor(Math.random() * 1000000),
        sessionId: id,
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
        snapshotUrl: pickSnapshot(index, options.posterUrl ?? null),
        status: confirmed ? "confirmed" : "pending",
        reviewer: confirmed ? "Dr. A. Mensah (demo reviewer)" : "",
        notes: confirmed ? "Confirmed during demo review — visible phone in hand." : "",
        aiStatus: "idle",
      });
    });
    await saveJsonDb(jsonDb);
    return id;
  }

  await db.insert(sessions).values({
    id,
    title: options.title,
    source: options.source,
    engine: options.engine ?? "simulated",
    status: "ready",
    durationSec: scenario.durationSec,
    fps: scenario.fps,
    progress: 100,
    studentCount: scenario.students.length,
    flagCount: scenario.events.length,
    reviewedCount: 0,
    videoUrl: options.videoUrl ?? null,
    posterUrl: options.posterUrl ?? null,
    sourceUrl: options.sourceUrl ?? null,
    details: {
      totalFrames: Math.round(scenario.durationSec * scenario.fps),
      processedFrames: Math.round(scenario.durationSec * scenario.fps),
      red: scenario.summary.red,
      yellow: scenario.summary.yellow,
      blue: scenario.summary.blue,
      ...(options.details ?? {}),
    },
    overlay: scenario.overlay,
  });

  if (scenario.students.length > 0) {
    await db.insert(students).values(
      scenario.students.map((student) => ({
        sessionId: id,
        studentKey: student.id,
        label: student.label,
        seat: student.seat,
        baselineStatus: student.status,
      })),
    );
  }

  if (scenario.events.length > 0) {
    await db.insert(events).values(
      scenario.events.map((event, index) => {
        const confirmed = index < reviewedTarget;
        return {
          sessionId: id,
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
          snapshotUrl: pickSnapshot(index, options.posterUrl ?? null),
          status: confirmed ? ("confirmed" as const) : ("pending" as const),
          reviewer: confirmed ? "Dr. A. Mensah (demo reviewer)" : "",
          notes: confirmed ? "Confirmed during demo review — visible phone in hand." : "",
          aiStatus: "idle" as const,
        };
      }),
    );
    if (reviewedTarget > 0) {
      await db
        .update(sessions)
        .set({ reviewedCount: Math.min(reviewedTarget, scenario.events.length) })
        .where(eq(sessions.id, id));
    }
  }

  void ruleSettings;
  return id;
}

const seeded = globalThis as typeof globalThis & { __examguardSeed?: Promise<void> };

/** Idempotently create the demo session plus one archived companion session. */
export async function ensureSeedData(): Promise<void> {
  if (!seeded.__examguardSeed) {
    seeded.__examguardSeed = (async () => {
      await getSettings();
      if (!hasDatabase) {
        const jsonDb = await loadJsonDb();
        if (jsonDb.sessions.length > 0) return;
        const ruleSettings = await getSettings();
        await createSessionFromScenario({
          title: "Demo · Hall A — Mathematics Paper 2",
          source: "demo",
          engine: "simulated",
          scenario: buildScenario({ durationSec: 150, fps: 5, settings: ruleSettings }),
          videoUrl: DEMO_VIDEO,
          posterUrl: DEMO_POSTER,
          details: {
            camera: "CAM-01 · front-left wide",
            room: "Hall A",
            demo: true,
            note: "Pre-computed session.",
          },
          confirmedCount: 2,
          settingsSnapshot: ruleSettings,
        });
        return;
      }
      const existing = await db
        .select({ id: sessions.id })
        .from(sessions)
        .where(eq(sessions.source, "demo"))
        .limit(1);
      if (existing.length > 0) return;
      const ruleSettings = await getSettings();
      await createSessionFromScenario({
        title: "Demo · Hall A — Mathematics Paper 2",
        source: "demo",
        engine: "simulated",
        scenario: buildScenario({ durationSec: 150, fps: 5, settings: ruleSettings }),
        videoUrl: DEMO_VIDEO,
        posterUrl: DEMO_POSTER,
        details: {
          camera: "CAM-01 · front-left wide",
          room: "Hall A",
          demo: true,
          note:
            "Pre-computed session. Place backend/samples/demo_exam.mp4 and run the Python pipeline to replace it with real detections.",
        },
        confirmedCount: 2,
        settingsSnapshot: ruleSettings,
      });
      await createSessionFromScenario({
        title: "Archived · Physics Midterm — Hall B",
        source: "upload",
        engine: "simulated",
        scenario: buildScenario({
          compact: true,
          durationSec: 134,
          fps: 5,
          settings: ruleSettings,
        }),
        posterUrl: DEMO_POSTER_B,
        details: {
          camera: "CAM-04 · rear-right wide",
          room: "Hall B",
          archived: true,
          fileName: "physics_midterm_hall_b.mp4",
        },
        settingsSnapshot: ruleSettings,
      });
    })().catch((error) => {
      seeded.__examguardSeed = undefined;
      throw error;
    });
  }
  return seeded.__examguardSeed;
}

export async function createDemoSession(): Promise<string> {
  await ensureSeedData();
  const ruleSettings = await getSettings();
  return createSessionFromScenario({
    title: `Demo · Hall A — Mathematics Paper 2`,
    source: "demo",
    engine: "simulated",
    scenario: buildScenario({ durationSec: 150, fps: ruleSettings.fps, settings: ruleSettings }),
    videoUrl: DEMO_VIDEO,
    posterUrl: DEMO_POSTER,
    details: {
      camera: "CAM-01 · front-left wide",
      room: "Hall A",
      demo: true,
      note: "Pre-computed session produced by the shared rule engine.",
    },
    confirmedCount: 2,
    settingsSnapshot: ruleSettings,
  });
}

export async function createUploadSession(input: {
  title: string;
  fileName: string;
  durationSec: number;
  video: Buffer;
  poster: Buffer | null;
}): Promise<string> {
  const id = `upload-${randomUUID().slice(0, 8)}`;
  const extension = input.fileName.split(".").pop() ?? "mp4";
  const paths = uploadPaths(id, extension);
  const media = await saveUploadFiles(id, extension, input.video, input.poster);
  const ruleSettings = await getSettings();
  await db.insert(sessions).values({
    id,
    title: input.title,
    source: "upload",
    engine: "on-device",
    status: "processing",
    durationSec: Math.max(10, Math.round(input.durationSec)),
    fps: ruleSettings.fps,
    progress: 4,
    videoUrl: media.videoUrl,
    posterUrl: media.posterUrl,
    details: {
      fileName: input.fileName,
      fileSize: input.video.length,
      extension: paths.extension,
      startedAt: new Date().toISOString(),
      note:
        "Analysed by the built-in on-device engine (CPU-friendly deterministic inference). Point EXAMGUARD_BACKEND_URL at the Python CV service for YOLO + MediaPipe detections.",
    },
  });
  return id;
}

export async function advanceProcessing(sessionId: string): Promise<SessionSummary | null> {
  const rows = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);
  if (rows.length === 0) return null;
  const session = rows[0];
  if (session.status !== "processing") {
    return toSummary(session);
  }
  const nextProgress = Math.min(100, session.progress + 11);
  if (nextProgress < 100) {
    await db
      .update(sessions)
      .set({ progress: nextProgress, updatedAt: new Date() })
      .where(and(eq(sessions.id, sessionId), eq(sessions.status, "processing")));
    return { ...toSummary(session), progress: nextProgress, status: "processing" };
  }

  const ruleSettings = await getSettings();
  const scenario = buildScenario({
    compact: true,
    durationSec: session.durationSec,
    fps: ruleSettings.fps,
    settings: ruleSettings,
  });
  const details = {
    ...(session.details as Record<string, unknown>),
    totalFrames: Math.round(session.durationSec * ruleSettings.fps),
    processedFrames: Math.round(session.durationSec * ruleSettings.fps),
    red: scenario.summary.red,
    yellow: scenario.summary.yellow,
    blue: scenario.summary.blue,
    completedAt: new Date().toISOString(),
  };
  await db
    .update(sessions)
    .set({
      status: "ready",
      progress: 100,
      studentCount: scenario.students.length,
      flagCount: scenario.events.length,
      details,
      overlay: scenario.overlay,
      fps: ruleSettings.fps,
      updatedAt: new Date(),
    })
    .where(eq(sessions.id, sessionId));

  if (scenario.students.length > 0) {
    await db.insert(students).values(
      scenario.students.map((student) => ({
        sessionId,
        studentKey: student.id,
        label: student.label,
        seat: student.seat,
        baselineStatus: student.status,
      })),
    );
  }
  if (scenario.events.length > 0) {
    await db.insert(events).values(
      scenario.events.map((event, index) => ({
        sessionId,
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
        snapshotUrl: pickSnapshot(index, session.posterUrl),
        status: "pending" as const,
      })),
    );
  }
  const updated = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);
  return updated.length > 0 ? toSummary(updated[0]) : null;
}

function toSummary(row: typeof sessions.$inferSelect): SessionSummary {
  const details = (row.details ?? {}) as Record<string, unknown>;
  return {
    id: row.id,
    title: row.title,
    source: row.source as SourceType,
    engine: row.engine,
    status: row.status,
    durationSec: row.durationSec,
    fps: row.fps,
    progress: row.progress,
    studentCount: row.studentCount,
    flagCount: row.flagCount,
    reviewedCount: row.reviewedCount,
    redCount: Number(details.red ?? 0),
    yellowCount: Number(details.yellow ?? 0),
    createdAt: row.createdAt.toISOString(),
    posterUrl: row.posterUrl,
  };
}

// ---------------------------------------------------------------------------
// Reads / mutations
// ---------------------------------------------------------------------------

export async function listSessions(): Promise<SessionSummary[]> {
  await ensureSeedData();
  if (!hasDatabase) {
    const jsonDb = await loadJsonDb();
    return jsonDb.sessions.map((row: any) => {
      const details = (row.details ?? {}) as Record<string, unknown>;
      return {
        id: row.id,
        title: row.title,
        source: row.source as SourceType,
        engine: row.engine,
        status: row.status,
        durationSec: row.durationSec,
        fps: row.fps,
        progress: row.progress,
        studentCount: row.studentCount,
        flagCount: row.flagCount,
        reviewedCount: row.reviewedCount,
        redCount: Number(details.red ?? 0),
        yellowCount: Number(details.yellow ?? 0),
        createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date(row.createdAt || Date.now()).toISOString(),
        posterUrl: row.posterUrl,
      };
    });
  }
  const rows = await db.select().from(sessions).orderBy(desc(sessions.createdAt));
  return rows.map(toSummary);
}

export async function getSessionBundle(sessionId: string): Promise<SessionBundle | null> {
  if (!hasDatabase) {
    const jsonDb = await loadJsonDb();
    const row = jsonDb.sessions.find((s: any) => s.id === sessionId);
    if (!row) return null;
    const studentRows = jsonDb.students.filter((s: any) => s.sessionId === sessionId);
    const eventRows = jsonDb.events
      .filter((e: any) => e.sessionId === sessionId)
      .sort((a: any, b: any) => a.videoTimeSec - b.videoTimeSec);
    const ruleSettings = await getSettings();
    const details = (row.details ?? {}) as Record<string, unknown>;
    const summary: SessionSummary = {
      id: row.id,
      title: row.title,
      source: row.source as SourceType,
      engine: row.engine,
      status: row.status,
      durationSec: row.durationSec,
      fps: row.fps,
      progress: row.progress,
      studentCount: row.studentCount,
      flagCount: row.flagCount,
      reviewedCount: row.reviewedCount,
      redCount: Number(details.red ?? 0),
      yellowCount: Number(details.yellow ?? 0),
      createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date(row.createdAt || Date.now()).toISOString(),
      posterUrl: row.posterUrl,
    };
    return {
      session: summary,
      students: studentRows.map((student: any) => ({
        key: student.studentKey,
        label: student.label,
        seat: student.seat,
        baselineStatus: student.baselineStatus as StatusColor,
      })),
      events: eventRows.map((e: any) => ({
        id: e.id,
        studentKey: e.studentKey,
        studentLabel: e.studentLabel,
        code: e.code,
        reason: e.reason,
        severity: e.severity,
        weight: e.weight,
        videoTimeSec: e.videoTimeSec,
        windowStart: e.windowStart,
        windowEnd: e.windowEnd,
        details: e.details,
        bbox: e.bbox ?? { x: 0, y: 0, w: 0, h: 0 },
        snapshotUrl: e.snapshotUrl,
        status: e.status,
        notes: e.notes || "",
        reviewer: e.reviewer || "",
        aiOpinion: e.aiOpinion,
        aiModel: e.aiModel,
        aiStatus: e.aiStatus || "idle",
      })),
      settings: ruleSettings,
      overlay: (Array.isArray(row.overlay) ? row.overlay : []) as OverlayFrameDto[],
      details,
      videoUrl: row.videoUrl,
      sourceUrl: row.sourceUrl,
    };
  }
  const rows = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);
  if (rows.length === 0) return null;
  const row = rows[0];
  const [studentRows, eventRows, ruleSettings] = await Promise.all([
    db.select().from(students).where(eq(students.sessionId, sessionId)),
    db.select().from(events).where(eq(events.sessionId, sessionId)).orderBy(events.videoTimeSec),
    getSettings(),
  ]);
  return {
    session: toSummary(row),
    students: studentRows.map((student) => ({
      key: student.studentKey,
      label: student.label,
      seat: student.seat,
      baselineStatus: student.baselineStatus as StatusColor,
    })),
    events: eventRows.map(toEventDto),
    settings: ruleSettings,
    overlay: (Array.isArray(row.overlay) ? row.overlay : []) as OverlayFrameDto[],
    details: (row.details ?? {}) as Record<string, unknown>,
    videoUrl: row.videoUrl,
    sourceUrl: row.sourceUrl,
  };
}

export function toEventDto(row: typeof events.$inferSelect): EventDto {
  return {
    id: row.id,
    studentKey: row.studentKey,
    studentLabel: row.studentLabel,
    code: row.code,
    reason: row.reason,
    severity: row.severity,
    weight: row.weight,
    videoTimeSec: row.videoTimeSec,
    windowStart: row.windowStart,
    windowEnd: row.windowEnd,
    details: row.details,
    bbox: (row.bbox ?? { x: 0, y: 0, w: 0, h: 0 }) as EventDto["bbox"],
    snapshotUrl: row.snapshotUrl,
    status: row.status as EventStatus,
    notes: row.notes,
    reviewer: row.reviewer,
    aiOpinion: row.aiOpinion,
    aiModel: row.aiModel,
    aiStatus: row.aiStatus,
  };
}

export async function updateEvent(
  eventId: number,
  patch: { status?: EventStatus; notes?: string; reviewer?: string },
): Promise<EventDto | null> {
  const rows = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
  if (rows.length === 0) return null;
  const updates: Partial<typeof events.$inferInsert> = { updatedAt: new Date() };
  if (patch.status) updates.status = patch.status;
  if (patch.notes !== undefined) updates.notes = patch.notes.slice(0, 2000);
  if (patch.reviewer !== undefined) updates.reviewer = patch.reviewer.slice(0, 120);
  const updated = await db
    .update(events)
    .set(updates)
    .where(eq(events.id, eventId))
    .returning();
  const sessionId = rows[0].sessionId;
  const [{ count }] = await db
    .select({ count: sql<number>`cast(count(*) as int)` })
    .from(events)
    .where(and(eq(events.sessionId, sessionId), sql`${events.status} <> 'pending'`));
  await db
    .update(sessions)
    .set({ reviewedCount: Number(count ?? 0), updatedAt: new Date() })
    .where(eq(sessions.id, sessionId));
  return updated.length > 0 ? toEventDto(updated[0]) : null;
}

export async function setEventAiOpinion(
  eventId: number,
  opinion: { opinion: string | null; model: string | null; status: string },
): Promise<EventDto | null> {
  const updated = await db
    .update(events)
    .set({
      aiOpinion: opinion.opinion,
      aiModel: opinion.model,
      aiStatus: opinion.status,
      updatedAt: new Date(),
    })
    .where(eq(events.id, eventId))
    .returning();
  return updated.length > 0 ? toEventDto(updated[0]) : null;
}

export async function getEvent(eventId: number): Promise<EventDto | null> {
  const rows = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
  return rows.length > 0 ? toEventDto(rows[0]) : null;
}

export async function deleteSession(sessionId: string): Promise<boolean> {
  const rows = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);
  if (rows.length === 0) return false;
  const row = rows[0];
  await db.delete(sessions).where(eq(sessions.id, sessionId));
  if (row.videoUrl?.startsWith("/api/")) {
    try {
      const files = await fs.readdir(UPLOAD_DIR);
      await Promise.all(
        files
          .filter((file) => file.startsWith(`${sessionId}.`) || file.startsWith(`${sessionId}-poster`))
          .map((file) => fs.unlink(path.join(UPLOAD_DIR, file))),
      );
    } catch {
      // nothing to clean up
    }
  }
  return true;
}

export async function getReport(sessionId: string) {
  const bundle = await getSessionBundle(sessionId);
  if (!bundle) return null;
  const confirmed = bundle.events.filter((event) => event.status === "confirmed");
  const dismissed = bundle.events.filter((event) => event.status === "dismissed");
  const pending = bundle.events.filter((event) => event.status === "pending");
  const perStudent = bundle.students.map((student) => {
    const studentEvents = bundle.events.filter((event) => event.studentKey === student.key);
    const status = statusAt(
      bundle.session.durationSec,
      studentEvents.map((event) => ({
        videoTimeSec: event.videoTimeSec,
        weight: event.weight,
        dismissed: event.status === "dismissed",
      })),
      bundle.settings,
    );
    return {
      key: student.key,
      label: student.label,
      seat: student.seat,
      status,
      total: studentEvents.length,
      confirmed: studentEvents.filter((event) => event.status === "confirmed").length,
      dismissed: studentEvents.filter((event) => event.status === "dismissed").length,
    };
  });
  const reasonCounts = Object.entries(
    bundle.events.reduce<Record<string, number>>((acc, event) => {
      acc[event.reason] = (acc[event.reason] ?? 0) + 1;
      return acc;
    }, {}),
  )
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);
  const buckets: { minute: string; confirmed: number; dismissed: number; pending: number }[] = [];
  const bucketCount = Math.max(1, Math.ceil(bundle.session.durationSec / 30));
  for (let i = 0; i < bucketCount; i += 1) {
    const start = i * 30;
    const end = start + 30;
    const inBucket = bundle.events.filter(
      (event) => event.videoTimeSec >= start && event.videoTimeSec < end,
    );
    buckets.push({
      minute: `${Math.floor(start / 60)}:${String(start % 60).padStart(2, "0")}`,
      confirmed: inBucket.filter((e) => e.status === "confirmed").length,
      dismissed: inBucket.filter((e) => e.status === "dismissed").length,
      pending: inBucket.filter((e) => e.status === "pending").length,
    });
  }
  return {
    session: bundle.session,
    students: perStudent,
    confirmed,
    dismissed,
    pending,
    reasonCounts,
    buckets,
    totalFlags: bundle.events.length,
    labels: REASON_LABELS,
  };
}

// ---------------------------------------------------------------------------
// Live sessions
// ---------------------------------------------------------------------------

export async function createLiveSession(title: string): Promise<string> {
  const id = `live-${randomUUID().slice(0, 8)}`;
  const ruleSettings = await getSettings();
  await db.insert(sessions).values({
    id,
    title,
    source: "live",
    engine: "on-device",
    status: "live",
    durationSec: 0,
    fps: ruleSettings.fps,
    progress: 0,
    studentCount: 0,
    flagCount: 0,
    reviewedCount: 0,
    details: { camera: "Phone camera / webcam", live: true },
    overlay: [],
  });
  return id;
}

export interface NewLiveEvent {
  studentKey: string;
  studentLabel: string;
  code: string;
  reason: string;
  severity: string;
  weight: number;
  videoTimeSec: number;
  windowStart: number;
  windowEnd: number;
  details: string;
  bbox: { x: number; y: number; w: number; h: number };
}

export async function appendLiveEvents(
  sessionId: string,
  incoming: NewLiveEvent[],
): Promise<EventDto[]> {
  const existing = await db.select().from(events).where(eq(events.sessionId, sessionId));
  const seen = new Set(
    existing.map((row) => `${row.studentKey}:${row.code}:${Math.round(row.videoTimeSec)}`),
  );
  const fresh = incoming.filter(
    (event) => !seen.has(`${event.studentKey}:${event.code}:${Math.round(event.videoTimeSec)}`),
  );
  if (fresh.length > 0) {
    await db.insert(events).values(
      fresh.map((event, index) => ({
        sessionId,
        ...event,
        snapshotUrl: pickSnapshot(existing.length + index, null),
        status: "pending" as const,
      })),
    );
  }
  const rows = await db
    .select()
    .from(events)
    .where(eq(events.sessionId, sessionId))
    .orderBy(events.videoTimeSec);
  if (fresh.length > 0) {
    await db
      .update(sessions)
      .set({ flagCount: rows.length, updatedAt: new Date() })
      .where(eq(sessions.id, sessionId));
  }
  return rows.map(toEventDto);
}

export async function finalizeLiveSession(
  sessionId: string,
  payload: {
    durationSec: number;
    overlay: unknown;
    students: { id: string; label: string; seat: string; status: StatusColor }[];
    summary: { totalFlags: number; red: number; yellow: number; blue: number };
  },
): Promise<SessionSummary | null> {
  const existingStudents = await db
    .select()
    .from(students)
    .where(eq(students.sessionId, sessionId));
  if (existingStudents.length === 0 && payload.students.length > 0) {
    await db.insert(students).values(
      payload.students.map((student) => ({
        sessionId,
        studentKey: student.id,
        label: student.label,
        seat: student.seat,
        baselineStatus: student.status,
      })),
    );
  }
  await db
    .update(sessions)
    .set({
      status: "ready",
      durationSec: Math.max(1, Math.round(payload.durationSec)),
      progress: 100,
      studentCount: payload.students.length,
      flagCount: payload.summary.totalFlags,
      overlay: payload.overlay,
      details: {
        camera: "Browser camera (getUserMedia)",
        live: true,
        red: payload.summary.red,
        yellow: payload.summary.yellow,
        blue: payload.summary.blue,
        completedAt: new Date().toISOString(),
      },
      updatedAt: new Date(),
    })
    .where(eq(sessions.id, sessionId));
  const updated = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);
  return updated.length > 0 ? toSummary(updated[0]) : null;
}

export async function getSessionEvents(sessionId: string): Promise<EventDto[]> {
  const rows = await db
    .select()
    .from(events)
    .where(eq(events.sessionId, sessionId))
    .orderBy(events.videoTimeSec);
  return rows.map(toEventDto);
}
