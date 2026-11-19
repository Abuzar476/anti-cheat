"use client";

import { motion } from "framer-motion";
import { Cpu, Loader2, ScanLine, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Micro, Progress, cn, formatTime } from "@/components/ui";
import type { SessionSummaryDto } from "@/lib/api-types";

const STAGES = [
  "Decoding frames (OpenCV-compatible reader)",
  "Person detection · YOLO class person",
  "ByteTrack identity assignment",
  "Head-pose estimation · face mesh yaw/pitch",
  "Object association · phone / book",
  "Sliding-window rule evaluation",
  "Snapshot capture & session finalisation",
];

export function ProcessingView({ session }: { session: SessionSummaryDto }) {
  const router = useRouter();
  const [progress, setProgress] = useState(Math.max(4, session.progress));
  const [status, setStatus] = useState(session.status);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function tick() {
      try {
        const response = await fetch(`/api/sessions/${session.id}?advance=1`, { cache: "no-store" });
        const payload = (await response.json()) as {
          ok?: boolean;
          summary?: SessionSummaryDto;
          error?: string;
        };
        if (cancelled) return;
        if (!response.ok || !payload.ok) throw new Error(payload.error ?? "Processing failed.");
        if (payload.summary) {
          setProgress(payload.summary.progress);
          setStatus(payload.summary.status);
          if (payload.summary.status === "ready") {
            router.refresh();
            return;
          }
        }
        timer.current = setTimeout(tick, 550);
      } catch (caught) {
        if (cancelled) return;
        setError(caught instanceof Error ? caught.message : "Processing stopped unexpectedly.");
      }
    }

    timer.current = setTimeout(tick, 400);
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [router, session.id]);

  const stageIndex = Math.min(STAGES.length - 1, Math.floor((progress / 100) * STAGES.length));

  return (
    <div className="mx-auto max-w-3xl space-y-5 py-6">
      <div>
        <Micro>Background worker</Micro>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-50">
          Analysing “{session.title}”
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
          {formatTime(session.durationSec)} recording · {session.fps} FPS sampling. Frames are read
          locally; nothing leaves this machine. You can leave this page — the job continues and the
          session appears on the dashboard.
        </p>
      </div>

      <div className="panel overflow-hidden">
        <div className="relative h-32 overflow-hidden border-b border-white/[0.06] bg-[#090b10]">
          <div className="absolute inset-0 flex items-center justify-center gap-3">
            <ScanLine className="h-5 w-5 text-neutral-400" />
            <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-neutral-300">
              {status === "failed" ? "worker stopped" : "processing frames"}
            </span>
          </div>
        </div>

        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs text-slate-300">
              {status === "failed" ? (
                <Cpu className="h-3.5 w-3.5 text-rose-400" />
              ) : (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-neutral-300" />
              )}
              {error ?? STAGES[stageIndex]}
            </span>
            <span className="font-mono text-[11px] text-neutral-200">{progress}%</span>
          </div>
          <Progress value={progress} />
          <div className="grid gap-1.5 sm:grid-cols-2">
            {STAGES.map((stage, index) => (
              <div
                key={stage}
                className={cn(
                  "flex items-center gap-2 rounded-md border px-2 py-1.5 text-[10px]",
                  index < stageIndex
                    ? "border-emerald-400/20 bg-emerald-400/[0.05] text-emerald-200"
                    : index === stageIndex
                      ? "border-white/20 bg-white/[0.06] text-white"
                      : "border-white/8 bg-white/[0.01] text-slate-500",
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    index < stageIndex ? "bg-emerald-400" : index === stageIndex ? "bg-white" : "bg-slate-600",
                  )}
                />
                {stage}
              </div>
            ))}
          </div>
          <p className="flex items-center gap-1.5 pt-1 text-[10px] text-slate-500">
            <ShieldCheck className="h-3 w-3 text-emerald-400" /> Human-in-the-loop: results open in the
            review console, never as a verdict.
          </p>
        </div>
      </div>
    </div>
  );
}
