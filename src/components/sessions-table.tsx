"use client";

import { motion } from "framer-motion";
import {
  Activity,
  Camera,
  ChevronRight,
  FileBarChart2,
  Search,
  Trash2,
  Video,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useToast } from "@/components/toast";
import {
  Badge,
  Button,
  EmptyState,
  Progress,
  Skeleton,
  cn,
  formatDateTime,
  formatTime,
} from "@/components/ui";
import type { SessionSummaryDto } from "@/lib/api-types";

const SOURCE_META = {
  demo: { label: "Demo", icon: Camera, tone: "violet" as const },
  upload: { label: "Upload", icon: Video, tone: "neutral" as const },
  live: { label: "Live", icon: Activity, tone: "neutral" as const },
  rtsp: { label: "CCTV", icon: Camera, tone: "amber" as const },
};

const STATUS_META: Record<string, { label: string; className: string }> = {
  ready: { label: "Ready for review", className: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300" },
  processing: { label: "Processing", className: "border-white/20 bg-white/10 text-neutral-200" },
  live: { label: "Live now", className: "border-rose-400/30 bg-rose-400/10 text-rose-300" },
  queued: { label: "Queued", className: "border-white/15 bg-white/5 text-slate-300" },
  failed: { label: "Failed", className: "border-rose-400/30 bg-rose-400/10 text-rose-300" },
};

export function SessionsTable({ sessions }: { sessions: SessionSummaryDto[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "pending" | "ready">("all");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return sessions.filter((session) => {
      const matchesQuery =
        query.trim().length === 0 ||
        session.title.toLowerCase().includes(query.toLowerCase()) ||
        session.source.includes(query.toLowerCase());
      const matchesFilter =
        filter === "all" ||
        (filter === "pending" && session.reviewedCount < session.flagCount) ||
        (filter === "ready" && session.status === "ready");
      return matchesQuery && matchesFilter;
    });
  }, [sessions, query, filter]);

  async function removeSession(session: SessionSummaryDto) {
    setBusy(session.id);
    try {
      const response = await fetch(`/api/sessions/${session.id}`, { method: "DELETE" });
      const payload = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !payload.ok) throw new Error(payload.error ?? "Delete failed.");
      toast({
        title: "Session data deleted",
        description: `"${session.title}" and its snapshots were removed from this device.`,
        tone: "success",
      });
      setDeleting(null);
      router.refresh();
    } catch (error) {
      toast({
        title: "Could not delete session",
        description: error instanceof Error ? error.message : "Unexpected error.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  if (sessions.length === 0) {
    return (
      <EmptyState
        icon={<Video className="h-6 w-6" />}
        title="No sessions yet"
        description="Load the pre-computed demo session or upload an exam-hall recording to start reviewing flags."
        action={
          <div className="mt-2 flex gap-2">
            <Link
              href="/upload"
              className="inline-flex h-9 items-center rounded-lg bg-white px-3 text-xs font-semibold text-neutral-950 hover:bg-neutral-200 transition"
            >
              Upload video
            </Link>
            <Link
              href="/live"
              className="inline-flex h-9 items-center rounded-lg border border-white/15 px-3 text-xs text-neutral-200 hover:border-white/30 transition"
            >
              Open live console
            </Link>
          </div>
        }
      />
    );
  }

  return (
    <div className="panel overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-white/8 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-slate-200">Sessions</p>
          <p className="text-[11px] text-slate-500">
            {sessions.length} sessions stored locally · sorted by newest first
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search sessions"
              aria-label="Search sessions"
              className="h-9 w-full rounded-lg border border-white/12 bg-black/30 pl-8 pr-2.5 text-xs text-slate-200 placeholder:text-slate-600 focus:border-white/40 focus:outline-none sm:w-48"
            />
          </div>
          <div className="flex rounded-lg border border-white/12 bg-black/20 p-0.5">
            {(
              [
                ["all", "All"],
                ["pending", "To review"],
                ["ready", "Ready"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                className={cn(
                  "rounded-md px-2.5 py-1.5 text-[10px] font-medium uppercase tracking-[0.08em] transition",
                  filter === value ? "bg-white/10 text-slate-100" : "text-slate-500 hover:text-slate-300",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="divide-y divide-white/6">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Search className="h-5 w-5" />}
              title="No sessions match this filter"
              description="Try a different search term or switch back to all sessions."
              className="border-white/10 py-8"
            />
          </div>
        ) : (
          filtered.map((session) => {
            const meta = SOURCE_META[session.source] ?? SOURCE_META.upload;
            const statusMeta = STATUS_META[session.status] ?? STATUS_META.ready;
            const reviewProgress =
              session.flagCount > 0 ? Math.round((session.reviewedCount / session.flagCount) * 100) : 0;
            return (
              <motion.div
                key={session.id}
                layout
                className="group flex flex-col gap-3 p-4 transition-colors hover:bg-white/[0.025] lg:flex-row lg:items-center"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-white/12 bg-white/[0.04] text-slate-300">
                    <meta.icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/analysis/${session.id}`}
                        className="truncate text-sm font-medium text-slate-100 hover:text-white"
                      >
                        {session.title}
                      </Link>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                      {session.reviewedCount < session.flagCount ? (
                        <Badge tone="amber">{session.flagCount - session.reviewedCount} pending</Badge>
                      ) : (
                        <Badge tone="emerald">reviewed</Badge>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
                      <span>{formatDateTime(session.createdAt)}</span>
                      <span>·</span>
                      <span>{formatTime(session.durationSec)}</span>
                      <span>·</span>
                      <span>{session.studentCount} tracks</span>
                      <span>·</span>
                      <span>{session.flagCount} flags</span>
                      <span className={cn("rounded px-1.5 py-0.5", statusMeta.className)}>
                        {statusMeta.label}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-4 lg:w-[340px]">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between text-[9px] uppercase tracking-[0.1em] text-slate-500">
                      <span>Review progress</span>
                      <span className="font-mono text-slate-400">
                        {session.reviewedCount}/{session.flagCount}
                      </span>
                    </div>
                    <Progress value={reviewProgress} className="mt-1.5" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Link
                      href={`/analysis/${session.id}`}
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-white/15 bg-white/[0.04] px-2.5 text-[11px] font-medium text-neutral-200 hover:bg-white/[0.08] hover:text-white transition"
                    >
                      Review <ChevronRight className="h-3 w-3" />
                    </Link>
                    <Link
                      href={`/report/${session.id}`}
                      aria-label={`Report for ${session.title}`}
                      className="grid h-8 w-8 place-items-center rounded-md border border-white/12 text-slate-400 hover:border-white/30 hover:text-white transition"
                    >
                      <FileBarChart2 className="h-3.5 w-3.5" />
                    </Link>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${session.title}`}
                      className="h-8 w-8 px-0 text-slate-500 hover:text-rose-300"
                      onClick={() => setDeleting(session.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {deleting === session.id ? (
                  <div className="w-full rounded-lg border border-rose-400/25 bg-rose-400/[0.07] p-3 lg:w-auto">
                    <p className="text-[11px] text-rose-200">
                      Delete this session, its snapshots and review decisions from local storage?
                    </p>
                    <div className="mt-2 flex gap-2">
                      <Button
                        variant="danger"
                        size="sm"
                        loading={busy === session.id}
                        onClick={() => removeSession(session)}
                      >
                        Delete permanently
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setDeleting(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : null}
              </motion.div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function SessionsTableSkeleton() {
  return (
    <div className="panel space-y-3 p-4">
      {[0, 1, 2].map((index) => (
        <div key={index} className="flex items-center gap-3">
          <Skeleton className="h-10 w-10" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-2.5 w-1/2" />
          </div>
          <Skeleton className="h-8 w-24" />
        </div>
      ))}
    </div>
  );
}
