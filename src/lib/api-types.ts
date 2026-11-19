import type { EventStatus, ReasonCode, RuleSettings, SourceType, StatusColor } from "@/lib/config";

export interface SessionSummaryDto {
  id: string;
  title: string;
  source: SourceType;
  engine: string;
  status: string;
  durationSec: number;
  fps: number;
  progress: number;
  studentCount: number;
  flagCount: number;
  reviewedCount: number;
  redCount: number;
  yellowCount: number;
  createdAt: string;
  posterUrl: string | null;
}

export interface BBoxDto {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EventDto {
  id: number;
  studentKey: string;
  studentLabel: string;
  code: ReasonCode | string;
  reason: string;
  severity: string;
  weight: number;
  videoTimeSec: number;
  windowStart: number;
  windowEnd: number;
  details: string;
  bbox: BBoxDto;
  snapshotUrl: string | null;
  status: EventStatus;
  notes: string;
  reviewer: string;
  aiOpinion: string | null;
  aiModel: string | null;
  aiStatus: string;
}

export interface StudentDto {
  key: string;
  label: string;
  seat: string;
  baselineStatus: StatusColor;
}

export interface OverlayBoxDto {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  status: StatusColor;
  reason?: string;
}

export interface OverlayFrameDto {
  t: number;
  boxes: OverlayBoxDto[];
}

export interface SessionBundleDto {
  session: SessionSummaryDto;
  students: StudentDto[];
  events: EventDto[];
  settings: RuleSettings;
  overlay: OverlayFrameDto[];
  details: Record<string, unknown>;
  videoUrl: string | null;
  sourceUrl: string | null;
}

export interface ReportStudentRow {
  key: string;
  label: string;
  seat: string;
  status: StatusColor;
  total: number;
  confirmed: number;
  dismissed: number;
}

export interface ReportDto {
  session: SessionSummaryDto;
  students: ReportStudentRow[];
  confirmed: EventDto[];
  dismissed: EventDto[];
  pending: EventDto[];
  reasonCounts: { reason: string; count: number }[];
  buckets: { minute: string; confirmed: number; dismissed: number; pending: number }[];
  totalFlags: number;
}
