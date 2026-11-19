"use client";

import {
  ArrowLeft,
  BrainCircuit,
  ChevronRight,
  Download,
  Filter,
  Info,
  LayoutDashboard,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useToast } from "@/components/toast";
import {
  Badge,
  Button,
  EmptyState,
  Micro,
  Panel,
  StatusPill,
  cn,
  formatTime,
} from "@/components/ui";
import { REASON_CODES, REASON_LABELS, STATUS_THEME, type StatusColor } from "@/lib/config";
import { scoreAt, statusAt, type ScoredFlag } from "@/lib/rules";
import type { EventDto, SessionBundleDto } from "@/lib/api-types";
import { AnalysisTimeline } from "./timeline";
import { EventCard } from "./event-card";
import { SessionPlayer, type PlayerState } from "./session-player";

const STATUS_ORDER: Record<StatusColor, number> = { red: 0, yellow: 1, blue: 2 };

export function AnalysisView({
  bundle,
  aiConfigured,
}: {
  bundle: SessionBundleDto;
  aiConfigured: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [events, setEvents] = useState<EventDto[]>(bundle.events);
  const [player, setPlayer] = useState<PlayerState>({
    playhead: 0,
    playing: false,
    speed: 1,
    showOverlay: true,
    blurFaces: bundle.settings.blurFaces,
    view: bundle.videoUrl ? "video" : "schematic",
  });
  const [studentFilter, setStudentFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [reasonFilter, setReasonFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "confirmed" | "dismissed">("pending");
  const [reviewer, setReviewer] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const { session, settings, students } = bundle;

  useEffect(() => {
    const stored = window.localStorage.getItem("examguard.reviewer");
    if (stored) setReviewer(stored);
  }, []);

  useEffect(() => {
    if (reviewer) window.localStorage.setItem("examguard.reviewer", reviewer);
  }, [reviewer]);

  useEffect(() => {
    if (!player.playing) return;
    const interval = setInterval(() => {
      setPlayer((current) => {
        const next = current.playhead + 0.1 * current.speed;
        if (next >= session.durationSec) {
          return { ...current, playhead: session.durationSec, playing: false };
        }
        return { ...current, playhead: next };
      });
    }, 100);
    return () => clearInterval(interval);
  }, [player.playing, player.speed, session.durationSec]);

  const eventsByStudent = useMemo(() => {
    const map = new Map<string, EventDto[]>();
    for (const student of students) map.set(student.key, []);
    for (const event of events) {
      const list = map.get(event.studentKey) ?? [];
      list.push(event);
      map.set(event.studentKey, list);
    }
    return map;
  }, [events, students]);

  const scoredByStudent = useMemo(() => {
    const map = new Map<string, ScoredFlag[]>();
    for (const [key, list] of eventsByStudent) {
      map.set(
        key,
        list.map((event) => ({
          videoTimeSec: event.videoTimeSec,
          weight: event.weight,
          dismissed: event.status === "dismissed",
        })),
      );
    }
    return map;
  }, [eventsByStudent]);

  const studentStates = useMemo(() => {
    return students
      .map((student) => {
        const scored = scoredByStudent.get(student.key) ?? [];
        const status = statusAt(player.playhead, scored, settings);
        const score = scoreAt(player.playhead, scored, settings);
        const list = eventsByStudent.get(student.key) ?? [];
        const active = list.filter(
          (event) =>
            event.status !== "dismissed" &&
            event.videoTimeSec <= player.playhead &&
            player.playhead - event.videoTimeSec <= settings.statusWindowSec,
        );
        return {
          ...student,
          status,
          score,
          totalFlags: list.length,
          pending: list.filter((event) => event.status === "pending").length,
          activeReason: active.sort((a, b) => b.videoTimeSec - a.videoTimeSec)[0]?.reason,
        };
      })
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  }, [students, scoredByStudent, eventsByStudent, player.playhead, settings]);

  const overlayFrame = useMemo(() => {
    const frames = bundle.overlay;
    if (!frames || frames.length === 0) return null;
    const index = Math.min(frames.length - 1, Math.max(0, Math.floor(player.playhead)));
    return frames[index];
  }, [bundle.overlay, player.playhead]);

  const boxes = useMemo(() => {
    if (!overlayFrame) return [];
    return overlayFrame.boxes.map((box) => {
      const scored = scoredByStudent.get(box.id) ?? [];
      const status = statusAt(player.playhead, scored, settings);
      const active = (eventsByStudent.get(box.id) ?? [])
        .filter(
          (event) =>
            event.status !== "dismissed" &&
            event.videoTimeSec <= player.playhead &&
            player.playhead - event.videoTimeSec <= settings.statusWindowSec,
        )
        .sort((a, b) => b.videoTimeSec - a.videoTimeSec)[0];
      return {
        ...box,
        status,
        reason: status === "blue" ? undefined : active?.reason ?? box.reason,
      };
    });
  }, [overlayFrame, scoredByStudent, eventsByStudent, player.playhead, settings]);

  const filteredEvents = useMemo(() => {
    return events
      .filter((event) => {
        if (studentFilter !== "all" && event.studentKey !== studentFilter) return false;
        if (severityFilter !== "all" && event.severity !== severityFilter) return false;
        if (reasonFilter !== "all" && event.code !== reasonFilter) return false;
        if (statusFilter !== "all" && event.status !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => a.videoTimeSec - b.videoTimeSec);
  }, [events, studentFilter, severityFilter, reasonFilter, statusFilter]);

  const counts = useMemo(
    () => ({
      total: events.length,
      pending: events.filter((event) => event.status === "pending").length,
      confirmed: events.filter((event) => event.status === "confirmed").length,
      dismissed: events.filter((event) => event.status === "dismissed").length,
    }),
    [events],
  );

  const flaggedNow = boxes.filter((box) => box.status === "red").length;

  function statusForEvent(event: EventDto): StatusColor {
    const scored = scoredByStudent.get(event.studentKey) ?? [];
    return statusAt(event.videoTimeSec, scored, settings);
  }

  function handleUpdated(updated: EventDto) {
    setEvents((current) => current.map((event) => (event.id === updated.id ? updated : event)));
  }

  async function deleteSessionData() {
    setDeleting(true);
    try {
      const response = await fetch(`/api/sessions/${session.id}`, { method: "DELETE" });
      const payload = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !payload.ok) throw new Error(payload.error ?? "Delete failed.");
      toast({
        title: "Session data deleted",
        description: "Recording, snapshots and decisions were removed from this device.",
        tone: "success",
      });
      router.push("/dashboard");
    } catch (error) {
      toast({
        title: "Delete failed",
        description: error instanceof Error ? error.message : "Unexpected error.",
        tone: "error",
      });
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-[11px] text-neutral-400 hover:text-white transition"
          >
            <ArrowLeft className="h-3 w-3" /> Dashboard
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <h1 className="truncate text-xl font-semibold tracking-tight text-white sm:text-2xl">
              {session.title}
            </h1>
            <Badge tone={session.source === "demo" ? "violet" : "neutral"}>
              {session.source === "demo" ? "demo · precomputed" : session.source}
            </Badge>
            <Badge tone="neutral">{session.engine === "on-device" ? "on-device engine" : session.engine}</Badge>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
            <span>{formatTime(session.durationSec)} recording</span>
            <span>·</span>
            <span>{students.length} anonymous tracks</span>
            <span>·</span>
            <span>{session.fps} FPS sampled</span>
            <span>·</span>
            <span className="text-amber-300">{counts.pending} awaiting review</span>
            {aiConfigured ? (
              <span className="inline-flex items-center gap-1 text-violet-300">
                <BrainCircuit className="h-3 w-3" /> Claude second opinion available
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-slate-500">
                <BrainCircuit className="h-3 w-3" /> AI second opinion optional (no key)
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 rounded-lg border border-white/12 bg-black/25 px-2.5 py-1.5">
            <UserCheck className="h-3.5 w-3.5 text-neutral-400" />
            <span className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Reviewer</span>
            <input
              value={reviewer}
              onChange={(event) => setReviewer(event.target.value.slice(0, 60))}
              placeholder="Your name"
              aria-label="Reviewer name"
              className="w-28 bg-transparent text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none"
            />
          </label>
          <Link
            href={`/report/${session.id}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 text-xs font-medium text-neutral-200 hover:bg-white/[0.08] hover:text-white transition"
          >
            <Download className="h-3.5 w-3.5" /> Report
          </Link>
          <Button
            variant="ghost"
            size="sm"
            className="h-9 text-slate-400 hover:text-rose-300"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete data
          </Button>
        </div>
      </div>

      {confirmDelete ? (
        <div className="flex flex-col gap-2 rounded-xl border border-rose-400/25 bg-rose-500/[0.07] p-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[11px] leading-relaxed text-rose-100">
            Delete the recording, snapshots, AI opinions and all reviewer decisions for this
            session? This cannot be undone and nothing is sent anywhere else first.
          </p>
          <div className="flex shrink-0 gap-2">
            <Button variant="danger" size="sm" loading={deleting} onClick={deleteSessionData}>
              Delete session data
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">
          <SessionPlayer
            session={session}
            videoUrl={bundle.videoUrl}
            boxes={boxes}
            state={player}
            setState={(patch) => setPlayer((current) => ({ ...current, ...patch }))}
            onSeek={(time) =>
              setPlayer((current) => ({
                ...current,
                playhead: Math.min(session.durationSec, Math.max(0, time)),
              }))
            }
            flaggedNow={flaggedNow}
          />

          <AnalysisTimeline
            events={events}
            students={students}
            durationSec={session.durationSec}
            playhead={player.playhead}
            statusForEvent={statusForEvent}
            onSeek={(time) => setPlayer((current) => ({ ...current, playhead: time }))}
          />

          <Panel className="p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-300">
                <Filter className="h-3.5 w-3.5 text-neutral-400" /> Review queue
              </span>
              <div className="flex flex-wrap items-center gap-1 rounded-md border border-white/10 p-0.5">
                {(
                  [
                    ["pending", `To review (${counts.pending})`],
                    ["confirmed", `Confirmed (${counts.confirmed})`],
                    ["dismissed", `Dismissed (${counts.dismissed})`],
                    ["all", `All (${counts.total})`],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setStatusFilter(value)}
                    className={cn(
                      "rounded px-2 py-1.5 text-[10px] font-medium transition",
                      statusFilter === value
                        ? "bg-white/10 text-white font-medium"
                        : "text-neutral-500 hover:text-neutral-300",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
              <select
                aria-label="Filter by student"
                value={studentFilter}
                onChange={(event) => setStudentFilter(event.target.value)}
                className="input h-9 text-[11px]"
              >
                <option value="all">All students</option>
                {students.map((student) => (
                  <option key={student.key} value={student.key}>
                    {student.label} · seat {student.seat}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by severity"
                value={severityFilter}
                onChange={(event) => setSeverityFilter(event.target.value)}
                className="input h-9 text-[11px]"
              >
                <option value="all">All severities</option>
                <option value="major">Major (red weight)</option>
                <option value="minor">Minor (yellow weight)</option>
              </select>
              <select
                aria-label="Filter by reason"
                value={reasonFilter}
                onChange={(event) => setReasonFilter(event.target.value)}
                className="input h-9 text-[11px]"
              >
                <option value="all">All reasons</option>
                {REASON_CODES.map((code) => (
                  <option key={code} value={code}>
                    {REASON_LABELS[code]}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-3 space-y-2.5">
              {filteredEvents.length === 0 ? (
                <EmptyState
                  icon={<ShieldCheck className="h-5 w-5" />}
                  title="Nothing in this queue"
                  description="No events match the current filters. Switch to another status or clear the student, severity and reason filters."
                  className="border-white/10 py-8"
                />
              ) : (
                filteredEvents.map((event) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    students={students}
                    settings={settings}
                    blurFaces={player.blurFaces}
                    reviewer={reviewer}
                    onUpdated={handleUpdated}
                    onSeek={(time) => setPlayer((current) => ({ ...current, playhead: time }))}
                    onFocusStudent={(key) => setStudentFilter(key)}
                  />
                ))
              )}
            </div>
          </Panel>
        </div>

        <div className="space-y-3">
          <Panel className="p-3.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-300">
                <Users className="h-3.5 w-3.5 text-neutral-400" /> Students at {formatTime(player.playhead)}
              </span>
              <span className="font-mono text-[9px] text-neutral-500">{students.length} tracks</span>
            </div>
            <div className="mt-2.5 space-y-1.5">
              {studentStates.map((student) => {
                const theme = STATUS_THEME[student.status];
                return (
                  <button
                    key={student.key}
                    type="button"
                    onClick={() =>
                      setStudentFilter((current) => (current === student.key ? "all" : student.key))
                    }
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition",
                      studentFilter === student.key
                        ? "border-white/30 bg-white/[0.06]"
                        : "border-white/8 bg-white/[0.015] hover:border-white/15",
                    )}
                  >
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", theme.dot)} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] font-medium text-slate-100">
                          {student.label}
                        </span>
                        <span className="shrink-0 font-mono text-[9px] text-slate-500">
                          seat {student.seat}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-2">
                        <span className={cn("truncate text-[10px]", theme.text)}>
                          {student.status === "blue"
                            ? "No active flags"
                            : student.activeReason ?? theme.label}
                        </span>
                        <span className="shrink-0 font-mono text-[9px] text-slate-600">
                          {student.score}/{settings.redScoreThreshold} pts
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 rounded border border-white/10 px-1 font-mono text-[9px] text-slate-400">
                      {student.totalFlags}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-2.5 flex items-center gap-3 border-t border-white/8 pt-2.5 text-[9px] uppercase tracking-[0.1em] text-slate-500">
              <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-sky-400" /> normal</span>
              <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-amber-300" /> review</span>
              <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-rose-400" /> flagged</span>
            </div>
          </Panel>

          <Panel className="p-3.5">
            <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-300">
              <ChevronRight className="h-3.5 w-3.5 text-neutral-400" /> Event feed
            </p>
            <div className="mt-2 max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {events.length === 0 ? (
                <p className="py-6 text-center text-[11px] text-slate-500">
                  No flags were raised in this session.
                </p>
              ) : (
                [...events]
                  .sort((a, b) => b.videoTimeSec - a.videoTimeSec)
                  .map((event) => {
                    const status = statusForEvent(event);
                    const theme = STATUS_THEME[status];
                    return (
                      <button
                        key={`feed-${event.id}`}
                        type="button"
                        onClick={() =>
                          setPlayer((current) => ({ ...current, playhead: event.videoTimeSec }))
                        }
                        className="flex w-full items-center gap-2 rounded-md border border-white/8 bg-white/[0.02] px-2 py-1.5 text-left hover:border-white/25 transition"
                      >
                        <span className="font-mono text-[9px] text-slate-500">
                          {formatTime(event.videoTimeSec)}
                        </span>
                        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", theme.dot)} />
                        <span className="min-w-0 flex-1 truncate text-[10px] text-slate-300">
                          {event.studentLabel} · {event.reason}
                        </span>
                        <span
                          className={cn(
                            "shrink-0 text-[8px] uppercase tracking-wider",
                            event.status === "confirmed"
                              ? "text-emerald-400"
                              : event.status === "dismissed"
                                ? "text-slate-600"
                                : "text-amber-300",
                          )}
                        >
                          {event.status === "pending" ? "open" : event.status.slice(0, 4)}
                        </span>
                      </button>
                    );
                  })
              )}
            </div>
          </Panel>

          <Panel className="p-3.5">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400/80" />
              <p className="text-[10px] leading-relaxed text-slate-500">
                Box colours are computed from the trailing {settings.statusWindowSec}s window:
                yellow ≥ {settings.yellowScoreThreshold} pt, red ≥ {settings.redScoreThreshold} pts.
                Dismissing a flag immediately removes its weight from the candidate&apos;s colour.
                Flags are <span className="text-slate-300">never</span> proof of misconduct.
              </p>
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              <StatusPill status="yellow" label="review" />
              <StatusPill status="red" label="flagged" />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Link
                href={`/report/${session.id}`}
                className="inline-flex items-center gap-1 rounded-md border border-white/12 px-2 py-1.5 text-[10px] text-neutral-300 hover:border-white/30 hover:text-white transition"
              >
                <Download className="h-3 w-3" /> Confirmed report
              </Link>
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1 rounded-md border border-white/12 px-2 py-1.5 text-[10px] text-neutral-300 hover:border-white/30 hover:text-white transition"
              >
                <LayoutDashboard className="h-3 w-3" /> Sessions
              </Link>
              <Link
                href="/limitations"
                className="inline-flex items-center gap-1 rounded-md border border-white/12 px-2 py-1.5 text-[10px] text-neutral-300 hover:border-white/30 hover:text-white transition"
              >
                <ShieldAlert className="h-3 w-3" /> Limitations
              </Link>
            </div>
          </Panel>

          <div className="rounded-xl border border-white/8 bg-white/[0.015] p-3">
            <Micro>Powering the demo</Micro>
            <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
              Every flag here was produced by the same rule engine the live console uses. Drop a
              real recording at <span className="font-mono text-slate-400">backend/samples/demo_exam.mp4</span>{" "}
              and run the Python pipeline to replace the pre-computed session with YOLO + MediaPipe
              detections.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
