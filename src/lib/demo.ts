/**
 * Deterministic exam-hall scenario generator.
 *
 * The demo session is NOT hand-written JSON: it is produced by feeding a
 * scripted but physical observation stream (head yaw/pitch, phone association,
 * seat occupancy, proximity) through the same RuleEngine that processes live
 * camera frames. That guarantees the demo and the engine can never drift apart.
 */
import { DEFAULT_SETTINGS, type RuleSettings, type StatusColor } from "./config";
import {
  RuleEngine,
  scoreAt,
  statusAt,
  type BBox,
  type FrameObservation,
  type RuleFlag,
  type StudentObservation,
} from "./rules";

export interface DemoStudent {
  id: string;
  label: string;
  seat: string;
  bbox: BBox;
  status: StatusColor;
}

export interface DemoEvent {
  studentId: string;
  studentLabel: string;
  code: RuleFlag["code"];
  reason: string;
  severity: RuleFlag["severity"];
  weight: number;
  videoTimeSec: number;
  windowStart: number;
  windowEnd: number;
  bbox: BBox;
  details: string;
}

export interface OverlayBox {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  status: StatusColor;
  reason?: string;
}

export interface OverlayFrame {
  t: number;
  boxes: OverlayBox[];
}

export interface ScenarioResult {
  durationSec: number;
  fps: number;
  students: DemoStudent[];
  events: DemoEvent[];
  overlay: OverlayFrame[];
  summary: {
    totalFlags: number;
    red: number;
    yellow: number;
    blue: number;
  };
}

interface Window {
  start: number;
  end: number;
}

interface Behavior {
  id: string;
  seat: string;
  base: BBox;
  headTurns: (Window & { yaw: number })[];
  phone: Window[];
  standing: Window[];
  downAt: number[];
  proximity: (Window & { other: string; move: number })[];
}

const SEATS = [
  "A1", "A2", "A3", "A4", "A5", "A6",
  "B1", "B2", "B3", "B4", "B5", "B6",
  "C1", "C2", "C3", "C4", "C5", "C6",
  "D1", "D2", "D3", "D4", "D5", "D6",
  "E1", "E2", "E3", "E4", "E5", "E6",
];

function gridBase(index: number): BBox {
  const col = index % 6;
  const row = Math.floor(index / 6);
  return {
    x: 0.03 + col * 0.157,
    y: 0.14 + row * 0.165,
    w: 0.120,
    h: 0.135,
  };
}

function makeBehaviors(count: number): Behavior[] {
  const behaviors: Behavior[] = [];
  for (let i = 0; i < count; i += 1) {
    behaviors.push({
      id: `S${i + 1}`,
      seat: SEATS[i % SEATS.length],
      base: gridBase(i),
      headTurns: [],
      phone: [],
      standing: [],
      downAt: [],
      proximity: [],
    });
  }
  return behaviors;
}

/**
 * The demo story (150 s). Thirty candidates in a 6x5 exam hall layout.
 * Realistic distribution: majority normal, specific candidates with observable flags.
 */
function demoBehaviors(): Behavior[] {
  const b = makeBehaviors(30);
  const s2 = b[1];
  const s3 = b[2];
  const s5 = b[4];
  const s7 = b[6];
  const s8 = b[7];
  const s11 = b[10];
  const s14 = b[13];
  const s18 = b[17];

  s2.headTurns.push({ start: 18.2, end: 22.4, yaw: -57 });
  s2.phone.push({ start: 62.0, end: 65.4 });
  s2.downAt.push(100.5, 103.4, 106.2);

  s3.downAt.push(50.4, 52.9, 55.3);

  s5.proximity.push({ start: 41.0, end: 44.2, other: "S6", move: 0.5 });
  s5.standing.push({ start: 88.0, end: 95.5 });

  s7.downAt.push(108.5, 111.2, 113.8);

  s8.phone.push({ start: 33.2, end: 36.6 });
  s8.downAt.push(68.0, 70.6, 73.2);
  s8.headTurns.push({ start: 118.0, end: 122.2, yaw: 62 });

  if (s11) {
    s11.headTurns.push({ start: 25.0, end: 29.5, yaw: 55 });
    s11.downAt.push(75.0, 77.5, 80.0);
  }

  if (s14) {
    s14.standing.push({ start: 55.0, end: 62.0 });
  }

  if (s18) {
    s18.phone.push({ start: 82.0, end: 86.5 });
  }

  // Students 21–30 (new E-row and extra D-row seats)
  const s21 = b[20]; if (s21) s21.headTurns.push({ start: 30.0, end: 34.5, yaw: -60 });
  const s22 = b[21]; if (s22) s22.downAt.push(45.0, 47.5, 50.0);
  const s25 = b[24]; if (s25) s25.phone.push({ start: 95.0, end: 99.0 });
  const s27 = b[26]; if (s27) s27.standing.push({ start: 70.0, end: 76.5 });
  const s29 = b[28]; if (s29) s29.headTurns.push({ start: 115.0, end: 120.0, yaw: 58 });

  return b;
}

