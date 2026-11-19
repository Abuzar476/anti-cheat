import {
  Activity,
  ArrowUpRight,
  Camera,
  ClipboardCheck,
  ShieldAlert,
  Smartphone,
  Video,
} from "lucide-react";
import Link from "next/link";
import { SessionsTable } from "@/components/sessions-table";
import { TryDemoButton } from "@/components/demo-button";
import { Badge, Micro, Panel } from "@/components/ui";
import { listSessions } from "@/lib/store";

export const dynamic = "force-dynamic";

const SOURCE_CARDS = [
  {
    href: "/upload",
    icon: Video,
    title: "Upload recording",
    body: "MP4 / AVI / MOV. Background worker, progress bar, overlay playback.",
    meta: "Most reliable",
    tone: "neutral" as const,
  },
  {
    href: "/live",
    icon: Smartphone,
    title: "Phone camera",
    body: "Scan a QR code, stream frames over WebSocket from a phone on the same Wi-Fi.",
    meta: "Live",
    tone: "emerald" as const,
  },
  {
    href: "/live?tab=rtsp",
    icon: Camera,
    title: "CCTV / RTSP",
    body: "Connect an RTSP or HTTP stream; the worker reads it in a background thread.",
    meta: "Existing cameras",
    tone: "amber" as const,
  },
];

export default async function DashboardPage() {
  const sessions = await listSessions();
  const totals = sessions.reduce(
    (acc, session) => {
      acc.flags += session.flagCount;
      acc.reviewed += session.reviewedCount;
      acc.red += session.redCount;
      return acc;
    },
    { flags: 0, reviewed: 0, red: 0 },
  );
  const pending = Math.max(0, totals.flags - totals.reviewed);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <Micro>Operations</Micro>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
            Invigilation dashboard
          </h1>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-400">
            Pick a video source or reopen a session. Every flag below is pending until a human
            reviewer confirms or dismisses it — ExamGuard never records a conclusion on its own.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/upload"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/15 bg-white/[0.04] px-4 text-xs font-medium text-neutral-200 hover:border-white/30 transition"
          >
            <Video className="h-3.5 w-3.5" /> Upload video
          </Link>
          <TryDemoButton size="md">Try demo</TryDemoButton>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Sessions", value: sessions.length, note: "stored locally", icon: ClipboardCheck, tone: "text-slate-200" },
          { label: "Flags raised", value: totals.flags, note: "objective signals", icon: ShieldAlert, tone: "text-amber-300" },
          { label: "Awaiting review", value: pending, note: "human decision needed", icon: Activity, tone: "text-rose-300" },
          { label: "Reviewed", value: totals.reviewed, note: "confirmed or dismissed", icon: ArrowUpRight, tone: "text-emerald-300" },
        ].map((card) => (
          <Panel key={card.label} className="p-4">
            <div className="flex items-center justify-between">
              <Micro>{card.label}</Micro>
              <card.icon className="h-3.5 w-3.5 text-slate-500" />
            </div>
            <p className={`mt-2 text-2xl font-semibold ${card.tone}`}>{card.value}</p>
            <p className="text-[10px] text-slate-500">{card.note}</p>
          </Panel>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {SOURCE_CARDS.map((source) => (
          <Link
            key={source.href}
            href={source.href}
            className="panel group relative overflow-hidden p-4 transition-colors hover:border-cyan-400/35"
          >
            <div className="flex items-start justify-between">
              <span className="grid h-9 w-9 place-items-center rounded-lg border border-white/12 bg-white/[0.04] text-cyan-300">
                <source.icon className="h-4 w-4" />
              </span>
              <Badge tone={source.tone}>{source.meta}</Badge>
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-sm font-medium text-slate-100">
              {source.title}
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-500 transition group-hover:text-cyan-300" />
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{source.body}</p>
          </Link>
        ))}
      </div>

      <SessionsTable sessions={sessions} />

      <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-500">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400/80" />
          Flags can be false positives (a student thinking, stretching, or reading the question
          paper). Use the Limitations page before applying any consequence.
        </p>
        <Link
          href="/limitations"
          className="shrink-0 text-[11px] font-medium text-cyan-300 hover:text-cyan-200"
        >
          Read limitations →
        </Link>
      </div>
    </div>
  );
}
