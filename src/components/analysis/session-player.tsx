"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Eye,
  EyeOff,
  Grid2X2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Video,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { STATUS_THEME, type StatusColor } from "@/lib/config";
import { Badge, Button, cn, formatTime } from "@/components/ui";
import type { OverlayBoxDto, SessionSummaryDto } from "@/lib/api-types";

export interface PlayerState {
  playhead: number;
  playing: boolean;
  speed: number;
  showOverlay: boolean;
  blurFaces: boolean;
  view: "video" | "schematic";
}

export function SessionPlayer({
  session,
  videoUrl,
  boxes,
  state,
  setState,
  onSeek,
  flaggedNow,
}: {
  session: SessionSummaryDto;
  videoUrl: string | null;
  boxes: OverlayBoxDto[];
  state: PlayerState;
  setState: (patch: Partial<PlayerState>) => void;
  onSeek: (time: number) => void;
  flaggedNow: number;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ambient, setAmbient] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (state.playing) {
      video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [state.playing, state.view]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || ambient) return;
    if (Math.abs(video.currentTime - state.playhead) > 0.45) {
      video.currentTime = Math.min(video.duration || state.playhead, state.playhead);
    }
  }, [state.playhead, ambient]);

  const showVideo = Boolean(videoUrl) && state.view === "video";
  const progress = session.durationSec > 0 ? (state.playhead / session.durationSec) * 100 : 0;

  return (
    <div
      className={cn(
        "panel overflow-hidden",
        fullscreen && "fixed inset-3 z-[70] flex flex-col overflow-auto bg-[#04070d]",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="grid h-6 w-6 place-items-center rounded border border-white/10 bg-white/[0.04] text-neutral-300">
            <Video className="h-3 w-3" />
          </span>
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-300">
            {session.source === "upload" ? "Recorded feed" : session.source === "live" ? "Live capture" : "CAM-01 · demo feed"}
          </span>
          <Badge tone={session.status === "ready" ? "emerald" : "neutral"}>
            {session.source === "demo" ? "precomputed" : session.source}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setState({ blurFaces: !state.blurFaces })}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded border px-2 font-mono text-[9px] uppercase tracking-[0.1em] transition",
              state.blurFaces
                ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
                : "border-white/12 bg-white/[0.03] text-neutral-400",
            )}
          >
            {state.blurFaces ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            faces {state.blurFaces ? "blurred" : "shown"}
          </button>
          <button
            type="button"
            onClick={() => setState({ showOverlay: !state.showOverlay })}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded border px-2 font-mono text-[9px] uppercase tracking-[0.1em] transition",
              state.showOverlay
                ? "border-white/20 bg-white/10 text-white"
                : "border-white/12 bg-white/[0.03] text-neutral-400",
            )}
          >
            <Grid2X2 className="h-3 w-3" /> boxes
          </button>
          <button
            type="button"
            onClick={() => setState({ view: state.view === "video" ? "schematic" : "video" })}
            className="inline-flex h-7 items-center gap-1 rounded border border-white/12 bg-white/[0.03] px-2 font-mono text-[9px] uppercase tracking-[0.1em] text-slate-400 transition hover:text-slate-200"
          >
            {state.view === "video" ? "schematic" : "video"}
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((value) => !value)}
            aria-label="Toggle fullscreen view"
            className="grid h-7 w-7 place-items-center rounded border border-white/12 text-slate-400 hover:text-slate-200"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      <div className="relative aspect-video overflow-hidden bg-[#050a12]">
        {showVideo ? (
          <video
            ref={videoRef}
            src={videoUrl ?? undefined}
            poster={session.posterUrl ?? undefined}
            muted
            loop
            playsInline
            preload="metadata"
            onLoadedMetadata={(event) => {
              const video = event.currentTarget;
              setAmbient(video.duration > 0 && video.duration + 1 < session.durationSec);
            }}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : session.posterUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={session.posterUrl}
            alt="Session snapshot"
            className="absolute inset-0 h-full w-full scale-105 object-cover opacity-70"
            style={{
              transform: `scale(${1.06 + Math.sin(state.playhead / 12) * 0.01}) translateY(${Math.sin(state.playhead / 9) * 0.6}%)`,
              filter: "saturate(0.7) brightness(0.72)",
            }}
          />
        ) : (
          <div className="absolute inset-0 hall-grid bg-[#08111c]" />
        )}

        {state.view === "schematic" ? (
          <div className="absolute inset-0 bg-[#061019]/92">
            <div className="absolute left-1/2 top-3 -translate-x-1/2 rounded border border-white/20 bg-white/5 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.14em] text-neutral-300">
              Desk map · candidate layout
            </div>
            {boxes.map((box) => (
              <div
                key={`desk-${box.id}`}
                className="absolute border-t border-white/15"
                style={{ left: `${box.x}%`, top: `${box.y + box.h}%`, width: `${box.w}%` }}
              />
            ))}
          </div>
        ) : null}

        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#04070d]/70 via-transparent to-[#04070d]/25" />

        <AnimatePresence>
          {state.showOverlay
            ? boxes.map((box) => {
                const theme = STATUS_THEME[box.status as StatusColor];
                return (
                  <motion.div
                    key={box.id}
                    layout
                    className="absolute rounded-[3px] border"
                    style={{
                      left: `${box.x * 100}%`,
                      top: `${box.y * 100}%`,
                      width: `${box.w * 100}%`,
                      height: `${box.h * 100}%`,
                      borderColor: theme.hex,
                      transition: "border-color 220ms linear",
                    }}
                  >
                    <span
                      className="absolute -top-[17px] left-0 flex max-w-full items-center gap-1 whitespace-nowrap rounded-sm px-1.5 py-0.5 font-mono text-[9px] font-semibold"
                      style={{ backgroundColor: "rgba(10, 13, 20, 0.9)", color: "#f8fafc", border: `1px solid ${theme.hex}` }}
                    >
                      {box.label}
                      {box.status !== "blue" && box.reason ? (
                        <span className="max-w-[150px] truncate font-normal">· {box.reason}</span>
                      ) : null}
                    </span>
                    {state.blurFaces ? (
                      <span
                        className="absolute left-1/2 top-[8%] h-[37%] w-[46%] -translate-x-1/2 rounded-sm backdrop-blur-sm"
                        style={{ background: "rgba(12,20,32,0.2)" }}
                        aria-hidden
                      />
                    ) : null}
                  </motion.div>
                );
              })
            : null}
        </AnimatePresence>

        <div className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-2">
          <span className="flex items-center gap-1 rounded border border-white/15 bg-black/55 px-1.5 py-1 font-mono text-[9px] text-slate-300 backdrop-blur">
            <span className={cn("h-1.5 w-1.5 rounded-full", state.playing ? "bg-rose-400" : "bg-slate-500")} />
            {state.playing ? "PLAYING" : "PAUSED"} · {state.speed.toFixed(1)}×
          </span>
          {flaggedNow > 0 ? (
            <span className="rounded border border-rose-400/40 bg-rose-500/20 px-1.5 py-1 font-mono text-[9px] text-rose-200 backdrop-blur">
              {flaggedNow} FLAGGED FOR REVIEW
            </span>
          ) : null}
        </div>
        <div className="pointer-events-none absolute bottom-2 right-2 rounded border border-white/15 bg-black/55 px-1.5 py-1 font-mono text-[9px] text-slate-300 backdrop-blur">
          {formatTime(state.playhead)} / {formatTime(session.durationSec)}
        </div>

        {ambient ? (
          <div className="pointer-events-none absolute left-2 top-2 rounded border border-violet-400/30 bg-violet-500/15 px-1.5 py-1 font-mono text-[9px] uppercase tracking-[0.1em] text-violet-200 backdrop-blur">
            ambient demo clip · analysis timeline independent
          </div>
        ) : null}
      </div>

      <div className="h-1 w-full bg-white/8">
        <div className="h-full bg-white" style={{ width: `${progress}%` }} />
      </div>

      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
        <Button
          size="sm"
          variant="primary"
          onClick={() => setState({ playing: !state.playing })}
          className="h-8 w-8 rounded-full px-0"
          aria-label={state.playing ? "Pause" : "Play"}
        >
          {state.playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </Button>
        <button
          type="button"
          onClick={() => onSeek(Math.max(0, state.playhead - 5))}
          aria-label="Back 5 seconds"
          className="grid h-8 w-8 place-items-center rounded-md border border-white/12 text-slate-400 hover:text-slate-100"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onSeek(Math.min(session.durationSec, state.playhead + 5))}
          aria-label="Forward 5 seconds"
          className="grid h-8 w-8 place-items-center rounded-md border border-white/12 text-slate-400 hover:text-slate-100"
        >
          <RotateCw className="h-3.5 w-3.5" />
        </button>
        <span className="ml-1 font-mono text-[11px] text-slate-400">
          {formatTime(state.playhead)} <span className="text-slate-600">/ {formatTime(session.durationSec)}</span>
        </span>
        <div className="ml-auto flex items-center gap-1 rounded-md border border-white/12 p-0.5">
          {[0.5, 1, 2, 4].map((speed) => (
            <button
              key={speed}
              type="button"
              onClick={() => setState({ speed })}
              className={cn(
                "rounded px-2 py-1 font-mono text-[9px] transition",
                state.speed === speed ? "bg-white/10 text-white font-medium" : "text-neutral-500 hover:text-neutral-300",
              )}
            >
              {speed}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