function compactBehaviors(duration: number): Behavior[] {
  const b = makeBehaviors(30);
  const d = Math.max(12, duration);
  const at = (fraction: number) => Math.round(Math.min(d - 1.2, Math.max(0.8, d * fraction)) * 10) / 10;
  // S2 — sustained head turn + phone + repeated down (RED)
  b[1].headTurns.push({ start: at(0.12), end: at(0.12) + 4.2, yaw: -55 });
  b[1].phone.push({ start: at(0.46), end: at(0.46) + 3.4 });
  b[1].downAt.push(at(0.62), at(0.62) + 2.0, at(0.62) + 4.0);
  // S4 — close contact + out of seat (RED)
  b[3].proximity.push({ start: at(0.2), end: at(0.2) + 3.2, other: "S5", move: 0.5 });
  b[3].standing.push({ start: at(0.8), end: Math.min(d - 0.6, at(0.8) + 4.2) });
  // S5 — repeated looking down (YELLOW)
  b[4].downAt.push(at(0.34), at(0.34) + 2.2, at(0.34) + 4.4);
  // S10 — head turn (YELLOW)
  if (b[9]) b[9].headTurns.push({ start: at(0.25), end: at(0.25) + 3.8, yaw: 52 });
  // S14 — phone detected (RED)
  if (b[13]) b[13].phone.push({ start: at(0.55), end: at(0.55) + 4.0 });
  // S18 — looking down (YELLOW)
  if (b[17]) b[17].downAt.push(at(0.7), at(0.7) + 2.0, at(0.7) + 4.0);
  // S21 — head turn (YELLOW)
  if (b[20]) b[20].headTurns.push({ start: at(0.15), end: at(0.15) + 3.5, yaw: -58 });
  // S25 — phone detected (RED)
  if (b[24]) b[24].phone.push({ start: at(0.60), end: at(0.60) + 3.8 });
  // S27 — out of seat (RED)
  if (b[26]) b[26].standing.push({ start: at(0.75), end: Math.min(d - 0.6, at(0.75) + 4.0) });

  return b;
}

