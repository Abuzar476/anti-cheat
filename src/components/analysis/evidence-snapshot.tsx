"use client";

import { EyeOff, ShieldCheck } from "lucide-react";
import { STATUS_THEME, type StatusColor } from "@/lib/config";
import { cn } from "@/components/ui";
import type { EventDto, StudentDto } from "@/lib/api-types";

export function EvidenceSnapshot({
  event,
  students,
  blurFaces,
  variant = "card",
}: {
  event: EventDto;
  students: StudentDto[];
  blurFaces: boolean;
  variant?: "card" | "compact" | "print";
}) {
  const seat = students.find((student) => student.key === event.studentKey)?.seat ?? "—";
  const bbox = event.bbox ?? { x: 0.2, y: 0.3, w: 0.22, h: 0.22 };
  // The stored bbox is normalised to the frame; keep it inside the crop.
  const left = Math.min(78, Math.max(2, bbox.x * 100));
  const top = Math.min(72, Math.max(4, bbox.y * 100));
  const width = Math.min(40, Math.max(14, bbox.w * 100));
  const height = Math.min(48, Math.max(14, bbox.h * 100));
  const tone = (event.status === "dismissed" ? "blue" : event.severity === "major" ? "red" : "yellow") as StatusColor;
  const theme = STATUS_THEME[tone];

  return (
    <div
      className={cn(
        "scanlines relative overflow-hidden rounded-lg border border-white/12 bg-[#060b13]",
        variant === "compact" ? "h-20 w-28 shrink-0" : "aspect-video w-full",
      )}
    >
      {event.snapshotUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={event.snapshotUrl}
          alt={`Snapshot for ${event.studentLabel} at ${event.videoTimeSec.toFixed(1)} seconds`}
          className="absolute inset-0 h-full w-full object-cover opacity-85"
          loading="lazy"
        />
      ) : (
        <div className="absolute inset-0 hall-grid bg-[#0a1320]" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/25" />

      <div
        className="absolute rounded-[2px] border-2"
        style={{
          left: `${left}%`,
          top: `${top}%`,
          width: `${width}%`,
          height: `${height}%`,
          borderColor: theme.hex,
          boxShadow: `0 0 14px -4px ${theme.hex}`,
        }}
      >
        {blurFaces ? (
          <div
            className="absolute left-1/2 top-0 h-[45%] w-[52%] -translate-x-1/2 rounded-sm backdrop-blur-md"
            style={{ background: "rgba(15,23,42,0.18)" }}
            aria-hidden
          />
        ) : null}
        {variant !== "compact" ? (
          <span
            className="absolute -top-[15px] left-0 whitespace-nowrap rounded-sm px-1 py-0.5 font-mono text-[8px] font-semibold"
            style={{ background: theme.hex, color: "#0b1220" }}
          >
            {event.studentKey} · {seat}
          </span>
        ) : null}
      </div>

      <div className="absolute bottom-1 left-1.5 font-mono text-[9px] text-slate-200/90">
        {new Date(event.videoTimeSec * 1000).toISOString().slice(14, 19)}
      </div>
      <div className="absolute right-1 top-1 flex items-center gap-1 rounded-sm bg-black/55 px-1 py-0.5 font-mono text-[8px] text-slate-300">
        {blurFaces ? <EyeOff className="h-2.5 w-2.5 text-emerald-300" /> : <ShieldCheck className="h-2.5 w-2.5" />}
        {blurFaces ? "faces blurred" : "unblurred"}
      </div>
    </div>
  );
}
