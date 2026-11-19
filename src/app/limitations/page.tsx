import {
  AlertTriangle,
  Boxes,
  BrainCircuit,
  Camera,
  EyeOff,
  Gauge,
  GitBranch,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { Badge, Micro, Panel } from "@/components/ui";

export const metadata = { title: "Limitations · ExamGuard AI" };

const LIMITATIONS = [
  {
    title: "False positives are expected",
    body: "A head turn toward a neighbour may be a request for rough paper. A downward pitch may be reading the question paper. Flagged ≠ cheating, and no flag should be treated as evidence on its own.",
  },
  {
    title: "Occlusion and low resolution",
    body: "Masks, hands, hair and notebooks hide faces. Wide CCTV angles can reduce a face to a few pixels, which makes head-pose estimation unreliable. Track identity may also switch when candidates overlap.",
  },
  {
    title: "Single-camera geometry",
    body: "Seat occupancy and close-contact rules assume a fixed camera and a known desk layout. Rearranged furniture, camera panning or a moving viewpoint invalidate thresholds.",
  },
  {
    title: "No intent, no identity",
    body: "The system deliberately does not infer intent or emotion and does not recognise faces. It cannot tell what a candidate is writing or reading, only that an angle or object persisted.",
  },
  {
    title: "Lighting and frame rate",
    body: "Processing at 5–10 FPS may miss very brief events. Poor lighting reduces person and phone confidence. GPU availability changes throughput, not accuracy guarantees.",
  },
  {
    title: "Object association is approximate",
    body: "A phone is associated with the nearest track. A phone on a desk between two candidates can be assigned to either, or to both on different frames.",
  },
];

const ACCURACY = [
  { icon: Boxes, title: "Fine-tune on your venue", body: "Label a few hundred frames from your own halls and fine-tune YOLO for seat, phone and paper classes. Calibrate head-pose thresholds per camera." },
  { icon: Camera, title: "Better camera angles", body: "Mount cameras at 25–45° above the desks, avoid backlight, keep faces at least 60 px tall and prefer 15 FPS capture if compute allows." },
  { icon: GitBranch, title: "Multi-camera fusion", body: "Fuse tracks from overlapping cameras to recover occluded candidates and confirm short events. Require agreement before raising a major flag." },
  { icon: Gauge, title: "Calibrate and audit", body: "Log reviewer decisions, measure false-positive rates per rule and adjust weights. Publish the thresholds used for every exam session." },
  { icon: Users, title: "Keep a human in the loop", body: "Two-person review for major flags, a written response from the candidate, and no automated sanctions. ExamGuard is an attention tool, not a judge." },
  { icon: EyeOff, title: "Minimise data", body: "Blur faces in snapshots, keep only flagged clips, set a retention period and delete sessions once an exam review is complete." },
];

export default function LimitationsPage() {
  return (
    <div className="space-y-6">
      <div className="max-w-3xl">
        <div className="flex items-center gap-2">
          <Micro>Responsible use</Micro>
          <Badge tone="amber">read before deployment</Badge>
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-50">
          Limitations &amp; ethical guardrails
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-400">
          ExamGuard AI is an attention-assistance tool. It highlights physical, observable signals so a
          human invigilator can look more closely. It cannot determine whether a candidate is cheating,
          and it must never be the sole basis for any disciplinary action.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {LIMITATIONS.map((item) => (
          <Panel key={item.title} className="p-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-300" />
              <p className="text-xs font-semibold text-slate-100">{item.title}</p>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-400">{item.body}</p>
          </Panel>
        ))}
      </div>

      <Panel className="p-5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-rose-300" />
          <h2 className="text-sm font-semibold text-slate-100">Prohibited uses</h2>
        </div>
        <ul className="mt-3 grid gap-2 text-[11px] leading-relaxed text-slate-400 sm:grid-cols-2">
          {[
            "Automatic penalties, grade changes or disqualification",
            "Emotion, stress, honesty or intent scoring of any kind",
            "Facial recognition or matching candidates to identities",
            "Covert recording where participants were not informed",
            "Publishing flagged snapshots without consent and review",
            "Using flag colour as proof in a disciplinary hearing",
          ].map((item) => (
            <li key={item} className="flex gap-2">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-rose-400" />
              {item}
            </li>
          ))}
        </ul>
      </Panel>

      <div>
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-cyan-300" />
          <h2 className="text-lg font-semibold text-slate-50">How to improve accuracy</h2>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ACCURACY.map((item) => (
            <Panel key={item.title} className="p-4">
              <item.icon className="h-4 w-4 text-cyan-300" />
              <p className="mt-2.5 text-xs font-semibold text-slate-100">{item.title}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{item.body}</p>
            </Panel>
          ))}
        </div>
      </div>

      <Panel className="p-4">
        <p className="text-[11px] leading-relaxed text-slate-400">
          <span className="font-semibold text-slate-200">Consent &amp; disclosure.</span> Inform
          candidates that automated monitoring is in use, what signals are recorded, who reviews them
          and how long data is kept. Data stays on the local machine by default; any session can be
          deleted from the dashboard or review console. The optional Claude second opinion sends a
          single snapshot to Anthropic only when a reviewer requests it and an API key is configured.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            href="/settings"
            className="inline-flex h-8 items-center rounded-md border border-white/12 px-3 text-[11px] text-slate-300 hover:border-cyan-400/40"
          >
            Review privacy settings
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex h-8 items-center rounded-md border border-cyan-400/30 bg-cyan-400/10 px-3 text-[11px] text-cyan-200"
          >
            Back to dashboard
          </Link>
        </div>
      </Panel>
    </div>
  );
}
