"use client";

import { motion } from "framer-motion";
import {
  CheckCircle2,
  FileVideo,
  Info,
  ShieldAlert,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { TryDemoButton } from "@/components/demo-button";
import { useToast } from "@/components/toast";
import { Badge, Button, Field, Micro, Panel, Progress } from "@/components/ui";

const ACCEPTED = [".mp4", ".avi", ".mov", ".mkv", ".webm"];

async function probeVideo(file: File): Promise<{ durationSec: number; poster: string | null }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    let settled = false;
    const finish = (durationSec: number, poster: string | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve({ durationSec, poster });
    };
    const timeout = setTimeout(() => finish(90, null), 6000);
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 90;
      video.currentTime = Math.min(duration * 0.15, 5);
    };
    video.onseeked = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 960;
        canvas.height = Math.round((video.videoHeight / (video.videoWidth || 16)) * 960) || 540;
        const context = canvas.getContext("2d");
        context?.drawImage(video, 0, 0, canvas.width, canvas.height);
        const poster = canvas.toDataURL("image/jpeg", 0.72);
        clearTimeout(timeout);
        finish(Number.isFinite(video.duration) ? video.duration : 90, poster);
      } catch {
        clearTimeout(timeout);
        finish(Number.isFinite(video.duration) ? video.duration : 90, null);
      }
    };
    video.onerror = () => {
      clearTimeout(timeout);
      finish(90, null);
    };
  });
}

