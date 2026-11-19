"use client";

import { useRef, useState } from "react";
import { AlertTriangle, Flag } from "lucide-react";
import { STATUS_THEME, type RuleSettings, type StatusColor } from "@/lib/config";
import { cn, formatTime } from "@/components/ui";
import type { EventDto, StudentDto } from "@/lib/api-types";

const MARKER_TONE: Record<StatusColor, string> = {
  blue: "bg-neutral-300 border-white",
  yellow: "bg-amber-400 border-amber-200",
  red: "bg-rose-500 border-rose-200",
};

export function AnalysisTimeline({
  events,
  students,
  durationSec,
  playhead,
  statusForEvent,
  onSeek,
}: {
  events: EventDto[];
  students: StudentDto[];
  durationSec: number;
  playhead: number;
  statusForEvent: (event: EventDto) => StatusColor;
  onSeek: (time: number) => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ event: EventDto; x: number } | null>(null);

  const ticks = Array.from({ length: Math.floor(durationSec / 30) + 1 }, (_, index) => index * 30);
  const progress = durationSec > 0 ? Math.min(100, (playhead / durationSec) * 100) : 0;

  function seekFromClientX(clientX: number) {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onSeek(ratio * durationSec);
  }

  return (
    <div className="panel p-3.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Flag className="h-3.5 w-3.5 text-neutral-400" />
          <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-300">
            Review timeline
          </span>
          <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[9px] text-slate-400">
            {events.length} markers
          </span>
        </div>
        <div className="flex items-center gap-3 text-[9px] uppercase tracking-[0.1em] text-slate-500">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-rose-500" /> flagged
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-amber-300" /> review
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-slate-500" /> reviewed
          </span>
        </div>
      </div>

      <div
        ref={barRef}
        role="slider"
        aria-label="Video timeline"
        aria-valuemin={0}
        aria-valuemax={Math.round(durationSec)}
        aria-valuenow={Math.round(playhead)}
        tabIndex={0}
        onClick={(event) => seekFromClientX(event.clientX)}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") onSeek(Math.min(durationSec, playhead + 5));
          if (event.key === "ArrowLeft") onSeek(Math.max(0, playhead - 5));
        }}
        className="relative h-16 cursor-crosshair select-none overflow-visible rounded-lg border border-white/10 bg-[#060b13]"
      >
        <div className="pointer-events-none absolute inset-0 flex items-center justify-between px-2">
          {ticks.map((tick) => (
            <span key={tick} className="font-mono text-[8px] text-slate-600">
              {formatTime(tick)}
            </span>
          ))}
        </div>

        <div
          className="pointer-events-none absolute inset-y-0 left-0 rounded-l-lg bg-white/[0.04]"
          style={{ width: `${progress}%` }}
        />

        <div className="pointer-events-none absolute inset-x-0 top-7 h-px bg-white/10" />

        {events.map((event) => {
          const status = statusForEvent(event);
          const reviewed = event.status !== "pending";
          const left = Math.min(99.4, Math.max(0, (event.videoTimeSec / Math.max(1, durationSec)) * 100));
          return (
            <button
              key={event.id}
              type="button"
              onClick={(clickEvent) => {
                clickEvent.stopPropagation();
                onSeek(event.videoTimeSec);
              }}
              onMouseEnter={(mouseEvent) => {
                const rect = barRef.current?.getBoundingClientRect();
                const x = rect ? mouseEvent.clientX - rect.left : 0;
                setHover({ event, x });
              }}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover({ event, x: (left / 100) * (barRef.current?.clientWidth ?? 0) })}
              onBlur={() => setHover(null)}
              aria-label={`${event.reason} at ${formatTime(event.videoTimeSec)} for ${event.studentLabel}`}
              className={cn(
                "absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-[3px] border transition-transform hover:z-20 hover:scale-125",
                reviewed
                  ? "border-slate-500 bg-slate-600/80 opacity-70"
                  : MARKER_TONE[status],
              )}
              style={{ left: `${left}%` }}
            />
          );
        })}

        <div
          className="pointer-events-none absolute inset-y-0 z-10 w-[1.5px] bg-white"
          style={{ left: `${progress}%` }}
        >
          <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full border border-neutral-900 bg-white" />
          <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 rounded border border-white/20 bg-neutral-900 px-1.5 py-0.5 font-mono text-[9px] font-medium text-neutral-200">
            {formatTime(playhead)}
          </span>
        </div>

        {hover ? (
          <div
            className="pointer-events-none absolute bottom-[calc(100%+8px)] z-30 w-56 -translate-x-1/2 rounded-lg border border-white/15 bg-[#0a1220] p-2.5 shadow-2xl"
            style={{
              left: Math.min(
                Math.max(hover.x, 110),
                Math.max(110, (barRef.current?.clientWidth ?? 220) - 110),
              ),
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] text-neutral-300">
                {formatTime(hover.event.videoTimeSec)}
              </span>
              <span className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-slate-400">
                {hover.event.status === "pending" ? (
                  <AlertTriangle className="h-2.5 w-2.5 text-amber-300" />
                ) : null}
                {hover.event.status}
              </span>
            </div>
            <p className="mt-1 text-[11px] font-semibold text-slate-100">
              {hover.event.studentLabel} · {students.find((s) => s.key === hover.event.studentKey)?.seat ?? "—"}
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-300">{hover.event.reason}</p>
            <p className="mt-1.5 text-[9px] uppercase tracking-[0.1em] text-slate-500">
              Click to jump to this moment
            </p>
          </div>
        ) : null}
      </div>

      <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
        <span>Click the bar or a marker to seek</span>
        <span className="font-mono">
          {formatTime(playhead)} / {formatTime(durationSec)}
        </span>
      </div>
    </div>
  );
}

export function markerColor(
  status: StatusColor,
  reviewed: boolean,
): { hex: string; className: string } {
  if (reviewed) return { hex: "#64748b", className: "bg-slate-500" };
  return { hex: STATUS_THEME[status].hex, className: MARKER_TONE[status] };
}

export function useTimelineSettings(settings: RuleSettings) {
  return settings;
}
