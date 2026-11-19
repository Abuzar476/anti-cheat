"use client";

import {
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Download,
  FileText,
  Printer,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EvidenceSnapshot } from "@/components/analysis/evidence-snapshot";
import { Badge, Button, Micro, Panel, StatusPill, formatDateTime, formatTime } from "@/components/ui";
import { STATUS_THEME } from "@/lib/config";
import type { ReportDto } from "@/lib/api-types";

export function ReportView({ report, blurFaces }: { report: ReportDto; blurFaces: boolean }) {
  const { session, students, confirmed, dismissed, pending, reasonCounts, buckets } = report;
  const confirmedCount = confirmed.length;
  const flaggedStudents = students.filter((student) => student.status !== "blue");

  const perStudentData = students.map((student) => ({
    name: student.label.replace("Student ", "S"),
    confirmed: student.confirmed,
    other: student.total - student.confirmed,
    status: student.status,
  }));

  return (
    <div className="space-y-5 print-clean">
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href={`/analysis/${session.id}`}
            className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 hover:text-cyan-300"
          >
            <ArrowLeft className="h-3 w-3" /> Back to review console
          </Link>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-50">
            Review report
          </h1>
          <p className="mt-1 text-[11px] text-slate-500">
            Only flags a reviewer confirmed are listed as observed events.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dashboard"
            className="inline-flex h-9 items-center rounded-lg border border-white/12 px-3 text-xs text-slate-300 hover:border-cyan-400/40"
          >
            Dashboard
          </Link>
          <Button variant="secondary" size="sm" className="h-9" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Print
          </Button>
          <Button size="sm" className="h-9" onClick={() => window.print()}>
            <Download className="h-3.5 w-3.5" /> Export report (PDF)
          </Button>
        </div>
      </div>

      <Panel className="p-5 print-block">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-md border border-cyan-400/30 bg-cyan-400/10 text-cyan-300">
                <FileText className="h-4 w-4" />
              </span>
              <Micro>ExamGuard AI · invigilation review record</Micro>
            </div>
            <h2 className="mt-2 text-xl font-semibold text-slate-50">{session.title}</h2>
            <p className="mt-1 text-[11px] text-slate-500">
              Generated {formatDateTime(new Date().toISOString())} · recording {formatTime(session.durationSec)} ·{" "}
              {students.length} anonymous tracks · reviewer decisions stored locally
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="cyan">{session.source}</Badge>
            <Badge tone={pending.length === 0 ? "emerald" : "amber"}>
              {pending.length === 0 ? "review complete" : `${pending.length} pending`}
            </Badge>
            <Badge tone="neutral">{blurFaces ? "faces blurred" : "faces visible"}</Badge>
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Flags raised", value: report.totalFlags, note: "objective signals", tone: "text-slate-100" },
            { label: "Confirmed by reviewer", value: confirmedCount, note: "included below", tone: "text-emerald-300" },
            { label: "Dismissed as false alarm", value: dismissed.length, note: "human override", tone: "text-slate-300" },
            { label: "Candidates needing review", value: flaggedStudents.length, note: "not allegations", tone: "text-amber-300" },
          ].map((item) => (
            <div key={item.label} className="rounded-lg border border-white/10 bg-black/20 p-3">
              <Micro>{item.label}</Micro>
              <p className={`mt-1 text-xl font-semibold ${item.tone}`}>{item.value}</p>
              <p className="text-[10px] text-slate-500">{item.note}</p>
            </div>
          ))}
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel className="p-4 print-block">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-3.5 w-3.5 text-cyan-300" />
            <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-300">
              Flags per candidate
            </span>
          </div>
          <div className="mt-3 h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={perStudentData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: "#94a3b8", fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: "#64748b", fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    background: "#0a1220",
                    border: "1px solid rgba(148,163,184,0.2)",
                    borderRadius: 8,
                    fontSize: 11,
                    color: "#e2e8f0",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 10, color: "#94a3b8" }} />
                <Bar dataKey="confirmed" name="Reviewer confirmed" stackId="a" radius={[3, 3, 0, 0]}>
                  {perStudentData.map((entry, index) => (
                    <Cell
                      key={index}
                      fill={entry.confirmed > 0 ? "#34d399" : "rgba(148,163,184,0.25)"}
                    />
                  ))}
                </Bar>
                <Bar dataKey="other" name="Pending / dismissed" stackId="a" radius={[3, 3, 0, 0]} fill="rgba(251,191,36,0.45)" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel className="p-4 print-block">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
            <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-300">
              Most common observable reasons
            </span>
          </div>
          <div className="mt-3 space-y-2">
            {reasonCounts.length === 0 ? (
              <p className="py-8 text-center text-[11px] text-slate-500">No flags in this session.</p>
            ) : (
              reasonCounts.map((item) => {
                const max = reasonCounts[0].count || 1;
                return (
                  <div key={item.reason}>
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-slate-300">{item.reason}</span>
                      <span className="font-mono text-slate-500">{item.count}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/8">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-cyan-300"
                        style={{ width: `${(item.count / max) * 100}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="mt-4">
            <Micro>Timeline distribution</Micro>
            <div className="mt-2 h-24">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={buckets} margin={{ top: 4, right: 4, left: -32, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.1)" vertical={false} />
                  <XAxis dataKey="minute" tick={{ fill: "#64748b", fontSize: 9 }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: "#475569", fontSize: 9 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      background: "#0a1220",
                      border: "1px solid rgba(148,163,184,0.2)",
                      borderRadius: 8,
                      fontSize: 11,
                      color: "#e2e8f0",
                    }}
                  />
                  <Bar dataKey="confirmed" stackId="a" fill="#34d399" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="pending" stackId="a" fill="#fbbf24" />
                  <Bar dataKey="dismissed" stackId="a" fill="rgba(148,163,184,0.4)" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </Panel>
      </div>

      <Panel className="overflow-hidden print-block">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 p-4">
          <div>
            <p className="text-sm font-medium text-slate-100">Confirmed observations</p>
            <p className="text-[11px] text-slate-500">
              Reviewer-confirmed flags only · timestamps refer to the source recording
            </p>
          </div>
          <Badge tone="emerald">{confirmedCount} events</Badge>
        </div>

        {confirmedCount === 0 ? (
          <div className="p-6 text-center">
            <ShieldCheck className="mx-auto h-6 w-6 text-slate-500" />
            <p className="mt-2 text-xs font-medium text-slate-300">No confirmed flags yet</p>
            <p className="mx-auto mt-1 max-w-md text-[11px] leading-relaxed text-slate-500">
              A report only contains observations a human confirmed. Return to the review console,
              check the pending flags and confirm the ones that are genuinely visible in the footage.
            </p>
            <Link
              href={`/analysis/${session.id}`}
              className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg bg-cyan-400 px-3 text-xs font-semibold text-slate-950 hover:bg-cyan-300"
            >
              Open review console
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-white/6">
            {confirmed.map((event) => {
              const seat =
                students.find((student) => student.key === event.studentKey)?.seat ?? "—";
              return (
                <div key={event.id} className="flex flex-col gap-3 p-4 sm:flex-row">
                  <div className="sm:w-44">
                    <EvidenceSnapshot
                      event={event}
                      students={students.map((student) => ({
                        key: student.key,
                        label: student.label,
                        seat: student.seat,
                        baselineStatus: student.status,
                      }))}
                      blurFaces={blurFaces}
                      variant="print"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded border border-white/12 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200">
                        {formatTime(event.videoTimeSec)} · {event.videoTimeSec.toFixed(1)}s
                      </span>
                      <span className="text-xs font-semibold text-slate-100">{event.studentLabel}</span>
                      <span className="text-[10px] text-slate-500">seat {seat}</span>
                      <StatusPill status={event.severity === "major" ? "red" : "yellow"} label={event.severity} />
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    </div>
                    <p className="mt-1.5 text-xs font-medium text-slate-200">{event.reason}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">{event.details}</p>
                    <p className="mt-2 text-[10px] text-slate-500">
                      Confirmed by{" "}
                      <span className="text-slate-300">{event.reviewer || "reviewer"}</span>
                      {event.notes ? ` · note: “${event.notes}”` : ""}
                    </p>
                    {event.aiOpinion ? (
                      <div className="mt-2 rounded-md border border-violet-400/15 bg-violet-500/[0.06] p-2">
                        <p className="text-[9px] uppercase tracking-[0.1em] text-violet-300">
                          AI second opinion · {event.aiModel ?? "Claude"}
                        </p>
                        <p className="mt-1 whitespace-pre-line text-[10px] leading-relaxed text-slate-400">
                          {event.aiOpinion}
                        </p>
                        <p className="mt-1 text-[9px] text-violet-300/70">
                          AI assistance only. Final decision rests with the invigilator.
                        </p>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2 print-block">
        <Panel className="p-4">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-300">
            Dismissed by reviewer
          </p>
          {dismissed.length === 0 ? (
            <p className="mt-2 text-[11px] text-slate-500">No flags dismissed as false alarms.</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {dismissed.map((event) => (
                <li key={event.id} className="flex items-center gap-2 text-[11px] text-slate-400">
                  <XCircle className="h-3 w-3 shrink-0 text-slate-500" />
                  <span className="font-mono text-[10px] text-slate-500">{formatTime(event.videoTimeSec)}</span>
                  <span className="truncate">
                    {event.studentLabel} · {event.reason}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel className="p-4">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-300">
            Status per candidate
          </p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {students.map((student) => {
              const theme = STATUS_THEME[student.status];
              return (
                <div
                  key={student.key}
                  className="flex items-center justify-between rounded border border-white/8 px-2 py-1.5"
                >
                  <span className="flex items-center gap-1.5 text-[10px] text-slate-300">
                    <span className={`h-1.5 w-1.5 rounded-full ${theme.dot}`} />
                    {student.label} · {student.seat}
                  </span>
                  <span className={`text-[9px] uppercase ${theme.text}`}>{student.status}</span>
                </div>
              );
            })}
          </div>
        </Panel>
      </div>

      <div className="rounded-lg border border-amber-400/20 bg-amber-400/[0.05] p-3">
        <p className="flex items-start gap-2 text-[10px] leading-relaxed text-amber-100/80">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
          This report records observable behaviour flagged by an automated assistant and reviewed by a
          human. It is not a finding of misconduct. Flags may be false positives, and this report must
          not be the sole basis for any disciplinary action. Candidates must be given the opportunity
          to respond.
        </p>
      </div>
    </div>
  );
}
