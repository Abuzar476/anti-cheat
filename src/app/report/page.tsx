import { FileBarChart2, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { Badge, EmptyState, Micro, Panel, formatDateTime } from "@/components/ui";
import { listSessions } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function ReportIndexPage() {
  const sessions = await listSessions();
  return (
    <div className="space-y-5">
      <div>
        <Micro>Documentation</Micro>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-50">Reports</h1>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">
          Choose a session to open its printable review record. Reports list only events that a human
          reviewer confirmed, with snapshots, timestamps and reviewer notes.
        </p>
      </div>

      {sessions.length === 0 ? (
        <EmptyState
          icon={<FileBarChart2 className="h-6 w-6" />}
          title="No sessions to report on"
          description="Load the demo session or upload a recording first; reports are generated from reviewed sessions."
          action={
            <Link
              href="/dashboard"
              className="mt-2 inline-flex h-9 items-center rounded-lg bg-cyan-400 px-3 text-xs font-semibold text-slate-950"
            >
              Open dashboard
            </Link>
          }
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {sessions.map((session) => (
            <Panel key={session.id} className="flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="line-clamp-2 text-sm font-medium text-slate-100">{session.title}</p>
                <Badge tone={session.reviewedCount >= session.flagCount ? "emerald" : "amber"}>
                  {session.reviewedCount >= session.flagCount ? "reviewed" : "open"}
                </Badge>
              </div>
              <p className="mt-1 text-[10px] text-slate-500">
                {formatDateTime(session.createdAt)} · {session.flagCount} flags ·{" "}
                {session.reviewedCount} reviewed
              </p>
              <div className="mt-3 flex gap-2">
                <Link
                  href={`/report/${session.id}`}
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border border-cyan-400/30 bg-cyan-400/10 text-[11px] font-medium text-cyan-200 hover:bg-cyan-400/20"
                >
                  <FileBarChart2 className="h-3 w-3" /> Open report
                </Link>
                <Link
                  href={`/analysis/${session.id}`}
                  className="inline-flex h-8 items-center justify-center rounded-md border border-white/12 px-2.5 text-[11px] text-slate-300 hover:border-cyan-400/40"
                >
                  Review
                </Link>
              </div>
            </Panel>
          ))}
        </div>
      )}

      <div className="flex items-start gap-2 rounded-lg border border-amber-400/20 bg-amber-400/[0.05] p-3 text-[10px] leading-relaxed text-amber-100/80">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
        Reports are review records, not findings of misconduct. Faces can be blurred in snaps: use the
        Settings page before confirming and exporting.
      </div>
    </div>
  );
}
