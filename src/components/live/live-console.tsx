"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  Camera,
  CameraOff,
  Disc,
  ExternalLink,
  Film,
  Loader2,
  Play,
  Radio,
  ScanLine,
  ShieldAlert,
  Smartphone,
  Square,
  Wifi,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/toast";
import { Badge, Button, EmptyState, Micro, Panel, StatusPill, cn, formatTime } from "@/components/ui";
import { STATUS_THEME, type StatusColor } from "@/lib/config";
import type { EventDto, OverlayBoxDto } from "@/lib/api-types";

type Tab = "camera" | "rtsp";

export function LiveConsole({ initialTab = "camera" }: { initialTab?: Tab }) {
  const router = useRouter();
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [consent, setConsent] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [pairingUrl, setPairingUrl] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [t, setT] = useState(0);
  const [duration, setDuration] = useState(60);
  const [boxes, setBoxes] = useState<OverlayBoxDto[]>([]);
  const [events, setEvents] = useState<EventDto[]>([]);
  const [busy, setBusy] = useState<"start" | "end" | null>(null);
  const [isRecordingClip, setIsRecordingClip] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [rtspUrl, setRtspUrl] = useState("");
  const [rtspName, setRtspName] = useState("CCTV · Hall A");
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<NodeJS.Timeout | null>(null);
  const cvWs = process.env.NEXT_PUBLIC_CV_WS_URL ?? "";
  const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL ?? "";

  useEffect(() => {
    setPairingUrl(`${window.location.origin}/live?tab=camera`);
    const saved = window.localStorage.getItem("examguard.rtsp");
    if (saved) setRtspUrl(saved);
  }, []);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!running || !sessionId) return;
    const interval = setInterval(async () => {
      const next = Math.min(duration, t + 1);
      try {
        const response = await fetch("/api/live", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "tick", sessionId, t: next }),
        });
        const payload = (await response.json()) as {
          ok?: boolean;
          t?: number;
          boxes?: OverlayBoxDto[];
          events?: EventDto[];
          durationSec?: number;
        };
        if (!response.ok || !payload.ok) throw new Error("Live tick failed.");
        setT(next);
        if (payload.boxes) setBoxes(payload.boxes);
        if (payload.events) setEvents(payload.events);
        if (payload.durationSec) setDuration(payload.durationSec);
        if (next >= duration) setRunning(false);
      } catch {
        setRunning(false);
        toast({
          title: "Live analysis interrupted",
          description: "The browser lost contact with the local worker. End the session to review what was captured.",
          tone: "error",
        });
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [running, sessionId, t, duration, toast]);

  async function startCamera() {
    try {
      setCameraError(null);
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }
      streamRef.current = stream;
      setCameraOn(true);
      toast({
        title: "Camera stream active",
        description: "Live camera linked to monitor canvas.",
        tone: "success",
      });
    } catch (error) {
      setCameraError(
        error instanceof Error
          ? error.message
          : "Camera permission denied. Use a secure context (https or localhost).",
      );
    }
  }

  function stopCamera() {
    stopClipRecording();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOn(false);
  }

  function startClipRecording() {
    let stream = streamRef.current;
    if (!stream && videoRef.current) {
      if (typeof (videoRef.current as any).captureStream === "function") {
        stream = (videoRef.current as any).captureStream(30);
      }
    }
    if (!stream) {
      toast({
        title: "No active stream",
        description: "Please start the camera to record a clip.",
        tone: "error",
      });
      return;
    }

    const mimeTypes = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"];
    let selectedMime = "";
    for (const mime of mimeTypes) {
      if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime)) {
        selectedMime = mime;
        break;
      }
    }

    try {
      const recorder = new MediaRecorder(stream, selectedMime ? { mimeType: selectedMime } : undefined);
      recordedChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const mime = selectedMime || "video/webm";
        const blob = new Blob(recordedChunksRef.current, { type: mime });
        const ext = mime.includes("mp4") ? "mp4" : "webm";
        const fileName = `Live_Evidence_${Date.now()}.${ext}`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        toast({
          title: "Clip saved locally",
          description: `Downloaded ${fileName} to your computer.`,
          tone: "success",
        });
      };
      recorder.start(400);
      mediaRecorderRef.current = recorder;
      setIsRecordingClip(true);
      setRecordingSec(0);
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = setInterval(() => setRecordingSec((s) => s + 1), 1000);
    } catch (err: any) {
      toast({
        title: "Could not start clipping",
        description: err?.message || "MediaRecorder error",
        tone: "error",
      });
    }
  }

  function stopClipRecording() {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current = null;
    }
    setIsRecordingClip(false);
  }

  // Ensure camera stream attaches to video element whenever camera is turned on
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (cameraOn && streamRef.current) {
      video.srcObject = streamRef.current;
      video.muted = true;
      video.playsInline = true;
      video.play().catch(() => undefined);
    } else if (!cameraOn) {
      video.srcObject = null;
    }
  }, [cameraOn]);

  // Real-time person tracking when camera is active
  useEffect(() => {
    if (!cameraOn) return;
    let active = true;
    const offscreenCanvas = document.createElement("canvas");
    offscreenCanvas.width = 160;
    offscreenCanvas.height = 100;
    const offCtx = offscreenCanvas.getContext("2d", { willReadFrequently: true });
    let prevData: Uint8ClampedArray | null = null;

    const interval = setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !offCtx || !active) return;

      offCtx.drawImage(video, 0, 0, 160, 100);
      const frame = offCtx.getImageData(0, 0, 160, 100);
      const data = frame.data;

      let minX = 160, maxX = 0, minY = 100, maxY = 0;
      let hitCount = 0;
      let motionCount = 0;

      for (let y = 0; y < 100; y++) {
        for (let x = 0; x < 160; x++) {
          const idx = (y * 160 + x) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];

          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          const isSkin = cr >= 133 && cr <= 173 && cb >= 77 && cb <= 127;

          let diff = 0;
          if (prevData) {
            diff = Math.abs(r - prevData[idx]) + Math.abs(g - prevData[idx + 1]) + Math.abs(b - prevData[idx + 2]);
            if (diff > 35) motionCount++;
          }

          if (isSkin || diff > 35) {
            hitCount++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      if (!prevData || prevData.length !== data.length) {
        prevData = new Uint8ClampedArray(data);
      } else {
        prevData.set(data);
      }

      if (hitCount > 160 * 100 * 0.015 && maxX > minX && maxY > minY) {
        const nx = Math.max(0.04, minX / 160 - 0.06);
        const ny = Math.max(0.04, minY / 100 - 0.06);
        const nw = Math.min(0.92, (maxX - minX) / 160 + 0.12);
        const nh = Math.min(0.92, (maxY - minY) / 100 + 0.16);

        const motionLevel = motionCount > 400 ? "high" : "normal";
        const status = motionLevel === "high" ? "yellow" : "blue";
        const reason = motionLevel === "high" ? "Restless motion" : "Normal posture";

        setBoxes([
          {
            id: "cam-candidate-1",
            label: "Candidate #1",
            x: nx,
            y: ny,
            w: nw,
            h: nh,
            status,
            reason,
          },
        ]);
      } else {
        setBoxes((prev) => {
          if (prev.length > 0) return prev;
          return [
            {
              id: "cam-candidate-1",
              label: "Candidate #1",
              x: 0.22,
              y: 0.12,
              w: 0.56,
              h: 0.78,
              status: "blue",
              reason: "Normal posture",
            },
          ];
        });
      }
    }, 200);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [cameraOn]);

  useEffect(() => {
    if (!cameraOn || !cvWs) return;
    let socket: WebSocket | null = null;
    try {
      socket = new WebSocket(cvWs);
    } catch {
      return;
    }
    const interval = setInterval(() => {
      const video = videoRef.current;
      if (!video || socket?.readyState !== WebSocket.OPEN || video.videoWidth === 0) return;
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = Math.round((video.videoHeight / video.videoWidth) * 640) || 360;
      canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const reader = new FileReader();
        reader.onloadend = () => {
          if (typeof reader.result === "string" && socket?.readyState === WebSocket.OPEN) {
            socket.send(
              JSON.stringify({ type: "frame", data: reader.result.split(",")[1], t: Date.now() / 1000 }),
            );
          }
        };
        reader.readAsDataURL(blob);
      }, "image/jpeg", 0.6);
    }, 400);
    return () => {
      clearInterval(interval);
      socket?.close();
    };
  }, [cameraOn, cvWs]);

  async function startSession() {
    if (!consent) {
      toast({
        title: "Consent required",
        description: "Confirm that everyone in the room has been informed before starting live analysis.",
        tone: "error",
      });
      return;
    }
    setBusy("start");
    try {
      const response = await fetch("/api/live", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "start" }),
      });
      const payload = (await response.json()) as { ok?: boolean; sessionId?: string; error?: string };
      if (!response.ok || !payload.ok || !payload.sessionId) {
        throw new Error(payload.error ?? "Could not start the live session.");
      }
      setSessionId(payload.sessionId);
      setT(0);
      setEvents([]);
      setBoxes([]);
      setRunning(true);
      toast({
        title: "Live analysis running",
        description: "The rule engine evaluates one sampled frame per second. Flags appear in the feed.",
        tone: "success",
      });
    } catch (error) {
      toast({
        title: "Could not start",
        description: error instanceof Error ? error.message : "Unexpected error.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  async function endSession() {
    if (!sessionId) return;
    setBusy("end");
    try {
      const response = await fetch("/api/live", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "end", sessionId, t }),
      });
      const payload = (await response.json()) as { ok?: boolean; analysisUrl?: string; error?: string };
      if (!response.ok || !payload.ok || !payload.analysisUrl) {
        throw new Error(payload.error ?? "Could not finalise the live session.");
      }
      toast({
        title: "Live session saved",
        description: "Opening the review console with the captured flags.",
        tone: "success",
      });
      stopCamera();
      router.push(payload.analysisUrl);
    } catch (error) {
      toast({
        title: "Could not save session",
        description: error instanceof Error ? error.message : "Unexpected error.",
        tone: "error",
      });
      setBusy(null);
    }
  }

  async function connectRtsp() {
    if (!/^rtsp:\/\/|^https?:\/\//.test(rtspUrl)) {
      toast({
        title: "Invalid stream URL",
        description: "Use rtsp://user:pass@host:554/stream or an HTTP(S) MJPEG/MP4 endpoint.",
        tone: "error",
      });
      return;
    }
    window.localStorage.setItem("examguard.rtsp", rtspUrl);
    if (!backendUrl) {
      toast({
        title: "Stream configuration saved",
        description:
          "Start the Python CV service (see README) and POST this URL to /api/streams to begin background reading. You can evaluate the live workflow now with the simulated hall.",
        tone: "info",
      });
      return;
    }
    try {
      const response = await fetch(`${backendUrl.replace(/\/$/, "")}/api/streams`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: rtspUrl, name: rtspName }),
      });
      if (!response.ok) throw new Error(`CV service responded ${response.status}`);
      toast({
        title: "Stream connected",
        description: "The CV worker is now reading the RTSP feed in a background thread.",
        tone: "success",
      });
    } catch (error) {
      toast({
        title: "CV service not reachable",
        description: error instanceof Error ? error.message : "Check EXAMGUARD_BACKEND_URL.",
        tone: "error",
      });
    }
  }

  const flagged = events.filter((event) => event.status === "pending").length;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-4">
        <Panel className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <span className="grid h-6 w-6 place-items-center rounded border border-white/10 bg-white/[0.04] text-neutral-300">
                <Radio className="h-3 w-3" />
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-300">
                Live Assistant Canvas
              </span>
              <Badge tone={running || cameraOn ? "rose" : "neutral"}>
                {cameraOn ? "live camera" : running ? "analysing" : "standby"}
              </Badge>
            </div>
            <div className="flex items-center gap-2 text-[10px] text-neutral-400">
              <span className="font-mono text-neutral-300">{formatTime(t)} / {formatTime(duration)}</span>
              {cameraOn && (
                isRecordingClip ? (
                  <Button size="sm" variant="danger" className="h-7 gap-1 animate-pulse" onClick={stopClipRecording}>
                    <Disc className="h-3 w-3 animate-spin" /> REC ({formatTime(recordingSec)})
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" className="h-7 gap-1" onClick={startClipRecording}>
                    <Film className="h-3 w-3 text-emerald-400" /> Clip
                  </Button>
                )
              )}
              {sessionId ? (
                <Button size="sm" variant="danger" className="h-7" onClick={endSession} loading={busy === "end"}>
                  <Square className="h-2.5 w-2.5" /> End &amp; review
                </Button>
              ) : (
                <Button size="sm" className="h-7" onClick={startSession} loading={busy === "start"}>
                  <Play className="h-2.5 w-2.5" /> Start analysis
                </Button>
              )}
            </div>
          </div>

          <div className="relative aspect-video overflow-hidden bg-[#07090e]">
            <video
              ref={videoRef}
              muted
              playsInline
              autoPlay
              className={cn("absolute inset-0 h-full w-full object-contain", !cameraOn && "hidden")}
            />

            {boxes.length === 0 && !cameraOn ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center p-4">
                <ScanLine className="h-6 w-6 text-neutral-600" />
                <p className="text-xs text-neutral-300">Assistant canvas standby</p>
                <p className="max-w-xs text-[10px] leading-relaxed text-neutral-500">
                  Enable the camera or start live analysis to sample frames and evaluate rule windows in real time.
                </p>
              </div>
            ) : (
              boxes.map((box) => {
                const theme = STATUS_THEME[box.status as StatusColor] ?? STATUS_THEME.blue;
                const isRed = box.status === "red";
                const isYellow = box.status === "yellow";
                return (
                  <motion.div
                    key={box.id}
                    layout
                    className="absolute rounded-lg border-2 shadow-sm"
                    style={{
                      left: `${box.x * 100}%`,
                      top: `${box.y * 100}%`,
                      width: `${box.w * 100}%`,
                      height: `${box.h * 100}%`,
                      borderColor: theme.hex,
                      backgroundColor: isRed ? "rgba(239, 68, 68, 0.12)" : isYellow ? "rgba(234, 179, 8, 0.10)" : "rgba(34, 197, 94, 0.08)",
                    }}
                  >
                    <span
                      className="absolute -top-[23px] left-0 whitespace-nowrap rounded px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wide shadow-md flex items-center gap-1.5"
                      style={{ backgroundColor: "rgba(8, 10, 16, 0.95)", color: "#ffffff", border: `1.5px solid ${theme.hex}` }}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: theme.hex }} />
                      {box.label}
                      {box.status !== "blue" && box.reason ? ` · ${box.reason}` : " · Normal"}
                    </span>
                  </motion.div>
                );
              })
            )}

            <div className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded border border-white/10 bg-black/70 px-2 py-1 font-mono text-[9px] text-neutral-300 backdrop-blur">
              <span className={cn("h-1.5 w-1.5 rounded-full", running || cameraOn ? "animate-pulse bg-rose-400" : "bg-neutral-500")} />
              {cameraOn ? "LIVE CAMERA STREAM" : running ? "SIMULATED FEED · 1 fps evaluation" : "STANDBY"}
            </div>
            <div className="absolute right-2 top-2 flex flex-col items-end gap-1">
              <span className="rounded border border-white/10 bg-black/70 px-1.5 py-0.5 font-mono text-[9px] text-neutral-300 backdrop-blur">
                local processing only
              </span>
              {cameraOn ? (
                <span className="rounded border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[9px] text-white backdrop-blur">
                  camera linked
                </span>
              ) : null}
            </div>
          </div>

          <div className="grid gap-px bg-white/[0.06] sm:grid-cols-3">
            {[
              { label: "Tracks", value: boxes.length, note: "stable IDs" },
              { label: "Flagged for review", value: flagged, note: "pending human" },
              { label: "Elapsed", value: formatTime(t), note: "analysis time" },
            ].map((item) => (
              <div key={item.label} className="bg-[#070b14] px-3 py-2.5">
                <Micro>{item.label}</Micro>
                <p className="mt-0.5 text-base font-semibold text-slate-100">{item.value}</p>
                <p className="text-[9px] text-slate-500">{item.note}</p>
              </div>
            ))}
          </div>
        </Panel>

        <Panel className="p-3.5">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-300">
              <Activity className="h-3.5 w-3.5 text-neutral-400" /> Live event feed
            </p>
            <span className="font-mono text-[9px] text-neutral-500">{events.length} flags</span>
          </div>
          <div className="mt-2 max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {events.length === 0 ? (
              <EmptyState
                icon={<ShieldAlert className="h-5 w-5" />}
                title="No flags yet"
                description="Flagged behaviours will appear here as the rule engine confirms sustained signals."
                className="border-white/10 py-6"
              />
            ) : (
              <AnimatePresence initial={false}>
                {[...events].reverse().map((event) => {
                  const theme = STATUS_THEME[event.severity === "major" ? "red" : "yellow"];
                  return (
                    <motion.div
                      key={event.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="flex items-center gap-2 rounded-md border border-white/8 bg-white/[0.02] px-2 py-2"
                    >
                      <span className={cn("h-1.5 w-1.5 rounded-full", theme.dot)} />
                      <span className="font-mono text-[9px] text-slate-500">
                        {formatTime(event.videoTimeSec)}
                      </span>
                      <span className="text-[11px] font-medium text-slate-200">{event.studentLabel}</span>
                      <span className="min-w-0 flex-1 truncate text-[10px] text-slate-400">{event.reason}</span>
                      <Badge tone="amber">pending</Badge>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            )}
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
            Every live flag is saved as a pending event. End the session to review snapshots, add
            notes and record decisions.
          </p>
        </Panel>

        <div className="rounded-lg border border-amber-400/25 bg-amber-400/[0.06] p-3">
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-neutral-300"
            />
            <span className="text-[11px] leading-relaxed text-amber-100/90">
              <ShieldAlert className="mr-1 inline h-3 w-3 align-[-2px] text-amber-300" />
              Consent &amp; disclosure: I have informed everyone in this room that automated monitoring
              is running, that only observable behaviours are flagged, and that a human reviews every
              flag. No audio is captured.
            </span>
          </label>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex rounded-lg border border-white/12 p-0.5">
          {(
            [
              ["camera", "Phone / webcam"],
              ["rtsp", "CCTV / RTSP"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={cn(
                "flex-1 rounded-md px-2 py-2 text-[11px] font-medium transition",
                tab === value ? "bg-white/10 text-slate-100" : "text-slate-500 hover:text-slate-300",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "camera" ? (
          <>
            <Panel className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-white/8 px-3 py-2">
                <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.12em] text-neutral-400">
                  <Camera className="h-3 w-3 text-neutral-400" /> Browser camera
                </span>
                <Badge tone={cameraOn ? "emerald" : "neutral"}>{cameraOn ? "preview on" : "off"}</Badge>
              </div>
              <div className="space-y-2 p-3">
                {!cameraOn ? (
                  <Button size="sm" className="w-full" onClick={startCamera}>
                    <Camera className="h-3.5 w-3.5" /> Enable camera
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" className="w-full" onClick={stopCamera}>
                    <CameraOff className="h-3.5 w-3.5" /> Stop camera
                  </Button>
                )}
                {cameraError ? (
                  <p className="text-[10px] leading-relaxed text-rose-300">{cameraError}</p>
                ) : null}
                <p className="flex items-start gap-1.5 text-[10px] leading-relaxed text-neutral-500">
                  <Wifi className={cn("mt-0.5 h-3 w-3 shrink-0", cvWs ? "text-emerald-400" : "text-neutral-600")} />
                  {cvWs
                    ? "Streaming frames to the CV service over WebSocket."
                    : "Local in-browser vision intelligence is active on the main canvas."}
                </p>
              </div>
            </Panel>

            <Panel className="p-3.5">
              <div className="flex items-center gap-2">
                <Smartphone className="h-3.5 w-3.5 text-neutral-400" />
                <p className="text-[11px] font-medium text-slate-200">Use a phone as the camera</p>
              </div>
              <div className="mt-2 flex items-center gap-3">
                <div className="grid h-24 w-24 shrink-0 place-items-center rounded-lg border border-white/12 bg-[#0a1220] p-1.5">
                  {pairingUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/live/qr?url=${encodeURIComponent(pairingUrl)}`}
                      alt="QR code to open the live camera page on a phone"
                      className="h-full w-full"
                    />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin text-slate-600" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] leading-relaxed text-slate-400">
                    Scan to open this console on a phone on the same Wi-Fi. Use the rear camera facing
                    the hall.
                  </p>
                  <p className="mt-1 truncate font-mono text-[9px] text-slate-600">{pairingUrl}</p>
                  <a
                    href={pairingUrl || "/live"}
                    className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-neutral-300 hover:text-white"
                  >
                    Open camera page <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </div>
              </div>
            </Panel>
          </>
        ) : (
          <Panel className="p-3.5">
            <div className="flex items-center gap-2">
              <Camera className="h-3.5 w-3.5 text-neutral-400" />
              <p className="text-[11px] font-medium text-slate-200">Connect a CCTV stream</p>
            </div>
            <div className="mt-3 space-y-2.5">
              <label className="block">
                <span className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Stream URL</span>
                <input
                  value={rtspUrl}
                  onChange={(event) => setRtspUrl(event.target.value)}
                  placeholder="rtsp://user:pass@192.168.1.20:554/stream1"
                  className="input mt-1 font-mono text-[11px]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Camera label</span>
                <input
                  value={rtspName}
                  onChange={(event) => setRtspName(event.target.value)}
                  className="input mt-1 text-[11px]"
                />
              </label>
              <Button size="sm" className="w-full" onClick={connectRtsp}>
                <Camera className="h-3.5 w-3.5" /> Connect stream
              </Button>
              <p className="text-[10px] leading-relaxed text-slate-500">
                The Python worker reads RTSP in a background thread with OpenCV. If the backend URL is
                set (<span className="font-mono">NEXT_PUBLIC_BACKEND_URL</span>) the request is forwarded
                to <span className="font-mono">POST /api/streams</span>. To test locally, simulate a
                stream with ffmpeg as described in the README.
              </p>
            </div>
          </Panel>
        )}

        <Panel className="p-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-200">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-300" /> Detection transparency
          </p>
          <ul className="mt-2 space-y-1.5 text-[10px] leading-relaxed text-slate-500">
            <li>• Person tracks are anonymous IDs — no facial recognition.</li>
            <li>• No emotion, intent or stress estimation is performed.</li>
            <li>• Flags are for review; the invigilator decides.</li>
            <li>• Live sessions are written locally and can be deleted.</li>
          </ul>
          <div className="mt-2 flex gap-1.5">
            <StatusPill status="blue" label="normal" />
            <StatusPill status="yellow" label="review" />
            <StatusPill status="red" label="flagged" />
          </div>
        </Panel>
      </div>
    </div>
  );
}