export function UploadForm() {
  const router = useRouter();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [consent, setConsent] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("");

  function chooseFile(next: File | null) {
    if (!next) return;
    const extension = `.${next.name.split(".").pop()?.toLowerCase() ?? ""}`;
    if (!ACCEPTED.includes(extension)) {
      toast({
        title: "Unsupported file type",
        description: "Use MP4, AVI, MOV, MKV or WebM so the frame reader can decode it.",
        tone: "error",
      });
      return;
    }
    setFile(next);
    if (!title) setTitle(`Upload · ${next.name.replace(/\.[^.]+$/, "")}`);
  }

  async function submit() {
    if (!file || !consent) return;
    setUploading(true);
    setProgress(2);
    setStage("Reading video metadata and capturing a poster frame…");
    try {
      const probe = await probeVideo(file);
      setStage("Uploading to the local analysis worker…");
      setProgress(12);
      const form = new FormData();
      form.set("video", file);
      form.set("title", title || `Upload · ${file.name}`);
      form.set("durationSec", String(Math.max(10, probe.durationSec)));
      if (probe.poster) form.set("poster", probe.poster);

      const sessionId = await new Promise<string>((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("POST", "/api/sessions");
        request.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            setProgress(12 + Math.round((event.loaded / event.total) * 68));
          }
        };
        request.onload = () => {
          try {
            const payload = JSON.parse(request.responseText) as {
              ok?: boolean;
              sessionId?: string;
              error?: string;
            };
            if (request.status >= 200 && request.status < 300 && payload.sessionId) {
              resolve(payload.sessionId);
            } else {
              reject(new Error(payload.error ?? "Upload failed."));
            }
          } catch {
            reject(new Error("Upload returned an unexpected response."));
          }
        };
        request.onerror = () => reject(new Error("Network error during upload."));
        request.send(form);
      });

      setProgress(92);
      setStage("Queuing detection pipeline (person → track → head pose → rules)…");
      toast({
        title: "Recording uploaded",
        description: "The detection worker is running. Progress is shown on the analysis page.",
        tone: "success",
      });
      router.push(`/analysis/${sessionId}`);
    } catch (error) {
      toast({
        title: "Upload failed",
        description: error instanceof Error ? error.message : "Unexpected error.",
        tone: "error",
      });
      setUploading(false);
      setProgress(0);
      setStage("");
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Panel className="p-5">
        <div className="flex items-center justify-between">
          <div>
            <Micro>Source 01 · most reliable</Micro>
            <h2 className="mt-1.5 text-lg font-semibold text-slate-50">Upload an exam recording</h2>
          </div>
          <Badge tone="neutral">MP4 · AVI · MOV · WebM</Badge>
        </div>

        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            chooseFile(event.dataTransfer.files?.[0] ?? null);
          }}
          className={`mt-4 flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-10 text-center transition ${
            dragging ? "border-white/50 bg-white/[0.05]" : "border-white/12 bg-white/[0.015]"
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="video/mp4,video/avi,video/quicktime,video/webm,video/x-matroska"
            className="hidden"
            onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
          />
          {file ? (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="w-full">
              <FileVideo className="mx-auto h-7 w-7 text-neutral-300" />
              <p className="mt-2 truncate text-sm font-medium text-slate-100">{file.name}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {(file.size / (1024 * 1024)).toFixed(1)} MB · frame sampling handled locally
              </p>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="mt-3 text-[11px] text-neutral-300 underline-offset-2 hover:underline"
              >
                Choose a different file
              </button>
            </motion.div>
          ) : (
            <>
              <UploadCloud className="h-7 w-7 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-200">
                Drop a video here, or choose a file
              </p>
              <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">
                From a fixed wide camera works best. Files stay on this machine; the worker samples
                frames at the configured FPS and never uploads footage anywhere.
              </p>
              <Button variant="secondary" size="sm" className="mt-3" onClick={() => inputRef.current?.click()}>
                Browse files
              </Button>
            </>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="Session title">
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value.slice(0, 120))}
              placeholder="e.g. Mathematics Paper 2 — Hall A"
              className="input"
            />
          </Field>
          <div className="rounded-lg border border-white/10 bg-black/20 p-2.5">
            <Micro>Pipeline</Micro>
            <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
              Person detection → ByteTrack IDs → head pose → phone/paper association → sliding-window
              rules → reviewer queue.
            </p>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-amber-400/25 bg-amber-400/[0.06] p-3">
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-neutral-300"
            />
            <span className="text-[11px] leading-relaxed text-amber-100/90">
              <ShieldAlert className="mr-1 inline h-3 w-3 align-[-2px] text-amber-300" />
              I confirm that candidates and invigilators have been informed that automated monitoring
              is in use, and that flags are reviewed by a human before any action. I will not use this
              tool as the sole basis for disciplinary measures.
            </span>
          </label>
        </div>

        {uploading ? (
          <div className="mt-4 space-y-2 rounded-lg border border-white/15 bg-white/[0.04] p-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-neutral-200">{stage}</span>
              <span className="font-mono text-neutral-300">{progress}%</span>
            </div>
            <Progress value={progress} />
            <p className="text-[10px] text-slate-500">
              Frame analysis continues in the background worker. The analysis page shows live
              progress.
            </p>
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button onClick={submit} disabled={!file || !consent} loading={uploading}>
            <UploadCloud className="h-4 w-4" /> Start analysis
          </Button>
          <TryDemoButton variant="secondary" size="md">
            No file? Use demo
          </TryDemoButton>
        </div>
      </Panel>

      <div className="space-y-3">
        <Panel className="p-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <p className="text-xs font-semibold text-slate-100">Consent &amp; disclosure</p>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
            Only process footage you are authorised to use. Inform everyone visible in frame about
            automated monitoring, the signals recorded (head angle, seat occupancy, object presence)
            and who reviews the output.
          </p>
        </Panel>
        <Panel className="p-4">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 text-neutral-400" />
            <p className="text-xs font-semibold text-slate-100">What happens next</p>
          </div>
          <ol className="mt-2 space-y-2">
            {[
              "Upload stores the file locally and creates a session.",
              "The worker samples frames at the configured FPS (default 5).",
              "Flags enter the reviewer queue with snapshots and timestamps.",
              "You confirm or dismiss each flag; the report uses your decisions.",
            ].map((item, index) => (
              <li key={item} className="flex gap-2 text-[11px] leading-relaxed text-slate-400">
                <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full border border-white/20 font-mono text-[8px] text-neutral-300">
                  {index + 1}
                </span>
                {item}
              </li>
            ))}
          </ol>
        </Panel>
        <Panel className="p-4">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <p className="text-xs font-semibold text-slate-100">Privacy toggles</p>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
            Faces are blurred in snapshots and exports by default. Adjust this and
            &quot;save only flagged clips&quot; in Settings. Delete any session, including its files,
            in one click from the dashboard.
          </p>
        </Panel>
      </div>
    </div>
  );
}