function jitter(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function buildObservations(
  behaviors: Behavior[],
  durationSec: number,
  fps: number,
): FrameObservation[] {
  const frames: FrameObservation[] = [];
  const step = 1 / fps;
  const total = Math.floor(durationSec * fps);
  for (let f = 0; f <= total; f += 1) {
    const t = Math.round(f * step * 100) / 100;
    const students: StudentObservation[] = behaviors.map((behavior, index) => {
      const turn = behavior.headTurns.find((w) => t >= w.start && t <= w.end);
      const phone = behavior.phone.find((w) => t >= w.start && t <= w.end);
      const stand = behavior.standing.find((w) => t >= w.start && t <= w.end);
      const proximity = behavior.proximity.find((w) => t >= w.start && t <= w.end);
      const downEpisode = behavior.downAt.find((at) => t >= at && t <= at + 1.7);

      const driftX = Math.sin(t * 0.6 + index * 1.7) * 0.0035;
      const driftY = Math.cos(t * 0.45 + index) * 0.0028;
      const standingPulse = stand ? Math.sin((t - stand.start) * 2.2) * 0.01 : 0;

      const baseYaw = Math.sin(t * 0.8 + index) * 6;
      const basePitch = Math.cos(t * 0.5 + index * 2) * 5;
      const headYaw = turn ? turn.yaw + Math.sin(t * 3) * 3 : baseYaw;
      const headPitch = downEpisode
        ? 41 + Math.sin(t * 4) * 4
        : proximity
          ? 24
          : basePitch;

      const move = proximity
        ? proximity.move *
          0.34 *
          Math.sin(Math.min(1, (t - proximity.start) / 1.2) * Math.PI * 0.5)
        : 0;
      const neighborIndex = proximity ? behaviors.findIndex((x) => x.id === proximity.other) : -1;
      const neighbor = neighborIndex >= 0 ? behaviors[neighborIndex] : null;

      const bbox: BBox = {
        x: behavior.base.x + driftX + move,
        y: behavior.base.y + driftY - (stand ? 0.055 : 0) + standingPulse,
        w: behavior.base.w + (phone ? 0.004 : 0),
        h: behavior.base.h + (stand ? 0.075 : 0),
      };

      const nearestDistance =
        proximity && neighbor
          ? Math.hypot(
              (neighbor.base.x + neighbor.base.w / 2) - (bbox.x + bbox.w / 2),
              (neighbor.base.y + neighbor.base.h / 2) - (bbox.y + bbox.h / 2),
            )
          : 0.5 + jitter(index + f) * 0.2;

      return {
        id: behavior.id,
        label: `Student ${index + 1}`,
        headYaw,
        headPitch,
        bbox,
        standing: Boolean(stand),
        outOfSeat: Boolean(stand),
        phoneVisible: Boolean(phone),
        nearestStudentId: proximity ? proximity.other : null,
        nearestDistance,
        confidence: 0.82 + jitter(index * 3 + f) * 0.15,
      };
    });
    frames.push({ t, students });
  }
  return frames;
}

export function buildScenario(options?: {
  durationSec?: number;
  fps?: number;
  settings?: Partial<RuleSettings>;
  compact?: boolean;
}): ScenarioResult {
  const durationSec = options?.durationSec ?? 150;
  const settings: RuleSettings = { ...DEFAULT_SETTINGS, ...(options?.settings ?? {}) };
  const fps = Math.min(10, Math.max(2, options?.fps ?? 5));
  const behaviors = options?.compact ? compactBehaviors(durationSec) : demoBehaviors();
  const frames = buildObservations(behaviors, durationSec, fps);
  const engine = new RuleEngine(settings);
  const flags: RuleFlag[] = [];
  for (const frame of frames) flags.push(...engine.process(frame));

  // De-duplicate flags fired in the same second for the same student/reason.
  const unique: RuleFlag[] = [];
  const seen = new Set<string>();
  for (const flag of flags) {
    const key = `${flag.studentId}:${flag.code}:${Math.round(flag.videoTimeSec)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(flag);
  }

  const students: DemoStudent[] = behaviors.map((behavior, index) => ({
    id: behavior.id,
    label: `Student ${index + 1}`,
    seat: behavior.seat,
    bbox: behavior.base,
    status: statusAt(
      durationSec,
      unique.filter((f) => f.studentId === behavior.id),
      settings,
    ),
  }));

  const overlay: OverlayFrame[] = [];
  for (let t = 0; t <= durationSec; t += 1) {
    const boxes: OverlayBox[] = behaviors.map((behavior, index) => {
      const studentFlags = unique.filter((f) => f.studentId === behavior.id);
      const status = statusAt(t, studentFlags, settings);
      const activeFlag = studentFlags
        .filter((f) => f.videoTimeSec <= t && t - f.videoTimeSec <= settings.statusWindowSec)
        .sort((a, b) => b.videoTimeSec - a.videoTimeSec)[0];
      const phoneActive = behavior.phone.some((w) => t >= w.start && t <= w.end);
      const standActive = behavior.standing.some((w) => t >= w.start && t <= w.end);
      const driftX = Math.sin(t * 0.6 + index * 1.7) * 0.0035;
      const driftY = Math.cos(t * 0.45 + index) * 0.0028;
      return {
        id: behavior.id,
        label: `Student ${index + 1}`,
        x: behavior.base.x + driftX,
        y: behavior.base.y + driftY - (standActive ? 0.04 : 0),
        w: behavior.base.w,
        h: behavior.base.h + (standActive ? 0.05 : 0),
        status,
        reason:
          status === "red" && activeFlag
            ? activeFlag.reason
            : status === "yellow" && activeFlag
              ? activeFlag.reason
              : phoneActive
                ? "Object association"
                : undefined,
      };
    });
    overlay.push({ t, boxes });
  }

  const finalStatuses = behaviors.map((behavior) =>
    statusAt(
      durationSec,
      unique.filter((f) => f.studentId === behavior.id),
      settings,
    ),
  );

  return {
    durationSec,
    fps,
    students,
    events: unique.map((flag) => ({
      studentId: flag.studentId,
      studentLabel: flag.studentLabel,
      code: flag.code,
      reason: flag.reason,
      severity: flag.severity,
      weight: flag.weight,
      videoTimeSec: flag.videoTimeSec,
      windowStart: flag.windowStart,
      windowEnd: flag.windowEnd,
      bbox: flag.bbox,
      details: flag.details,
    })),
    overlay,
    summary: {
      totalFlags: unique.length,
      red: finalStatuses.filter((status) => status === "red").length,
      yellow: finalStatuses.filter((status) => status === "yellow").length,
      blue: finalStatuses.filter((status) => status === "blue").length,
    },
  };
}

export function peakScoreByStudent(
  events: DemoEvent[],
  durationSec: number,
  settings: RuleSettings,
): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const event of events) {
    for (let t = Math.ceil(event.videoTimeSec); t <= durationSec; t += 1) {
      const value = scoreAt(
        t,
        events.filter((e) => e.studentId === event.studentId).map((e) => ({ videoTimeSec: e.videoTimeSec, weight: e.weight })),
        settings,
      );
      scores[event.studentId] = Math.max(scores[event.studentId] ?? 0, value);
    }
  }
  return scores;
}
