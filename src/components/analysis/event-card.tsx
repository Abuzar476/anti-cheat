"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  Check,
  ChevronDown,
  MessageSquarePlus,
  Sparkles,
  Timer,
  X,
} from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/toast";
import { Badge, Button, Micro, StatusPill, cn, formatTime } from "@/components/ui";
import type { RuleSettings } from "@/lib/config";
import type { EventDto, StudentDto } from "@/lib/api-types";
import { EvidenceSnapshot } from "./evidence-snapshot";

export function EventCard({
  event,
  students,
  settings,
  blurFaces,
  reviewer,
  onUpdated,
  onSeek,
  onFocusStudent,
}: {
  event: EventDto;
  students: StudentDto[];
  settings: RuleSettings;
  blurFaces: boolean;
  reviewer: string;
  onUpdated: (event: EventDto) => void;
  onSeek: (time: number) => void;
  onFocusStudent: (studentKey: string) => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<"confirm" | "dismiss" | "note" | "ai" | null>(null);
  const [showNotes, setShowNotes] = useState(event.notes.length > 0);
  const [notes, setNotes] = useState(event.notes);
  const [showDetails, setShowDetails] = useState(false);

  const seat = students.find((student) => student.key === event.studentKey)?.seat ?? "—";
  const statusTone =
    event.status === "confirmed" ? "emerald" : event.status === "dismissed" ? "neutral" : "amber";

  async function patch(payload: { status?: string; notes?: string }) {
    const response = await fetch(`/api/events/${event.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...payload, reviewer: reviewer || "Unsigned reviewer" }),
    });
    const data = (await response.json()) as { ok?: boolean; event?: EventDto; error?: string };
    if (!response.ok || !data.ok || !data.event) {
      throw new Error(data.error ?? "Could not save the review.");
    }
    onUpdated(data.event);
    return data.event;
  }

  async function decide(status: "confirmed" | "dismissed") {
    setBusy(status === "confirmed" ? "confirm" : "dismiss");
    try {
      await patch({ status, notes });
      toast({
        title: status === "confirmed" ? "Flag confirmed" : "Flag dismissed — false alarm",
        description:
          status === "confirmed"
            ? `${event.studentLabel} · ${event.reason} will appear in the reviewer report.`
            : `${event.studentLabel} · ${event.reason} removed from confirmed reporting.`,
        tone: status === "confirmed" ? "success" : "info",
      });
    } catch (error) {
      toast({
        title: "Review not saved",
        description: error instanceof Error ? error.message : "Unexpected error.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  async function saveNote() {
    setBusy("note");
    try {
      await patch({ notes });
      toast({ title: "Note saved", description: "The reviewer note is stored on this event.", tone: "success" });
      setShowNotes(false);
    } catch (error) {
      toast({
        title: "Note not saved",
        description: error instanceof Error ? error.message : "Unexpected error.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  async function requestSecondOpinion() {
    setBusy("ai");
    try {
      const response = await fetch(`/api/events/${event.id}/second-opinion`, { method: "POST" });
      const data = (await response.json()) as {
        opinion?: string | null;
        status?: string;
        message?: string;
        model?: string;
      };
      onUpdated({
        ...event,
        aiOpinion: data.opinion ?? event.aiOpinion,
        aiStatus: data.status ?? event.aiStatus,
        aiModel: data.model ?? event.aiModel,
      });
      toast({
        title: data.opinion ? "AI second opinion ready" : "AI second opinion unavailable",
        description:
          data.opinion ??
          data.message ??
          "No second opinion was generated. Human review is unaffected.",
        tone: data.opinion ? "success" : "info",
      });
    } catch (error) {
      toast({
        title: "AI second opinion failed",
        description: error instanceof Error ? error.message : "Unexpected error.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <motion.article
      layout
      className={cn(
        "panel-flat overflow-hidden",
        event.status === "confirmed" && "border-emerald-400/25",
        event.status === "dismissed" && "opacity-70",
      )}
    >
      <div className="flex flex-col gap-3 p-3 sm:flex-row">
        <div className="sm:w-40">
          <EvidenceSnapshot event={event} students={students} blurFaces={blurFaces} />
          <p className="mt-1 flex items-center justify-between font-mono text-[9px] text-slate-500">
            <span>snapshot · {seat}</span>
            <span>{new Date(event.videoTimeSec * 1000).toISOString().slice(11, 19)}</span>
          </p>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSeek(event.videoTimeSec)}
              className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-neutral-300 hover:bg-white/[0.08]"
            >
              <Timer className="h-2.5 w-2.5" /> {formatTime(event.videoTimeSec)}
            </button>
            <button
              type="button"
              onClick={() => onFocusStudent(event.studentKey)}
              className="text-[11px] font-semibold text-slate-100 hover:text-white"
            >
              {event.studentLabel}
            </button>
            <span className="text-[10px] text-slate-500">seat {seat}</span>
            <Badge tone={statusTone}>
              {event.status === "pending"
                ? "Flagged for review"
                : event.status === "confirmed"
                  ? "Confirmed by reviewer"
                  : "Dismissed — false alarm"}
            </Badge>
            <StatusPill status={event.severity === "major" ? "red" : "yellow"} label={event.severity} />
          </div>

          <p className="mt-1.5 text-[13px] font-medium text-slate-100">{event.reason}</p>
          <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-400">{event.details}</p>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={event.status === "confirmed" ? "success" : "secondary"}
              onClick={() => decide("confirmed")}
              loading={busy === "confirm"}
              disabled={event.status === "confirmed" || busy !== null}
            >
              <Check className="h-3 w-3" /> Confirm
            </Button>
            <Button
              size="sm"
              variant={event.status === "dismissed" ? "secondary" : "ghost"}
              onClick={() => decide("dismissed")}
              loading={busy === "dismiss"}
              disabled={event.status === "dismissed" || busy !== null}
              className="border border-white/10"
            >
              <X className="h-3 w-3" /> Dismiss
            </Button>
            <button
              type="button"
              onClick={() => setShowNotes((value) => !value)}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] text-slate-400 hover:text-white"
            >
              <MessageSquarePlus className="h-3 w-3" /> {notes ? "Edit note" : "Add note"}
            </button>
            <button
              type="button"
              onClick={() => setShowDetails((value) => !value)}
              className="ml-auto inline-flex items-center gap-1 text-[10px] text-slate-500 hover:text-slate-300"
            >
              evidence <ChevronDown className={cn("h-3 w-3 transition-transform", showDetails && "rotate-180")} />
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {showNotes ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden border-t border-white/8"
          >
            <div className="space-y-2 p-3">
              <Micro>Reviewer note</Micro>
              <textarea
                value={notes}
                onChange={(changeEvent) => setNotes(changeEvent.target.value)}
                rows={2}
                maxLength={600}
                placeholder="What did you observe when you checked this moment? e.g. reached for a pencil, asked for rough paper."
                className="input resize-none"
              />
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-slate-500">
                  {reviewer ? `Signed as ${reviewer}` : "Set a reviewer name in the header to sign notes."}
                </span>
                <Button size="sm" variant="secondary" onClick={saveNote} loading={busy === "note"}>
                  Save note
                </Button>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {showDetails ? (
        <div className="grid gap-2 border-t border-white/8 bg-black/20 p-3 sm:grid-cols-3">
          <div>
            <Micro>Rule</Micro>
            <p className="mt-1 font-mono text-[10px] text-slate-300">{event.code}</p>
          </div>
          <div>
            <Micro>Window</Micro>
            <p className="mt-1 font-mono text-[10px] text-slate-300">
              {formatTime(event.windowStart)} → {formatTime(event.windowEnd)} ({event.weight} pts)
            </p>
          </div>
          <div>
            <Micro>Bounding box</Micro>
            <p className="mt-1 font-mono text-[10px] text-slate-300">
              x{event.bbox.x?.toFixed(2)} y{event.bbox.y?.toFixed(2)} w{event.bbox.w?.toFixed(2)} h
              {event.bbox.h?.toFixed(2)}
            </p>
          </div>
        </div>
      ) : null}

      <div className="border-t border-violet-400/15 bg-violet-500/[0.05] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <BrainCircuit className="h-3.5 w-3.5 text-violet-300" />
            <span className="text-[11px] font-medium text-violet-100">AI second opinion</span>
            {event.aiStatus === "unavailable" ? <Badge tone="neutral">no API key</Badge> : null}
            {event.aiStatus === "error" ? <Badge tone="rose">unavailable</Badge> : null}
            {event.aiOpinion ? <Badge tone="violet">{event.aiModel ?? "Claude"}</Badge> : null}
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="text-[10px] text-violet-200 hover:bg-violet-500/15"
            onClick={requestSecondOpinion}
            loading={busy === "ai"}
            disabled={busy !== null}
          >
            <Sparkles className="h-3 w-3" />
            {event.aiOpinion ? "Refresh" : "Request neutral description"}
          </Button>
        </div>
        {event.aiOpinion ? (
          <p className="mt-2 whitespace-pre-line rounded-md border border-violet-400/15 bg-[#0a0d1a]/70 p-2.5 text-[11px] leading-relaxed text-slate-300">
            {event.aiOpinion}
          </p>
        ) : (
          <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
            Optional Claude vision description of the snapshot. Neutral wording only — it never
            decides and never recommends action.
          </p>
        )}
        <p className="mt-1.5 flex items-center gap-1 text-[9px] uppercase tracking-[0.1em] text-violet-300/70">
          <AlertTriangle className="h-2.5 w-2.5" /> AI assistance only. Final decision rests with the
          invigilator.
        </p>
      </div>

      {event.status !== "pending" ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-white/8 px-3 py-2 text-[10px] text-slate-500">
          <span>
            {event.status === "confirmed" ? "Confirmed" : "Dismissed"} by{" "}
            <span className="text-slate-300">{event.reviewer || "reviewer"}</span>
          </span>
          {event.notes ? <span className="italic text-slate-400">“{event.notes}”</span> : null}
          <button
            type="button"
            onClick={() => decide(event.status === "confirmed" ? "dismissed" : "confirmed")}
            className="ml-auto inline-flex items-center gap-1 text-neutral-400 hover:text-white"
          >
            Change decision <ArrowRight className="h-2.5 w-2.5" />
          </button>
        </div>
      ) : null}
    </motion.article>
  );
}
