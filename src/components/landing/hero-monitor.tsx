"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Radio, ScanFace, ShieldCheck, Video } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/components/ui";

const BOXES = [
  { id: "S1", label: "Student 1", x: 8, y: 44, w: 17, h: 26, state: 0 },
  { id: "S2", label: "Student 2", x: 30, y: 40, w: 17, h: 27, state: 2, reason: "Looking at neighbor's desk" },
  { id: "S3", label: "Student 3", x: 52, y: 46, w: 16, h: 25, state: 0 },
  { id: "S4", label: "Student 4", x: 71, y: 41, w: 17, h: 28, state: 1, reason: "Repeated looking down" },
  { id: "S5", label: "Student 5", x: 12, y: 70, w: 16, h: 24, state: 0 },
  { id: "S6", label: "Student 6", x: 36, y: 68, w: 17, h: 26, state: 0 },
  { id: "S7", label: "Student 7", x: 59, y: 71, w: 16, h: 24, state: 0 },
  { id: "S8", label: "Student 8", x: 78, y: 69, w: 16, h: 26, state: 0 },
];

const STATE_STYLE = [
  "border-white/20 text-neutral-200",
  "border-amber-400/40 text-amber-200",
  "border-rose-400/40 text-rose-200",
];

const FEED = [
  { time: "02:14", student: "Student 2", reason: "Looking at neighbor's desk", tone: "rose" },
  { time: "01:48", student: "Student 4", reason: "Repeated looking down off-desk", tone: "amber" },
  { time: "01:32", student: "Student 6", reason: "Seat re-entry detected", tone: "neutral" },
];

export function HeroMonitor() {
  const [tick, setTick] = useState(0);
  const [boxState, setBoxState] = useState(2);

  useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), 1000);
    const swap = setInterval(() => setBoxState((value) => (value === 2 ? 1 : 2)), 5200);
    return () => {
      clearInterval(timer);
      clearInterval(swap);
    };
  }, []);

  const seconds = 128 + tick;
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <div className="panel relative overflow-hidden">
      <div className="flex items-center justify-between border-b border-white/8 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Video className="h-3.5 w-3.5 text-cyan-300" />
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-300">
            CAM-01 · Hall A
          </span>
        </div>
        <div className="flex items-center gap-3 text-[10px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Radio className="h-3 w-3 text-rose-400" /> LIVE
          </span>
          <span className="font-mono text-slate-300">{clock}</span>
        </div>
      </div>

      <div className="scanlines relative aspect-[16/10] overflow-hidden bg-ink-900">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/hero-exam-hall.jpg"
          alt="Illustrative monitoring view of an examination hall"
          className="absolute inset-0 h-full w-full object-cover opacity-85"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#04070d]/85 via-transparent to-[#04070d]/25" />

        {BOXES.map((box) => {
          const active = box.state === 2 && boxState === 1;
          const state = active ? 1 : box.id === "S2" ? boxState : box.state;
          return (
            <motion.div
              key={box.id}
              className={cn("absolute rounded-[3px] border-2 transition-colors duration-700", STATE_STYLE[state])}
              style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%` }}
              animate={{ opacity: [0.65, 1, 0.65] }}
              transition={{ duration: 3.4, repeat: Infinity, delay: Number(box.id.slice(1)) * 0.2 }}
            >
              <span
                className={cn(
                  "absolute -top-[19px] left-0 whitespace-nowrap rounded-sm px-1.5 py-0.5 font-mono text-[9px] tracking-wide",
                  state === 2
                    ? "bg-rose-500/90 text-rose-950"
                    : state === 1
                      ? "bg-amber-400/90 text-amber-950"
                      : "bg-sky-500/85 text-sky-950",
                )}
              >
                {box.label}
                {state !== 0 && box.reason ? ` · ${box.reason}` : ""}
              </span>
            </motion.div>
          );
        })}

        <div className="pointer-events-none absolute inset-x-0 top-0 h-full">
          <motion.div
            className="h-16 w-full bg-gradient-to-b from-transparent via-cyan-300/10 to-transparent"
            animate={{ y: ["-10%", "640%"] }}
            transition={{ duration: 7, repeat: Infinity, ease: "linear" }}
          />
        </div>

        <div className="absolute bottom-2.5 left-2.5 flex items-center gap-2 rounded border border-white/15 bg-black/55 px-2 py-1 backdrop-blur">
          <ScanFace className="h-3 w-3 text-cyan-300" />
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-slate-300">
            8 tracks · 5 fps · head-pose on
          </span>
        </div>
        <div className="absolute right-2.5 top-2.5 rounded border border-white/15 bg-black/55 px-2 py-1 font-mono text-[9px] text-emerald-300 backdrop-blur">
          FACES BLURRED
        </div>
      </div>

      <div className="grid gap-px bg-white/5 sm:grid-cols-3">
        {[
          { label: "Tracks", value: "8", note: "ByteTrack IDs" },
          { label: "Flagged for review", value: "3", note: "human pending" },
          { label: "Confirmed", value: "2", note: "reviewer decisions" },
        ].map((item) => (
          <div key={item.label} className="bg-[#070b14] px-4 py-3">
            <p className="micro">{item.label}</p>
            <p className="mt-1 text-lg font-semibold text-slate-100">{item.value}</p>
            <p className="text-[10px] text-slate-500">{item.note}</p>
          </div>
        ))}
      </div>

      <div className="space-y-1.5 border-t border-white/8 p-3">
        <div className="flex items-center justify-between">
          <p className="micro">Event feed</p>
          <span className="flex items-center gap-1 text-[10px] text-slate-500">
            <ShieldCheck className="h-3 w-3 text-emerald-400" /> reviewer decides
          </span>
        </div>
        <AnimatePresence mode="popLayout">
          {FEED.map((item) => (
            <motion.div
              key={item.time}
              layout
              className="flex items-center gap-2 rounded-md border border-white/8 bg-white/[0.02] px-2 py-1.5"
            >
              <span className="font-mono text-[10px] text-slate-500">{item.time}</span>
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  item.tone === "rose" ? "bg-rose-400" : item.tone === "amber" ? "bg-amber-300" : "bg-cyan-300",
                )}
              />
              <span className="truncate text-[11px] text-slate-300">{item.student}</span>
              <span className="ml-auto truncate text-[10px] text-slate-500">{item.reason}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
