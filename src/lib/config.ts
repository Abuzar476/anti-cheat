/**
 * Shared configuration for the ExamGuard AI analysis engine.
 *
 * Every threshold here is exposed in the Settings page and mirrored by the
 * Python CV service (`backend/app/config.py`) so behaviour stays consistent
 * whether frames are analysed by the browser-side engine or the CV worker.
 */

export type ReasonCode =
  | "head_toward_neighbor"
  | "repeated_looking_down"
  | "phone_visible"
  | "out_of_seat"
  | "possible_object_passing";

export type Severity = "minor" | "major";
export type StatusColor = "blue" | "yellow" | "red";
export type EventStatus = "pending" | "confirmed" | "dismissed";
export type SourceType = "demo" | "upload" | "live" | "rtsp";
export type SessionStatus = "queued" | "processing" | "ready" | "live" | "failed";

export interface RuleSettings {
  fps: number;
  headYawThreshold: number;
  headTurnMinDuration: number;
  lookingDownPitchThreshold: number;
  lookingDownRepeats: number;
  lookingDownWindowSec: number;
  phoneMinDuration: number;
  outOfSeatMinDuration: number;
  proximityDistanceRatio: number;
  proximityMinDuration: number;
  statusWindowSec: number;
  cooldownSec: number;
  redScoreThreshold: number;
  yellowScoreThreshold: number;
  severityWeights: Record<Severity, number>;
  blurFaces: boolean;
  saveOnlyFlaggedClips: boolean;
  enableAiSecondOpinion: boolean;
}

export const DEFAULT_SETTINGS: RuleSettings = {
  fps: 5,
  headYawThreshold: 40,
  headTurnMinDuration: 3,
  lookingDownPitchThreshold: 30,
  lookingDownRepeats: 3,
  lookingDownWindowSec: 120,
  phoneMinDuration: 2,
  outOfSeatMinDuration: 2,
  proximityDistanceRatio: 0.22,
  proximityMinDuration: 2,
  statusWindowSec: 120,
  cooldownSec: 60,
  redScoreThreshold: 3,
  yellowScoreThreshold: 1,
  severityWeights: { minor: 1, major: 3 },
  blurFaces: true,
  saveOnlyFlaggedClips: false,
  enableAiSecondOpinion: true,
};

export const REASON_LABELS: Record<ReasonCode, string> = {
  head_toward_neighbor: "Looking at neighbor's desk",
  repeated_looking_down: "Repeated looking down off-desk",
  phone_visible: "Phone visible",
  out_of_seat: "Out of seat",
  possible_object_passing: "Possible object passing",
};

export const REASON_DESCRIPTIONS: Record<ReasonCode, string> = {
  head_toward_neighbor:
    "Head yaw beyond the configured angle, sustained toward a neighbouring seat.",
  repeated_looking_down:
    "Head pitched down off the desk surface repeatedly inside the sliding window.",
  phone_visible:
    "A phone-class object was associated with this person longer than the threshold.",
  out_of_seat:
    "The bounding box left its seat region or the person stood up for longer than the threshold.",
  possible_object_passing:
    "Two people remained within close contact range for longer than the threshold.",
};

export const REASON_SEVERITY: Record<ReasonCode, Severity> = {
  head_toward_neighbor: "major",
  repeated_looking_down: "minor",
  phone_visible: "major",
  out_of_seat: "major",
  possible_object_passing: "major",
};

export const REASON_CODES = Object.keys(REASON_LABELS) as ReasonCode[];

export function mergeSettings(partial: unknown): RuleSettings {
  const candidate =
    partial && typeof partial === "object" ? (partial as Partial<RuleSettings>) : {};
  const merged: RuleSettings = {
    ...DEFAULT_SETTINGS,
    ...candidate,
    severityWeights: {
      ...DEFAULT_SETTINGS.severityWeights,
      ...(candidate.severityWeights ?? {}),
    },
  };
  for (const key of [
    "headYawThreshold",
    "headTurnMinDuration",
    "lookingDownPitchThreshold",
    "phoneMinDuration",
    "outOfSeatMinDuration",
    "proximityMinDuration",
    "statusWindowSec",
    "cooldownSec",
    "redScoreThreshold",
    "yellowScoreThreshold",
  ] as const) {
    const value = Number(merged[key]);
    merged[key] = Number.isFinite(value) ? value : DEFAULT_SETTINGS[key];
  }
  const fps = Number(merged.fps);
  merged.fps = Number.isFinite(fps) ? Math.min(30, Math.max(1, fps)) : DEFAULT_SETTINGS.fps;
  merged.lookingDownRepeats = Math.min(
    10,
    Math.max(1, Math.round(Number(merged.lookingDownRepeats) || 3)),
  );
  return merged;
}

export const STATUS_THEME: Record<
  StatusColor,
  { label: string; text: string; border: string; bg: string; dot: string; hex: string }
> = {
  blue: {
    label: "Normal",
    text: "text-emerald-400",
    border: "border-emerald-500/40",
    bg: "bg-emerald-500/[0.08]",
    dot: "bg-emerald-400",
    hex: "#22c55e",
  },
  yellow: {
    label: "Review",
    text: "text-amber-400",
    border: "border-amber-500/40",
    bg: "bg-amber-500/[0.1]",
    dot: "bg-amber-400",
    hex: "#eab308",
  },
  red: {
    label: "Flagged",
    text: "text-rose-400",
    border: "border-rose-500/40",
    bg: "bg-rose-500/[0.12]",
    dot: "bg-rose-400",
    hex: "#ef4444",
  },
};
