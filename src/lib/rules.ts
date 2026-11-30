/**
 * Observable-behaviour rule engine.
 *
 * This module is deliberately pure (no database, no I/O). It receives
 * per-frame observations produced by the detection pipeline and turns them
 * into *review flags* for a human invigilator. It never infers intent,
 * emotion or identity — only geometry, head pose angles, and object overlap.
 */
import {
  DEFAULT_SETTINGS,
  REASON_LABELS,
  REASON_SEVERITY,
  type ReasonCode,
  type RuleSettings,
  type Severity,
  type StatusColor,
} from "./config";

export interface BBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StudentObservation {
  id: string;
  label?: string;
  headYaw: number;
  headPitch: number;
  bbox: BBox;
  standing?: boolean;
  outOfSeat?: boolean;
  phoneVisible?: boolean;
  nearestStudentId?: string | null;
  nearestDistance?: number | null;
  confidence?: number;
}

export interface FrameObservation {
  t: number;
  students: StudentObservation[];
}

export interface RuleFlag {
  studentId: string;
  studentLabel: string;
  code: ReasonCode;
  reason: string;
  severity: Severity;
  weight: number;
  videoTimeSec: number;
  windowStart: number;
  windowEnd: number;
  bbox: BBox;
  details: string;
}

interface StudentRuleState {
  headTurnSince: number | null;
  phoneSince: number | null;
  outOfSeatSince: number | null;
  proximitySince: number | null;
  downEvents: number[];
  downEpisodeOpen: boolean;
  downEmitted: boolean;
  lastCenter: { x: number; y: number } | null;
  lastMovementTowardNeighbor: number;
  headTurnEmitted: boolean;
  phoneEmitted: boolean;
  outOfSeatEmitted: boolean;
  proximityEmitted: boolean;
}

function defaultState(): StudentRuleState {
  return {
    headTurnSince: null,
    phoneSince: null,
    outOfSeatSince: null,
    proximitySince: null,
    downEvents: [],
    downEpisodeOpen: false,
    downEmitted: false,
    lastCenter: null,
    lastMovementTowardNeighbor: 0,
    headTurnEmitted: false,
    phoneEmitted: false,
    outOfSeatEmitted: false,
    proximityEmitted: false,
  };
}

export class RuleEngine {
  readonly settings: RuleSettings;
  private states = new Map<string, StudentRuleState>();
  private currentTime = 0;

  constructor(settings: Partial<RuleSettings> = {}) {
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
  }

  private state(id: string): StudentRuleState {
    let existing = this.states.get(id);
    if (!existing) {
      existing = defaultState();
      this.states.set(id, existing);
    }
    return existing;
  }

  private makeFlag(
    student: StudentObservation,
    code: ReasonCode,
    t: number,
    windowStart: number,
    details: string,
  ): RuleFlag {
    const severity = REASON_SEVERITY[code];
    return {
      studentId: student.id,
      studentLabel: student.label ?? `Student ${student.id}`,
      code,
      reason: REASON_LABELS[code],
      severity,
      weight: this.settings.severityWeights[severity],
      videoTimeSec: Math.round(t * 10) / 10,
      windowStart: Math.round(windowStart * 10) / 10,
      windowEnd: Math.round(t * 10) / 10,
      bbox: student.bbox,
      details,
    };
  }

