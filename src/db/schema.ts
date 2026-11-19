import {
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import type { RuleSettings } from "@/lib/config";

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  source: text("source").notNull(),
  engine: text("engine").notNull().default("simulated"),
  status: text("status").notNull().default("ready"),
  durationSec: doublePrecision("duration_sec").notNull().default(0),
  fps: integer("fps").notNull().default(5),
  progress: integer("progress").notNull().default(0),
  studentCount: integer("student_count").notNull().default(0),
  flagCount: integer("flag_count").notNull().default(0),
  reviewedCount: integer("reviewed_count").notNull().default(0),
  videoUrl: text("video_url"),
  posterUrl: text("poster_url"),
  sourceUrl: text("source_url"),
  details: jsonb("details").notNull().default({}),
  overlay: jsonb("overlay").notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const students = pgTable("students", {
  id: serial("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.id, { onDelete: "cascade" }),
  studentKey: text("student_key").notNull(),
  label: text("label").notNull(),
  seat: text("seat").notNull().default("—"),
  baselineStatus: text("baseline_status").notNull().default("blue"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const events = pgTable("events", {
  id: serial("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.id, { onDelete: "cascade" }),
  studentKey: text("student_key").notNull(),
  studentLabel: text("student_label").notNull(),
  code: text("code").notNull(),
  reason: text("reason").notNull(),
  severity: text("severity").notNull(),
  weight: doublePrecision("weight").notNull().default(1),
  videoTimeSec: doublePrecision("video_time_sec").notNull(),
  windowStart: doublePrecision("window_start").notNull().default(0),
  windowEnd: doublePrecision("window_end").notNull().default(0),
  details: text("details").notNull().default(""),
  bbox: jsonb("bbox").notNull().default({}),
  snapshotUrl: text("snapshot_url"),
  status: text("status").notNull().default("pending"),
  notes: text("notes").notNull().default(""),
  reviewer: text("reviewer").notNull().default(""),
  aiOpinion: text("ai_opinion"),
  aiModel: text("ai_model"),
  aiStatus: text("ai_status").notNull().default("idle"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const settings = pgTable("settings", {
  id: text("id").primaryKey().default("default"),
  config: jsonb("config").notNull().$type<RuleSettings>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type SessionRow = typeof sessions.$inferSelect;
export type StudentRow = typeof students.$inferSelect;
export type EventRow = typeof events.$inferSelect;
export type SettingsRow = typeof settings.$inferSelect;