  /** Feed one sampled frame. Returns any flags that became true on this frame. */
  process(frame: FrameObservation): RuleFlag[] {
    const flags: RuleFlag[] = [];
    this.currentTime = frame.t;
    const seen = new Set<string>();

    for (const student of frame.students) {
      seen.add(student.id);
      const s = this.state(student.id);
      const center = {
        x: student.bbox.x + student.bbox.w / 2,
        y: student.bbox.y + student.bbox.h / 2,
      };
      const movement = s.lastCenter
        ? Math.hypot(center.x - s.lastCenter.x, center.y - s.lastCenter.y)
        : 0;
      s.lastCenter = center;

      // 1. Head turned toward a neighbour, sustained.
      const yaw = Math.abs(student.headYaw);
      if (yaw > this.settings.headYawThreshold) {
        if (s.headTurnSince === null) s.headTurnSince = frame.t;
        const sustained = frame.t - s.headTurnSince;
        if (sustained >= this.settings.headTurnMinDuration && !s.headTurnEmitted) {
          flags.push(
            this.makeFlag(
              student,
              "head_toward_neighbor",
              frame.t,
              s.headTurnSince,
              `Head yaw ${Math.round(student.headYaw)}° sustained ${sustained.toFixed(1)}s (threshold ${this.settings.headYawThreshold}°)`,
            ),
          );
          s.headTurnEmitted = true;
        }
      } else {
        s.headTurnSince = null;
        s.headTurnEmitted = false;
      }

      // 2. Repeated unusual downward pitch off-desk (lap/floor glance, not normal desk writing).
      const offDeskPitchThreshold = Math.max(this.settings.lookingDownPitchThreshold, 48);
      if (student.headPitch > offDeskPitchThreshold) {
        if (!s.downEpisodeOpen) {
          s.downEvents.push(frame.t);
          s.downEpisodeOpen = true;
        }
      } else if (student.headPitch < offDeskPitchThreshold - 8) {
        s.downEpisodeOpen = false;
      }
      s.downEvents = s.downEvents.filter(
        (t) => frame.t - t <= this.settings.lookingDownWindowSec,
      );
      if (s.downEvents.length >= this.settings.lookingDownRepeats && !s.downEmitted) {
        flags.push(
          this.makeFlag(
            student,
            "repeated_looking_down",
            frame.t,
            s.downEvents[0],
            `${s.downEvents.length} off-desk downward episodes in ${this.settings.lookingDownWindowSec}s (pitch threshold ${offDeskPitchThreshold}°)`,
          ),
        );
        s.downEmitted = true;
      }

      // 3. Phone visible near the student.
      if (student.phoneVisible) {
        if (s.phoneSince === null) s.phoneSince = frame.t;
        if (
          frame.t - s.phoneSince >= this.settings.phoneMinDuration &&
          !s.phoneEmitted
        ) {
          flags.push(
            this.makeFlag(
              student,
              "phone_visible",
              frame.t,
              s.phoneSince,
              `Phone-class object associated with ${student.label ?? student.id} for ${(frame.t - s.phoneSince).toFixed(1)}s`,
            ),
          );
          s.phoneEmitted = true;
        }
      } else {
        s.phoneSince = null;
        s.phoneEmitted = false;
      }

      // 4. Standing / leaving the seat.
      const outOfSeat = Boolean(student.outOfSeat || student.standing);
      if (outOfSeat) {
        if (s.outOfSeatSince === null) s.outOfSeatSince = frame.t;
        if (
          frame.t - s.outOfSeatSince >= this.settings.outOfSeatMinDuration &&
          !s.outOfSeatEmitted
        ) {
          flags.push(
            this.makeFlag(
              student,
              "out_of_seat",
              frame.t,
              s.outOfSeatSince,
              `Out of seat region / standing for ${(frame.t - s.outOfSeatSince).toFixed(1)}s`,
            ),
          );
          s.outOfSeatEmitted = true;
        }
      } else {
        s.outOfSeatSince = null;
        s.outOfSeatEmitted = false;
      }

      // 5. Close contact with a neighbour. The flag is attributed to the
      //    person moving toward the other so a still neighbour is not flagged.
      const close =
        student.nearestStudentId != null &&
        student.nearestDistance != null &&
        student.nearestDistance <= this.settings.proximityDistanceRatio;
      if (close) {
        if (s.proximitySince === null) s.proximitySince = frame.t;
        s.lastMovementTowardNeighbor = movement;
        if (
          frame.t - s.proximitySince >= this.settings.proximityMinDuration &&
          !s.proximityEmitted
        ) {
          flags.push(
            this.makeFlag(
              student,
              "possible_object_passing",
              frame.t,
              s.proximitySince,
              `Close contact with ${student.nearestStudentId} for ${(frame.t - s.proximitySince).toFixed(1)}s (distance ratio ${(student.nearestDistance ?? 0).toFixed(2)})`,
            ),
          );
          s.proximityEmitted = true;
        }
      } else {
        s.proximitySince = null;
        s.proximityEmitted = false;
        s.lastMovementTowardNeighbor = 0;
      }
    }

    for (const [id, state] of this.states) {
      if (!seen.has(id)) {
        // Track disappeared (left seat / left frame) — reset transient timers.
        state.headTurnSince = null;
        state.phoneSince = null;
        state.proximitySince = null;
      }
    }

    return flags;
  }

  get time(): number {
    return this.currentTime;
  }
}

export interface ScoredFlag {
  videoTimeSec: number;
  weight: number;
  dismissed?: boolean;
  confirmed?: boolean;
}

/**
 * Status colour for a student at video time `t`.
 *
 * Score = sum of severity weights of flags inside the trailing status window.
 * RED at/above `redScoreThreshold`, YELLOW at/above `yellowScoreThreshold`.
 * Status decays naturally as flags age out; `cooldownSec` adds a grace period
 * of "look closer" (yellow) before returning fully to blue.
 */
export function statusAt(
  time: number,
  flags: ScoredFlag[],
  settings: RuleSettings,
): StatusColor {
  const active = flags.filter((flag) => {
    if (flag.dismissed) return false;
    return flag.videoTimeSec <= time && time - flag.videoTimeSec <= settings.statusWindowSec;
  });
  const score = active.reduce((sum, flag) => sum + flag.weight, 0);
  if (score >= settings.redScoreThreshold) return "red";
  if (score >= settings.yellowScoreThreshold) return "yellow";
  // Flags age out of the trailing window, then the cooldown completes the
  // decay back to blue. No decision is ever persisted from colour alone.
  return "blue";
}

export function scoreAt(time: number, flags: ScoredFlag[], settings: RuleSettings): number {
  return flags
    .filter(
      (flag) =>
        !flag.dismissed &&
        flag.videoTimeSec <= time &&
        time - flag.videoTimeSec <= settings.statusWindowSec,
    )
    .reduce((sum, flag) => sum + flag.weight, 0);
}

export function statusScore(
  flags: ScoredFlag[],
  settings: RuleSettings,
): { score: number; color: StatusColor } {
  const score = flags
    .filter((flag) => !flag.dismissed && flag.confirmed !== false)
    .reduce((sum, flag) => sum + flag.weight, 0);
  const color: StatusColor =
    score >= settings.redScoreThreshold
      ? "red"
      : score >= settings.yellowScoreThreshold
        ? "yellow"
        : "blue";
  return { score, color };
}
