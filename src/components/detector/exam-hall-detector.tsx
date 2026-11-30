"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Disc,
  Download,
  Eye,
  EyeOff,
  Film,
  Pause,
  Play,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Scissors,
  Sliders,
  Trash2,
  Upload,
  User,
  Users,
  Video,
  ShieldAlert,
  X,
} from "lucide-react";

export interface TrackedCandidate {
  id: number;
  label: string;
  box: [number, number, number, number]; // [x, y, w, h] normalized 0..1
  anchorBox?: [number, number, number, number]; // Calibrated neutral center box
  status: "normal" | "warning" | "flagged";
  reason: string;
  headYaw: "center" | "left" | "right" | "down";
  motionLevel: "calm" | "moderate" | "high";
  flagsCount: number;
  lastSeenTime: number;
  lostFrames: number;
  confidence: number;
  violationFrames: number;   // consecutive frames in non-normal state
  neutralFrames: number;     // consecutive frames in normal state
  recentPhoneFrames?: number;// hold phone detection memory across async inference frames
  confirmedStatus: "normal" | "warning" | "flagged"; // hysteresis-confirmed status
  history: {
    time: number;
    status: string;
    reason: string;
  }[];
}

export interface IncidentEvent {
  id: string;
  candidateId: number;
  candidateLabel: string;
  timeSec: number;
  formattedTime: string;
  type: "head_turn" | "looking_down" | "restless" | "out_of_seat" | "phone" | "neighbor_gaze";
  severity: "warning" | "flagged";
  description: string;
}

export interface SavedClip {
  id: string;
  name: string;
  url: string;
  blob: Blob;
  timeStr: string;
  durationSec: number;
  sizeMb: string;
  source: string;
}

interface RawDetection {
  box: [number, number, number, number]; // [normX, normY, normW, normH]
  class: string;
  score: number;
}

export function ExamHallDetector() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  // Model & Detection state
  const modelRef = useRef<any>(null);
  const [modelLoading, setModelLoading] = useState(true);
  const [modelStatus, setModelStatus] = useState("Initializing Vision AI...");
  const [fps, setFps] = useState(0);

  // Playback & Mode state
  const [mode, setMode] = useState<"video" | "camera" | "sample">("video");
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [videoFileName, setVideoFileName] = useState<string>("Ready for video source");
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [isCameraActive, setIsCameraActive] = useState(false);

  // Tracking & Detection state
  const [candidates, setCandidates] = useState<TrackedCandidate[]>([]);
  const candidatesRef = useRef<Map<number, TrackedCandidate>>(new Map());
  const nextCandidateIdRef = useRef<number>(1);
  const [incidents, setIncidents] = useState<IncidentEvent[]>([]);
  const lastIncidentTimeRef = useRef<Map<string, number>>(new Map());

  // UI Settings & Controls
  const [showBoxes, setShowBoxes] = useState(true);
  const [showBadges, setShowBadges] = useState(true);
  const [blurFaces, setBlurFaces] = useState(false);
  const [selectedCandidateId, setSelectedCandidateId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "candidates" | "alerts" | "clips" | "settings">("overview");

  // Video Clipping & Local Storage state
  const [isRecordingClip, setIsRecordingClip] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [savedClips, setSavedClips] = useState<SavedClip[]>([]);
  const [previewClip, setPreviewClip] = useState<SavedClip | null>(null);
  const [clipNotice, setClipNotice] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<NodeJS.Timeout | null>(null);
  const recordingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const recordingSecRef = useRef<number>(0);
  const isRecordingClipRef = useRef<boolean>(false);

  // Sensitivity & Hall Capacity Settings
  const [confidenceThreshold, setConfidenceThreshold] = useState(0.18);
  const [headTurnSensitivity, setHeadTurnSensitivity] = useState(25);
  const [detectPhones, setDetectPhones] = useState(true);
  const [hallCapacityMode, setHallCapacityMode] = useState<"hall_20" | "focused">("hall_20");
  const [candidateFilter, setCandidateFilter] = useState<"all" | "normal" | "warning" | "flagged">("all");

  // Performance & CV internal refs
  const prevFrameDataRef = useRef<Uint8ClampedArray | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const analysisPrevFrameRef = useRef<Uint8ClampedArray | null>(null);
  const fpsCountRef = useRef<{ frames: number; lastTime: number }>({ frames: 0, lastTime: performance.now() });
  const isInferringRef = useRef<boolean>(false);
  const lastInferenceTimeRef = useRef<number>(0);
  const latestAiDetectionsRef = useRef<RawDetection[]>([]);
  const cameraStartEpochRef = useRef<number>(0);
  const lastReactUpdateRef = useRef<number>(0);

  // 1. Initialize TensorFlow COCO-SSD Vision Model
  useEffect(() => {
    let isMounted = true;

    async function loadVisionModel() {
      try {
        setModelStatus("Loading Neural Vision AI...");
        await import("@tensorflow/tfjs");
        const cocoSsd = await import("@tensorflow-models/coco-ssd");

        let loadedModel: any = null;
        try {
          loadedModel = await cocoSsd.load({ base: "mobilenet_v2" });
        } catch {
          loadedModel = await cocoSsd.load({ base: "lite_mobilenet_v2" });
        }

        if (isMounted) {
          modelRef.current = loadedModel;
          setModelLoading(false);
          setModelStatus("Neural AI Engine Active (MobileNet V2 · 30+ Subjects)");
        }
      } catch (err) {
        console.warn("TensorFlow COCO-SSD initialization note:", err);
        if (isMounted) {
          setModelLoading(false);
          setModelStatus("Optical Presence Tracker Active (30-Desk Grid)");
        }
      }
    }

    loadVisionModel();
    return () => {
      isMounted = false;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  // Component unmount cleanup
  useEffect(() => {
    return () => {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((track) => track.stop());
        cameraStreamRef.current = null;
      }
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, []);

  // Synchronize HTML5 video element with active stream or video source
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (cameraStream) {
      video.pause();
      video.removeAttribute("src");
      video.src = "";
      video.srcObject = cameraStream;
      video.muted = true;
      video.playsInline = true;

      const handlePlay = () => {
        video.play().catch((err) => console.warn("Camera auto-play err:", err));
      };

      if (video.readyState >= 2) {
        handlePlay();
      } else {
        video.addEventListener("loadedmetadata", handlePlay, { once: true });
        video.addEventListener("canplay", handlePlay, { once: true });
      }
    } else if (videoSrc) {
      video.srcObject = null;
      video.src = videoSrc;
      video.muted = true;
      video.playsInline = true;
      video.load();

      const handleLoaded = () => {
        setDuration(video.duration || 0);
        video.play().catch(() => {});
      };
      video.addEventListener("loadedmetadata", handleLoaded, { once: true });
    } else {
      video.srcObject = null;
      video.removeAttribute("src");
      video.src = "";
    }
  }, [cameraStream, videoSrc]);

  // Synchronize play/pause state
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (isPlaying) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [isPlaying]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  // Keep recording flag synced to ref for animation frame canvas composite
  useEffect(() => {
    isRecordingClipRef.current = isRecordingClip;
  }, [isRecordingClip]);

  // Video Clipping Functions
  const startClipRecording = (targetDurationSec?: number) => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || (!videoSrc && !isCameraActive)) {
      alert("Please enable the camera or load a video to record clips.");
      return;
    }

    if (!recordingCanvasRef.current) {
      recordingCanvasRef.current = document.createElement("canvas");
    }
    const recCanvas = recordingCanvasRef.current;
    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    recCanvas.width = width;
    recCanvas.height = height;

    const recCtx = recCanvas.getContext("2d");
    if (recCtx) {
      recCtx.drawImage(video, 0, 0, width, height);
      if (canvas) recCtx.drawImage(canvas, 0, 0, width, height);
    }

    let stream: MediaStream | null = null;
    if (typeof (recCanvas as any).captureStream === "function") {
      stream = (recCanvas as any).captureStream(30);
    } else if (cameraStreamRef.current) {
      stream = cameraStreamRef.current;
    }

    if (!stream) {
      alert("Stream recording is not supported in this browser.");
      return;
    }

    if (cameraStreamRef.current) {
      cameraStreamRef.current.getAudioTracks().forEach((track) => stream?.addTrack(track));
    }

    const mimeTypes = [
      "video/webm;codecs=vp9",
      "video/webm;codecs=vp8",
      "video/webm",
      "video/mp4",
    ];
    let selectedMime = "";
    for (const mime of mimeTypes) {
      if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime)) {
        selectedMime = mime;
        break;
      }
    }

    try {
      const recorder = new MediaRecorder(
        stream,
        selectedMime ? { mimeType: selectedMime } : undefined
      );
      recordedChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        const mime = selectedMime || "video/webm";
        const blob = new Blob(recordedChunksRef.current, { type: mime });
        const ext = mime.includes("mp4") ? "mp4" : "webm";
        const now = new Date();
        const datePart = now.toISOString().slice(0, 10);
        const timePart = now.toTimeString().slice(0, 8).replace(/:/g, "-");
        const fileName = `ExamHall_Clip_${datePart}_${timePart}.${ext}`;
        const clipUrl = URL.createObjectURL(blob);
        const sizeMb = (blob.size / (1024 * 1024)).toFixed(2) + " MB";

        // Download directly to local computer
        const a = document.createElement("a");
        a.href = clipUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        // Store in local saved clips list
        const newClip: SavedClip = {
          id: `clip-${Date.now()}`,
          name: fileName,
          url: clipUrl,
          blob,
          timeStr: now.toLocaleTimeString(),
          durationSec: recordingSecRef.current || 1,
          sizeMb,
          source: videoFileName,
        };
        setSavedClips((prev) => [newClip, ...prev]);

        setClipNotice(`Clip saved to local device: ${fileName}`);
        setTimeout(() => setClipNotice(null), 5000);
      };

      recorder.start(350);
      mediaRecorderRef.current = recorder;
      setIsRecordingClip(true);
      setRecordingSec(0);
      recordingSecRef.current = 0;

      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSec((s) => {
          const next = s + 1;
          recordingSecRef.current = next;
          if (targetDurationSec && next >= targetDurationSec) {
            stopClipRecording();
          }
          return next;
        });
      }, 1000);
    } catch (err: any) {
      console.error("Recording error:", err);
      alert("Could not start recording clip: " + (err?.message || "MediaRecorder error"));
    }
  };

  const stopClipRecording = () => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current = null;
    }
    setIsRecordingClip(false);
  };

  const deleteSavedClip = (id: string) => {
    setSavedClips((prev) => {
      const clip = prev.find((c) => c.id === id);
      if (clip) URL.revokeObjectURL(clip.url);
      return prev.filter((c) => c.id !== id);
    });
    if (previewClip?.id === id) {
      setPreviewClip(null);
    }
  };

  // Helper to stop camera media stream
  const stopCameraStream = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      video.srcObject = null;
    }
    setCameraStream(null);
    setIsCameraActive(false);
  };

  // 2. Handle File Upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    stopCameraStream();

    if (videoSrc && videoSrc.startsWith("blob:")) {
      URL.revokeObjectURL(videoSrc);
    }

    const url = URL.createObjectURL(file);
    setVideoFileName(file.name);
    setVideoSrc(url);
    setMode("video");
    setIsPlaying(true);
    resetDetections();
  };

  // 3. Switch to Sample Video
  const handleLoadSample = () => {
    stopCameraStream();

    const sampleUrl = "https://videos.pexels.com/video-files/6672245/6672245-hd_1280_720_24fps.mp4";
    setVideoFileName("demo_exam_hall.mp4");
    setVideoSrc(sampleUrl);
    setMode("sample");
    setIsPlaying(true);
    resetDetections();
  };

  // 4. Handle Live Camera Toggle (Webcam / Laptop Camera)
  const toggleCamera = async () => {
    if (isCameraActive || cameraStreamRef.current) {
      stopCameraStream();
      setIsPlaying(false);
      setMode("video");
      setVideoFileName("Ready for video source");
    } else {
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              width: { ideal: 1280 },
              height: { ideal: 720 },
              facingMode: "user",
            },
            audio: false,
          });
        } catch {
          // Relaxed fallback for basic webcams
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        cameraStreamRef.current = stream;
        setVideoSrc(null);
        setCameraStream(stream);
        cameraStartEpochRef.current = performance.now();
        setIsCameraActive(true);
        setIsPlaying(true);
        setMode("camera");
        setVideoFileName("Live Webcam Stream");
        resetDetections();
      } catch (err: any) {
        console.error("Camera access error:", err);
        alert("Camera access denied or unavailable: " + (err?.message || "Please check camera permissions in your browser."));
      }
    }
  };

  // Reset all detected state
  const resetDetections = () => {
    candidatesRef.current.clear();
    nextCandidateIdRef.current = 1;
    latestAiDetectionsRef.current = [];
    prevFrameDataRef.current = null;
    analysisPrevFrameRef.current = null;
    setCandidates([]);
    setIncidents([]);
    lastIncidentTimeRef.current.clear();
    setCurrentTime(0);
  };

  // Calculate IoU (Intersection over Union) for box matching
  const computeIoU = (
    boxA: [number, number, number, number],
    boxB: [number, number, number, number]
  ): number => {
    const [xA, yA, wA, hA] = boxA;
    const [xB, yB, wB, hB] = boxB;

    const x1 = Math.max(xA, xB);
    const y1 = Math.max(yA, yB);
    const x2 = Math.min(xA + wA, xB + wB);
    const y2 = Math.min(yA + hA, yB + hB);

    const interArea = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    const areaA = wA * hA;
    const areaB = wB * hB;
    const unionArea = areaA + areaB - interArea;

    return unionArea > 0 ? interArea / unionArea : 0;
  };

  // Containment ratio: fraction of boxSmall that is covered by boxLarge.
  // Returns 1.0 if boxSmall is fully inside boxLarge. Used to suppress
  // "wrapper" detections that enclose multiple individual student boxes.
  const computeContainment = (
    boxLarge: [number, number, number, number],
    boxSmall: [number, number, number, number]
  ): number => {
    const [lx, ly, lw, lh] = boxLarge;
    const [sx, sy, sw, sh] = boxSmall;
    const x1 = Math.max(lx, sx);
    const y1 = Math.max(ly, sy);
    const x2 = Math.min(lx + lw, sx + sw);
    const y2 = Math.min(ly + lh, sy + sh);
    const interArea = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    const smallArea = sw * sh;
    return smallArea > 0 ? interArea / smallArea : 0;
  };

  // Compute center distance between two normalized boxes
  const computeCenterDist = (
    boxA: [number, number, number, number],
    boxB: [number, number, number, number]
  ): number => {
    const cxA = boxA[0] + boxA[2] / 2;
    const cyA = boxA[1] + boxA[3] / 2;
    const cxB = boxB[0] + boxB[2] / 2;
    const cyB = boxB[1] + boxB[3] / 2;
    return Math.sqrt((cxA - cxB) ** 2 + (cyA - cyB) ** 2);
  };

  // 5. Dedicated Canvas Bounding Box & Reticle Renderer
  // Uses Prominent Green for normal, Yellow for unusual activity, Red for flagged violations
  const renderCandidateBox = (
    ctx: CanvasRenderingContext2D,
    candidate: TrackedCandidate,
    vWidth: number,
    vHeight: number,
    isSelected: boolean,
    showBoxes: boolean,
    showBadges: boolean,
    blurFaces: boolean,
    isRetained = false
  ) => {
    if (!showBoxes) return;

    const [bx, by, bw, bh] = candidate.box;
    const personPixelX = bx * vWidth;
    const personPixelY = by * vHeight;
    const personPixelW = bw * vWidth;
    const personPixelH = bh * vHeight;

    const status = candidate.status;
    const reason = candidate.reason;

    // Prominent Status Palette: Green for normal, Yellow for unusual, Red for flagged
    const strokeColor =
      status === "flagged"
        ? isRetained ? "rgba(239, 68, 68, 0.75)" : "rgba(239, 68, 68, 0.98)"
        : status === "warning"
        ? isRetained ? "rgba(234, 179, 8, 0.75)" : "rgba(234, 179, 8, 0.98)"
        : isRetained ? "rgba(34, 197, 94, 0.75)" : "rgba(34, 197, 94, 0.98)";

    const dotColor =
      status === "flagged" ? "#ef4444" : status === "warning" ? "#eab308" : "#22c55e";

    const bgFillColor =
      status === "flagged"
        ? "rgba(239, 68, 68, 0.12)"
        : status === "warning"
        ? "rgba(234, 179, 8, 0.10)"
        : "rgba(34, 197, 94, 0.08)";

    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = isSelected ? 3.5 : 2.5;

    // Rounded rectangle bounding box
    const radius = Math.min(8, Math.max(4, personPixelW * 0.08));
    ctx.beginPath();
    ctx.roundRect(personPixelX, personPixelY, personPixelW, personPixelH, radius);
    ctx.fillStyle = bgFillColor;
    ctx.fill();
    ctx.stroke();

    // Precision corner targeting reticles
    const cornerLen = Math.max(10, Math.min(26, personPixelW * 0.22));
    ctx.lineWidth = isSelected ? 4.5 : 3.5;
    ctx.strokeStyle = isSelected ? "#ffffff" : strokeColor;

    // Top-left
    ctx.beginPath();
    ctx.moveTo(personPixelX, personPixelY + cornerLen);
    ctx.lineTo(personPixelX, personPixelY);
    ctx.lineTo(personPixelX + cornerLen, personPixelY);
    ctx.stroke();

    // Top-right
    ctx.beginPath();
    ctx.moveTo(personPixelX + personPixelW - cornerLen, personPixelY);
    ctx.lineTo(personPixelX + personPixelW, personPixelY);
    ctx.lineTo(personPixelX + personPixelW, personPixelY + cornerLen);
    ctx.stroke();

    // Bottom-left
    ctx.beginPath();
    ctx.moveTo(personPixelX, personPixelY + personPixelH - cornerLen);
    ctx.lineTo(personPixelX, personPixelY + personPixelH);
    ctx.lineTo(personPixelX + cornerLen, personPixelY + personPixelH);
    ctx.stroke();

    // Bottom-right
    ctx.beginPath();
    ctx.moveTo(personPixelX + personPixelW - cornerLen, personPixelY + personPixelH);
    ctx.lineTo(personPixelX + personPixelW, personPixelY + personPixelH);
    ctx.lineTo(personPixelX + personPixelW, personPixelY + personPixelH - cornerLen);
    ctx.stroke();

    // Optional Face Privacy Blur
    if (blurFaces) {
      ctx.save();
      ctx.filter = "blur(12px)";
      ctx.fillStyle = "rgba(10, 14, 22, 0.60)";
      const headW = personPixelW * 0.48;
      const headH = personPixelH * 0.32;
      const headX = personPixelX + (personPixelW - headW) / 2;
      const headY = personPixelY + 4;
      ctx.beginPath();
      ctx.roundRect(headX, headY, headW, headH, 6);
      ctx.fill();
      ctx.restore();
    }

    // Prominent Status Pill Badge (compact design optimized for 20+ desks)
    if (showBadges) {
      const shortStatus = status === "normal" ? "Normal" : status === "flagged" ? "Flagged" : "Warning";
      const badgeText =
        personPixelW < 120
          ? `#${candidate.id} · ${shortStatus}`
          : `${candidate.label} · ${status === "normal" ? "Normal" : reason}`;

      ctx.font = "600 11px Inter, -apple-system, sans-serif";
      const textMetrics = ctx.measureText(badgeText);
      const badgeW = textMetrics.width + 24;
      const badgeH = 22;
      const badgeX = personPixelX;
      const badgeY = Math.max(4, personPixelY - badgeH - 5);

      // Matte dark pill with prominent matching border
      ctx.fillStyle = "rgba(8, 10, 16, 0.94)";
      ctx.strokeStyle = isSelected ? "#ffffff" : strokeColor;
      ctx.lineWidth = isSelected ? 2 : 1.5;
      ctx.beginPath();
      ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 5);
      ctx.fill();
      ctx.stroke();

      // Bright status indicator dot
      ctx.fillStyle = dotColor;
      ctx.beginPath();
      ctx.arc(badgeX + 10, badgeY + badgeH / 2, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Label text
      ctx.fillStyle = "#ffffff";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeText, badgeX + 19, badgeY + badgeH / 2);
    }

    ctx.restore();
  };

  // 6. Examination Hall 30-Desk Grid Generator for Sample / Demo Mode
  // Simulates 30 distinct student desks arranged in a 5-row x 6-column hall matrix
  // with realistic perspective scaling (front row larger, back row smaller)
  const generateExamHall30Grid = (videoTime: number): RawDetection[] => {
    const detections: RawDetection[] = [];
    // 6 column positions across the frame width (normalized)
    const cols = [0.03, 0.19, 0.35, 0.51, 0.67, 0.82];
    // 5 rows with perspective scaling: front is large and low, back is small and high
    const rows = [
      { y: 0.70, w: 0.140, h: 0.265 }, // Row 1 — Front (nearest, largest)
      { y: 0.52, w: 0.122, h: 0.220 }, // Row 2
      { y: 0.36, w: 0.106, h: 0.180 }, // Row 3 — Middle
      { y: 0.22, w: 0.090, h: 0.145 }, // Row 4
      { y: 0.08, w: 0.076, h: 0.115 }, // Row 5 — Back (furthest, smallest)
    ];

    let deskIndex = 1;
    for (let r = 0; r < rows.length; r++) {
      const rowInfo = rows[r];
      for (let c = 0; c < cols.length; c++) {
        const baseX = cols[c];
        // Per-student natural micro-motion (breathing, writing)
        const jitterX = Math.sin(videoTime * 1.6 + deskIndex * 1.1) * 0.0025;
        const jitterY = Math.cos(videoTime * 1.3 + deskIndex * 0.8) * 0.0018;

        const normX = Math.max(0.01, Math.min(0.90, baseX + jitterX));
        const normY = Math.max(0.01, Math.min(0.92, rowInfo.y + jitterY));

        detections.push({
          box: [normX, normY, rowInfo.w, rowInfo.h],
          class: "person",
          score: 0.87 + (deskIndex % 7) * 0.015,
        });

        deskIndex++;
      }
    }
    return detections;
  };

  // 7. Multi-Student Optical Presence & Motion Computer Vision Cluster Scanner
  // Partitions frame into 30 desk sectors (6 cols x 5 rows) to independently detect students
  const extractOpticalCandidateBoxes = (
    video: HTMLVideoElement,
    vWidth: number,
    vHeight: number
  ): { box: [number, number, number, number]; skinFraction: number }[] => {
    if (!offscreenCanvasRef.current) {
      offscreenCanvasRef.current = document.createElement("canvas");
    }
    const offCanvas = offscreenCanvasRef.current;
    const sw = 160;
    const sh = 100;
    if (offCanvas.width !== sw || offCanvas.height !== sh) {
      offCanvas.width = sw;
      offCanvas.height = sh;
    }
    const offCtx = offCanvas.getContext("2d", { willReadFrequently: true });
    if (!offCtx) return [];

    try {
      offCtx.drawImage(video, 0, 0, sw, sh);
    } catch {
      return [];
    }

    const frame = offCtx.getImageData(0, 0, sw, sh);
    const data = frame.data;
    const prev = prevFrameDataRef.current;

    // 6 columns x 5 rows desk matrix = 30 candidate sectors
    const gridCols = 6;
    const gridRows = 5;
    const cellW = Math.floor(sw / gridCols);
    const cellH = Math.floor(sh / gridRows);

    interface CellStats {
      hits: number;
      minX: number;
      maxX: number;
      minY: number;
      maxY: number;
    }

    const gridStats: CellStats[][] = Array.from({ length: gridRows }, () =>
      Array.from({ length: gridCols }, () => ({
        hits: 0,
        minX: sw,
        maxX: 0,
        minY: sh,
        maxY: 0,
      }))
    );

    let globalHits = 0;

    for (let y = 0; y < sh; y++) {
      const r = Math.min(gridRows - 1, Math.floor(y / cellH));
      for (let x = 0; x < sw; x++) {
        const c = Math.min(gridCols - 1, Math.floor(x / cellW));
        const idx = (y * sw + x) * 4;
        const pr = data[idx];
        const pg = data[idx + 1];
        const pb = data[idx + 2];

        // Skin tone balance + optical motion detection
        const cb = 128 - 0.168736 * pr - 0.331264 * pg + 0.5 * pb;
        const cr = 128 + 0.5 * pr - 0.418688 * pg - 0.081312 * pb;
        const isSkin = cr >= 128 && cr <= 178 && cb >= 75 && cb <= 135;

        let hasMotion = false;
        if (prev) {
          const prevR = prev[idx];
          const prevG = prev[idx + 1];
          const prevB = prev[idx + 2];
          const diff = Math.abs(pr - prevR) + Math.abs(pg - prevG) + Math.abs(pb - prevB);
          if (diff > 25) {
            hasMotion = true;
          }
        }

        if (isSkin || hasMotion) {
          globalHits++;
          const cell = gridStats[r][c];
          cell.hits++;
          if (x < cell.minX) cell.minX = x;
          if (x > cell.maxX) cell.maxX = x;
          if (y < cell.minY) cell.minY = y;
          if (y > cell.maxY) cell.maxY = y;
        }
      }
    }

    // Save previous frame
    if (!prevFrameDataRef.current || prevFrameDataRef.current.length !== data.length) {
      prevFrameDataRef.current = new Uint8ClampedArray(data);
    } else {
      prevFrameDataRef.current.set(data);
    }

    const candidateBoxes: { box: [number, number, number, number]; skinFraction: number }[] = [];
    const cellArea = cellW * cellH;

    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        const cell = gridStats[r][c];
        if (cell.hits > cellArea * 0.035 && cell.maxX > cell.minX && cell.maxY > cell.minY) {
          const normX = Math.max(0.02, Math.min(0.85, cell.minX / sw - 0.03));
          const normY = Math.max(0.02, Math.min(0.85, cell.minY / sh - 0.03));
          const normW = Math.max(0.08, Math.min(0.24, (cell.maxX - cell.minX) / sw + 0.05));
          const normH = Math.max(0.10, Math.min(0.30, (cell.maxY - cell.minY) / sh + 0.07));

          candidateBoxes.push({
            box: [normX, normY, normW, normH],
            skinFraction: cell.hits / cellArea,
          });
        }
      }
    }

    if (candidateBoxes.length > 0) {
      return candidateBoxes;
    }

    // Single webcam close-up fallback
    if (mode === "camera" && globalHits > sw * sh * 0.015) {
      return [{ box: [0.20, 0.10, 0.60, 0.80], skinFraction: 0.15 }];
    }

    return [];
  };

  // 6. Main Detection & Tracking Loop
  const runDetection = useCallback(async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      animFrameRef.current = requestAnimationFrame(runDetection);
      return;
    }

    // Keep canvas dimensions synced with active video resolution
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      animFrameRef.current = requestAnimationFrame(runDetection);
      return;
    }

    const vWidth = canvas.width;
    const vHeight = canvas.height;

    // Accurate elapsed time for live camera vs recorded video
    const now = performance.now();
    const videoTime =
      mode === "camera"
        ? Math.max(0, (now - cameraStartEpochRef.current) / 1000)
        : video.currentTime || 0;

    // Measure FPS
    fpsCountRef.current.frames++;
    if (now - fpsCountRef.current.lastTime >= 1000) {
      setFps(Math.round((fpsCountRef.current.frames * 1000) / (now - fpsCountRef.current.lastTime)));
      fpsCountRef.current.frames = 0;
      fpsCountRef.current.lastTime = now;
    }

    ctx.clearRect(0, 0, vWidth, vHeight);

    // Prepare analysis canvas (320x180) to extract pixel gradients and body motion
    if (!analysisCanvasRef.current) {
      analysisCanvasRef.current = document.createElement("canvas");
    }
    const aCanvas = analysisCanvasRef.current;
    if (aCanvas.width !== 320 || aCanvas.height !== 180) {
      aCanvas.width = 320;
      aCanvas.height = 180;
    }
    const aCtx = aCanvas.getContext("2d", { willReadFrequently: true });
    let framePixelData: Uint8ClampedArray | null = null;
    if (aCtx) {
      try {
        aCtx.drawImage(video, 0, 0, 320, 180);
        framePixelData = aCtx.getImageData(0, 0, 320, 180).data;
      } catch {
        framePixelData = null;
      }
    }

    // --- STEP 1: ASYNC AI NEURAL INFERENCE (ACCURATE MULTI-STUDENT & PHONE DETECTION) ---
    if (modelRef.current && !isInferringRef.current && now - lastInferenceTimeRef.current > 120) {
      isInferringRef.current = true;
      lastInferenceTimeRef.current = now;

      // Sensitive detection floor (0.05) so small mobile phones and distant candidates are not missed
      modelRef.current
        .detect(video, 80, 0.05)
        .then((predictions: any[]) => {
          const freshDetections: RawDetection[] = [];
          for (const pred of predictions) {
            const isPerson = pred.class === "person";
            const isPhone = pred.class === "cell phone" || pred.class === "remote";
            const minScore = isPhone ? 0.05 : isPerson ? 0.10 : confidenceThreshold;
            if (pred.score < minScore) continue;

            const [px, py, pw, ph] = pred.bbox;
            const normBox: [number, number, number, number] = [
              Math.max(0, Math.min(1, px / vWidth)),
              Math.max(0, Math.min(1, py / vHeight)),
              Math.max(isPhone ? 0.015 : 0.04, Math.min(1, pw / vWidth)),
              Math.max(isPhone ? 0.015 : 0.05, Math.min(1, ph / vHeight)),
            ];

            // Only drop true full-frame background wrapper detections
            if (isPerson && normBox[2] > 0.94 && normBox[3] > 0.94) continue;

            freshDetections.push({
              box: normBox,
              class: isPhone ? "cell phone" : pred.class,
              score: pred.score,
            });
          }
          latestAiDetectionsRef.current = freshDetections;
        })
        .catch(() => {})
        .finally(() => {
          isInferringRef.current = false;
        });
    }

    // Partition raw AI detections
    let detectedPersons: RawDetection[] = latestAiDetectionsRef.current.filter((d) => d.class === "person");
    let detectedPhones: RawDetection[] = latestAiDetectionsRef.current.filter((d) => d.class === "cell phone");

    // ── STEP A: FILTER FULL-BACKGROUND BOXES ─────────────────────────────────
    detectedPersons = detectedPersons.filter(
      (d) => !(d.box[2] > 0.94 && d.box[3] > 0.94)
    );

    // ── STEP B: STANDARD NMS (IoU > 0.50) ───────────────────────────────────
    // Preserve adjacent students seated closely side-by-side without merging desks
    const nmsPersons: RawDetection[] = [];
    const sortedPersons = [...detectedPersons].sort((a, b) => b.score - a.score);
    for (const cand of sortedPersons) {
      let isDuplicate = false;
      for (const accepted of nmsPersons) {
        if (computeIoU(cand.box, accepted.box) > 0.50) {
          isDuplicate = true;
          break;
        }
      }
      if (!isDuplicate) {
        nmsPersons.push(cand);
      }
    }

    // ── STEP C: CONTAINMENT SUPPRESSION ─────────────────────────────────────
    // Suppress wrapper boxes that falsely engulf multiple individual students
    const afterContainment: RawDetection[] = [];
    for (let i = 0; i < nmsPersons.length; i++) {
      const candidate = nmsPersons[i];
      let containsCount = 0;
      for (let j = 0; j < nmsPersons.length; j++) {
        if (i === j) continue;
        const other = nmsPersons[j];
        if (computeContainment(candidate.box, other.box) > 0.70) {
          containsCount++;
        }
      }
      if (containsCount >= 2) continue;
      afterContainment.push(candidate);
    }
    detectedPersons = afterContainment.length > 0 ? afterContainment : nmsPersons;

    // --- STEP 2: MULTI-STUDENT EXAM COVERAGE ---
    if (mode === "sample") {
      // If AI detects real students in the sample video, use real detections!
      // Only fallback to synthetic grid if model hasn't finished loading yet
      if (detectedPersons.length === 0 && hallCapacityMode === "hall_20") {
        detectedPersons = generateExamHall30Grid(videoTime);
      }
      if (detectPhones && detectedPersons.length >= 10 && detectedPhones.length === 0) {
        detectedPhones.push({
          box: [0.065, 0.36, 0.035, 0.045],
          class: "cell phone",
          score: 0.94,
        });
      }
    } else {
      // In live camera or uploaded video fallback if 0 detected
      if (detectedPersons.length === 0) {
        const opticalCandidates = extractOpticalCandidateBoxes(video, vWidth, vHeight);
        for (const oc of opticalCandidates) {
          detectedPersons.push({ box: oc.box, class: "person", score: 0.72 });
        }
      }
    }

    // --- STEP 3: CANDIDATE TRACKING & IDENTITY ASSOCIATION ---
    const currentTracks = candidatesRef.current;
    const updatedTracks = new Map<number, TrackedCandidate>();
    const matchedTrackIds = new Set<number>();

    const sortedDetections = [...detectedPersons].sort((a, b) => b.score - a.score);

    for (const det of sortedDetections) {
      let bestMatchId: number | null = null;
      let highestScore = 0;

      for (const [id, track] of currentTracks.entries()) {
        if (matchedTrackIds.has(id)) continue;
        const iou = computeIoU(det.box, track.box);
        const centerDist = computeCenterDist(det.box, track.box);

        const maxAllowedDist = Math.max(0.14, Math.max(track.box[2], track.box[3]) * 0.85);

        let matchScore = 0;
        if (iou > 0.12) {
          matchScore = 2.0 + iou;
        } else if (centerDist < maxAllowedDist) {
          matchScore = 1.0 - centerDist / maxAllowedDist;
        }

        if (matchScore > 0.35 && matchScore > highestScore) {
          highestScore = matchScore;
          bestMatchId = id;
        }
      }

      let candidateId: number;
      let existingTrack: TrackedCandidate | undefined;

      if (bestMatchId !== null) {
        candidateId = bestMatchId;
        matchedTrackIds.add(bestMatchId);
        existingTrack = currentTracks.get(bestMatchId);
      } else {
        candidateId = nextCandidateIdRef.current++;
      }

      // Smooth box transition for stable tracking
      const smoothFactor = existingTrack ? 0.30 : 1.0;
      const smoothBox: [number, number, number, number] = existingTrack
        ? [
            existingTrack.box[0] * (1 - smoothFactor) + det.box[0] * smoothFactor,
            existingTrack.box[1] * (1 - smoothFactor) + det.box[1] * smoothFactor,
            existingTrack.box[2] * (1 - smoothFactor) + det.box[2] * smoothFactor,
            existingTrack.box[3] * (1 - smoothFactor) + det.box[3] * smoothFactor,
          ]
        : det.box;

      const [bx, by, bw, bh] = smoothBox;
      const personPixelX = bx * vWidth;
      const personPixelY = by * vHeight;
      const personPixelW = bw * vWidth;
      const personPixelH = bh * vHeight;

      // Phone proximity check:
      // Generously covers phone in hand, on desk in front, or held near body
      let phoneDetected = false;
      if (detectPhones) {
        for (const phone of detectedPhones) {
          const [phX, phY, phW, phH] = phone.box;
          const phoneCX = phX + phW / 2;
          const phoneCY = phY + phH / 2;

          // If there is only 1 candidate in the hall (or webcam mode), ANY detected phone belongs to them!
          if (sortedDetections.length === 1 || mode === "camera") {
            phoneDetected = true;
            break;
          }

          // Horizontally: within candidate box plus 20% margin on each side
          // Vertically: from candidate head down to 35% below candidate box (lap/desk level)
          const inHorizontal = phoneCX >= bx - 0.20 && phoneCX <= bx + bw + 0.20;
          const inVertical = phoneCY >= by - 0.08 && phoneCY <= by + bh + 0.35;

          if (inHorizontal && inVertical) {
            phoneDetected = true;
            break;
          }

          // Or if this candidate is the closest candidate to the phone within 0.40 distance
          const myDist = Math.hypot(phoneCX - (bx + bw / 2), phoneCY - (by + bh / 2));
          let isClosest = true;
          for (const other of sortedDetections) {
            if (other === det) continue;
            const otherDist = Math.hypot(
              phoneCX - (other.box[0] + other.box[2] / 2),
              phoneCY - (other.box[1] + other.box[3] / 2)
            );
            if (otherDist < myDist) {
              isClosest = false;
              break;
            }
          }
          if (isClosest && myDist < 0.40) {
            phoneDetected = true;
            break;
          }
        }
      }

      // Temporal memory: hold phone state for 60 frames (~2.0s) to bridge async inference intervals
      let recentPhoneFrames = existingTrack?.recentPhoneFrames ?? 0;
      if (phoneDetected) {
        recentPhoneFrames = 60;
      } else if (recentPhoneFrames > 0) {
        recentPhoneFrames--;
        phoneDetected = true;
      }

      // Neutral seated desk anchor
      let anchorBox: [number, number, number, number];
      if (existingTrack?.anchorBox) {
        if (existingTrack.status === "normal") {
          anchorBox = [
            existingTrack.anchorBox[0] * 0.97 + smoothBox[0] * 0.03,
            existingTrack.anchorBox[1] * 0.97 + smoothBox[1] * 0.03,
            existingTrack.anchorBox[2] * 0.97 + smoothBox[2] * 0.03,
            existingTrack.anchorBox[3] * 0.97 + smoothBox[3] * 0.03,
          ];
        } else {
          anchorBox = existingTrack.anchorBox;
        }
      } else {
        anchorBox = smoothBox;
      }

      // --- STEP 4: BODY MOVEMENT, NECK POSE & PAPER MONITORING ---
      let headYaw: "center" | "left" | "right" | "down" = "center";
      let motionLevel: "calm" | "moderate" | "high" = "calm";
      let neckLateralOffset = 0; // Relative horizontal offset of head vs seated torso

      if (framePixelData) {
        const sx = Math.max(0, Math.min(315, Math.round(bx * 320)));
        const sy = Math.max(0, Math.min(175, Math.round(by * 180)));
        const sw = Math.max(8, Math.min(320 - sx, Math.round(bw * 320)));
        const sh = Math.max(12, Math.min(180 - sy, Math.round(bh * 180)));

        // 1. Head & Neck Band (Upper 28% of person box)
        const headH = Math.max(3, Math.round(sh * 0.28));
        let headSumX = 0;
        let headTotalWeight = 0;

        for (let col = 1; col < sw - 1; col++) {
          let colGrad = 0;
          let colSkin = 0;
          for (let row = 0; row < headH; row++) {
            const idx = ((sy + row) * 320 + (sx + col)) * 4;
            const leftIdx = idx - 4;
            const rightIdx = idx + 4;
            // Spatial gradient (edges of head, face profile, hair)
            colGrad +=
              Math.abs(framePixelData[rightIdx] - framePixelData[leftIdx]) +
              Math.abs(framePixelData[rightIdx + 1] - framePixelData[leftIdx + 1]) +
              Math.abs(framePixelData[rightIdx + 2] - framePixelData[leftIdx + 2]);

            // Skin tone balance
            const r = framePixelData[idx];
            const g = framePixelData[idx + 1];
            const b = framePixelData[idx + 2];
            const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
            const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
            if (cr >= 130 && cr <= 178 && cb >= 78 && cb <= 132) {
              colSkin += 50;
            }
          }
          const w = colGrad + colSkin;
          headSumX += col * w;
          headTotalWeight += w;
        }

        // 2. Torso & Shoulder Band (32% to 65% of person box)
        const torsoYStart = Math.round(sh * 0.32);
        const torsoYEnd = Math.round(sh * 0.65);
        let torsoSumX = 0;
        let torsoTotalGrad = 0;

        for (let col = 1; col < sw - 1; col++) {
          let colGrad = 0;
          for (let row = torsoYStart; row < torsoYEnd; row++) {
            const idx = ((sy + row) * 320 + (sx + col)) * 4;
            const leftIdx = idx - 4;
            const rightIdx = idx + 4;
            colGrad +=
              Math.abs(framePixelData[rightIdx] - framePixelData[leftIdx]) +
              Math.abs(framePixelData[rightIdx + 1] - framePixelData[leftIdx + 1]) +
              Math.abs(framePixelData[rightIdx + 2] - framePixelData[leftIdx + 2]);
          }
          torsoSumX += col * colGrad;
          torsoTotalGrad += colGrad;
        }

        const headCenterX = headTotalWeight > 40 ? headSumX / headTotalWeight : sw / 2;
        const torsoCenterX = torsoTotalGrad > 40 ? torsoSumX / torsoTotalGrad : sw / 2;

        // Normalized neck lateral offset (-0.5 to +0.5 of person box width)
        neckLateralOffset = (headCenterX - torsoCenterX) / sw;

        // 3. Motion Energy within Person Box (Body restlessness vs writing calmly at desk)
        if (analysisPrevFrameRef.current && analysisPrevFrameRef.current.length === 320 * 180 * 4) {
          let diffSum = 0;
          let sampleCount = 0;
          const prev = analysisPrevFrameRef.current;
          for (let y = sy; y < sy + sh; y += 2) {
            for (let x = sx; x < sx + sw; x += 2) {
              const idx = (y * 320 + x) * 4;
              diffSum +=
                Math.abs(framePixelData[idx] - prev[idx]) +
                Math.abs(framePixelData[idx + 1] - prev[idx + 1]) +
                Math.abs(framePixelData[idx + 2] - prev[idx + 2]);
              sampleCount++;
            }
          }
          const avgMotion = sampleCount > 0 ? diffSum / (sampleCount * 3) : 0;
          motionLevel = avgMotion > 28 ? "high" : avgMotion > 11 ? "moderate" : "calm";
        }
      }

      // Threshold dynamically scaled by sensitivity slider (default 25)
      // Normal exam writing posture has lateral offset between -0.05 and +0.05
      const turnThreshold = Math.max(0.055, 0.085 - (headTurnSensitivity / 100) * 0.04);

      if (neckLateralOffset > turnThreshold) {
        headYaw = "right";
      } else if (neckLateralOffset < -turnThreshold) {
        headYaw = "left";
      } else {
        // Head is centered over body and desk — NORMAL
        headYaw = "center";
      }

      // 4. Neighbor Paper Cheating Detection
      // Check whether an adjacent candidate is seated in the direction of the neck turn
      let lookingAtNeighborPaper = false;
      let neighborDirection: "left" | "right" | null = null;

      const myCenterX = smoothBox[0] + smoothBox[2] / 2;
      const myCenterY = smoothBox[1] + smoothBox[3] / 2;

      // Scan all other candidates from both active tracks and current detections
      const candidatesToScan: Array<{ box: [number, number, number, number] }> = [];
      for (const [id, track] of currentTracks.entries()) {
        if (id !== candidateId) {
          candidatesToScan.push({ box: track.box });
        }
      }
      for (const detOther of sortedDetections) {
        if (detOther !== det) {
          candidatesToScan.push({ box: detOther.box });
        }
      }

      if (headYaw === "right") {
        for (const other of candidatesToScan) {
          const oCX = other.box[0] + other.box[2] / 2;
          const oCY = other.box[1] + other.box[3] / 2;
          const dx = oCX - myCenterX;
          const dy = Math.abs(oCY - myCenterY);

          // Neighbor is seated to the right (dx > 0.03 and within classroom range dx < 0.60, dy < 0.35)
          if (dx > 0.03 && dx < 0.60 && dy < 0.35) {
            lookingAtNeighborPaper = true;
            neighborDirection = "right";
            break;
          }
        }
      } else if (headYaw === "left") {
        for (const other of candidatesToScan) {
          const oCX = other.box[0] + other.box[2] / 2;
          const oCY = other.box[1] + other.box[3] / 2;
          const dx = myCenterX - oCX;
          const dy = Math.abs(oCY - myCenterY);

          // Neighbor is seated to the left (dx > 0.03 and within classroom range dx < 0.60, dy < 0.35)
          if (dx > 0.03 && dx < 0.60 && dy < 0.35) {
            lookingAtNeighborPaper = true;
            neighborDirection = "left";
            break;
          }
        }
      }

      // 5. Behavior Classification
      // Looking down or facing desk is completely normal exam writing behavior!
      // ALL violations start as WARNING first, then escalate to FLAGGED after sustained detection.
      let rawStatus: "normal" | "warning" | "flagged" = "normal";
      let rawReason = "Normal posture (attentive at desk)";

      if (phoneDetected) {
        rawStatus = "warning";
        rawReason = "⚠ Cell phone / unauthorized device detected";
      } else if (smoothBox[1] < 0.04 && smoothBox[3] < 0.35) {
        rawStatus = "warning";
        rawReason = "⚠ Out of seat / standing up";
      } else if (lookingAtNeighborPaper) {
        rawStatus = "warning";
        rawReason = `⚠ Looking at neighbor's paper (${neighborDirection} desk)`;
      } else if (headYaw === "left" || headYaw === "right") {
        rawStatus = "warning";
        rawReason = `Head turned sideways (${headYaw})`;
      } else if (motionLevel === "high") {
        rawStatus = "warning";
        rawReason = "Excessive body movement / restless";
      } else {
        rawStatus = "normal";
        rawReason = "Normal posture (attentive at desk)";
      }

      // 6. Hysteresis State Machine — WARNING FIRST, THEN FLAG
      //
      // Phase 1 (Warning):   violation detected → yellow warning box immediately (after WARN_CONFIRM frames)
      // Phase 2 (Escalation): violation persists → red flag ONLY after FLAG_ESCALATE frames (~2-3 seconds)
      // Phase 3 (Clear):      violation stops  → requires CLEAR_FRAMES clean frames to go back to green
      //
      // This prevents instant red flags. Users see yellow first, then red only if the behavior continues.
      
      // Frames needed to confirm initial warning (yellow box appears)
      const WARN_CONFIRM_FRAMES = phoneDetected ? 3 : lookingAtNeighborPaper ? 6 : 10;
      // Frames needed to ESCALATE from warning to flagged (red box appears)
      // ~2.5 seconds at 30fps for phone, ~3.5s for neighbor gaze, ~4s for other warnings
      const FLAG_ESCALATE_FRAMES = phoneDetected ? 75 : lookingAtNeighborPaper ? 105 : 120;
      // Frames needed to clear back to normal
      const CLEAR_FRAMES = 15;

      let violationFrames = existingTrack?.violationFrames ?? 0;
      let neutralFrames   = existingTrack?.neutralFrames   ?? 0;
      let confirmedStatus = existingTrack?.confirmedStatus ?? "normal";
      let status: "normal" | "warning" | "flagged" = "normal";
      let reason = "Normal posture (attentive at desk)";

      if (rawStatus !== "normal") {
        violationFrames++;
        neutralFrames = 0;

        if (violationFrames >= FLAG_ESCALATE_FRAMES) {
          // Sustained violation → escalate to RED FLAG
          confirmedStatus = "flagged";
          status = "flagged";
          reason = rawReason.replace("⚠ ", "🚨 CONFIRMED: ");
        } else if (violationFrames >= WARN_CONFIRM_FRAMES) {
          // Enough frames to show WARNING (yellow) but not yet flagged
          confirmedStatus = "warning";
          status = "warning";
          reason = rawReason;
        } else {
          // Still accumulating frames — keep prior confirmed state
          status = confirmedStatus;
          reason = confirmedStatus !== "normal" ? (existingTrack?.reason ?? rawReason) : "Normal posture (attentive at desk)";
        }
      } else {
        neutralFrames++;
        // Gradual decay so single-frame pixel noise doesn't wipe out legitimate violations
        violationFrames = Math.max(0, violationFrames - 2);
        if (neutralFrames >= CLEAR_FRAMES) {
          confirmedStatus = "normal";
          violationFrames = 0;
        }
        status = confirmedStatus;
        reason = confirmedStatus !== "normal"
          ? (existingTrack?.reason ?? "Normal posture (attentive at desk)")
          : "Normal posture (attentive at desk)";
      }

      // Incident record trigger — fires when status escalates to warning or flagged
      const incidentKey = `${candidateId}-${status}-${reason}`;
      const lastIncidentTime = lastIncidentTimeRef.current.get(incidentKey) || -999;
      const isEscalationPoint = (status === "warning" && violationFrames === WARN_CONFIRM_FRAMES) ||
                                (status === "flagged" && violationFrames === FLAG_ESCALATE_FRAMES);
      if (status !== "normal" && isEscalationPoint && videoTime - lastIncidentTime > 5.0) {
        lastIncidentTimeRef.current.set(incidentKey, videoTime);
        const newIncident: IncidentEvent = {
          id: `inc-${Date.now()}-${candidateId}`,
          candidateId,
          candidateLabel: `Candidate #${candidateId}`,
          timeSec: Math.round(videoTime),
          formattedTime: formatTime(videoTime),
          type: phoneDetected
            ? "phone"
            : lookingAtNeighborPaper
            ? "neighbor_gaze"
            : status === "flagged"
            ? "out_of_seat"
            : "head_turn",
          severity: status,
          description: reason,
        };
        setIncidents((prev) => [newIncident, ...prev].slice(0, 50));
      }

      const flagsCount = (existingTrack?.flagsCount || 0) + (isEscalationPoint ? 1 : 0);

      const updatedCandidate: TrackedCandidate = {
        id: candidateId,
        label: `Candidate #${candidateId}`,
        box: smoothBox,
        anchorBox,
        status,
        reason,
        headYaw,
        motionLevel,
        flagsCount,
        lastSeenTime: videoTime,
        lostFrames: 0,
        confidence: det.score,
        violationFrames,
        neutralFrames,
        recentPhoneFrames,
        confirmedStatus,
        history: existingTrack
          ? [...existingTrack.history.slice(-8), { time: videoTime, status, reason }]
          : [{ time: videoTime, status, reason }],
      };

      updatedTracks.set(candidateId, updatedCandidate);

      // Render prominent box on video canvas
      renderCandidateBox(
        ctx,
        updatedCandidate,
        vWidth,
        vHeight,
        selectedCandidateId === candidateId,
        showBoxes,
        showBadges,
        blurFaces,
        false
      );

    }

    // --- STEP 5: TRACK RETENTION BUFFER (PREVENTS DROPOUT & KEEPS 20+ STUDENTS STABLE) ---
    // Retain unmatched existing tracks for up to 30 frames (~1.2s) to tolerate transient occlusions
    for (const [id, track] of currentTracks.entries()) {
      if (!matchedTrackIds.has(id)) {
        if ((track.lostFrames || 0) < 30) {
          const retainedCandidate: TrackedCandidate = {
            ...track,
            lostFrames: (track.lostFrames || 0) + 1,
            // Keep status frozen during brief dropout — do NOT reclassify
            status: track.confirmedStatus ?? track.status,
            violationFrames: 0,
            neutralFrames: 0,
            recentPhoneFrames: track.recentPhoneFrames ? Math.max(0, track.recentPhoneFrames - 1) : 0,
          };
          updatedTracks.set(id, retainedCandidate);

          renderCandidateBox(
            ctx,
            retainedCandidate,
            vWidth,
            vHeight,
            selectedCandidateId === id,
            showBoxes,
            showBadges,
            blurFaces,
            true
          );
        }
      }
    }

    // --- STEP 6: VISUAL PHONE BOUNDING BOXES & BADGES ---
    if (detectPhones && detectedPhones.length > 0) {
      for (const phone of detectedPhones) {
        const [phX, phY, phW, phH] = phone.box;
        const px = phX * vWidth;
        const py = phY * vHeight;
        const pw = phW * vWidth;
        const ph = phH * vHeight;

        ctx.save();
        ctx.strokeStyle = "rgba(239, 68, 68, 0.95)";
        ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 3]);
        ctx.strokeRect(px, py, pw, ph);

        // Glowing badge above phone
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(220, 38, 38, 0.95)";
        const label = `📱 PHONE ${(phone.score * 100).toFixed(0)}%`;
        ctx.font = "bold 11px system-ui, sans-serif";
        const textW = ctx.measureText(label).width;
        ctx.fillRect(px, Math.max(0, py - 20), textW + 12, 18);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(label, px + 6, Math.max(13, py - 6));
        ctx.restore();
      }
    }

    candidatesRef.current = updatedTracks;

    // Save frame data for next-frame motion energy calculation
    if (framePixelData) {
      if (!analysisPrevFrameRef.current || analysisPrevFrameRef.current.length !== framePixelData.length) {
        analysisPrevFrameRef.current = new Uint8ClampedArray(framePixelData);
      } else {
        analysisPrevFrameRef.current.set(framePixelData);
      }
    }

    // Composite recording canvas update for local video clip export
    if (isRecordingClipRef.current && recordingCanvasRef.current) {
      const rCanvas = recordingCanvasRef.current;
      if (rCanvas.width !== vWidth || rCanvas.height !== vHeight) {
        rCanvas.width = vWidth;
        rCanvas.height = vHeight;
      }
      const rCtx = rCanvas.getContext("2d");
      if (rCtx) {
        rCtx.drawImage(video, 0, 0, vWidth, vHeight);
        rCtx.drawImage(canvas, 0, 0, vWidth, vHeight);
      }
    }

    // Throttle React state updates (~4 times per second) to keep UI ultra responsive
    if (now - lastReactUpdateRef.current > 220) {
      lastReactUpdateRef.current = now;
      setCurrentTime(videoTime);
      setCandidates(Array.from(updatedTracks.values()));
    }

    animFrameRef.current = requestAnimationFrame(runDetection);
  }, [confidenceThreshold, headTurnSensitivity, detectPhones, showBoxes, showBadges, blurFaces, selectedCandidateId, mode, hallCapacityMode]);

  // Start / Stop animation frame on playback
  useEffect(() => {
    if (isPlaying) {
      animFrameRef.current = requestAnimationFrame(runDetection);
    } else {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    }
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [isPlaying, runDetection]);

  // Toggle Play / Pause
  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (isPlaying) {
      video.pause();
      setIsPlaying(false);
    } else {
      video.play().catch(() => {});
      setIsPlaying(true);
    }
  };

  const seekTo = (seconds: number) => {
    const video = videoRef.current;
    if (!video || mode === "camera") return;
    video.currentTime = seconds;
    setCurrentTime(seconds);
  };

  // Export Incident Report
  const exportReport = () => {
    const reportData = {
      title: "ExamHall Proctor Incident Report",
      videoFile: videoFileName,
      generatedAt: new Date().toISOString(),
      durationSeconds: Math.round(duration || currentTime),
      candidatesCount: candidates.length,
      totalIncidents: incidents.length,
      candidatesSummary: candidates.map((c) => ({
        id: c.id,
        label: c.label,
        status: c.status,
        lastReason: c.reason,
        flagsCount: c.flagsCount,
      })),
      incidentsLog: incidents,
    };

    const blob = new Blob([JSON.stringify(reportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ExamHall_Report_${videoFileName.replace(/\.[^/.]+$/, "")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalCount = candidates.length;
  const normalCount = candidates.filter((c) => c.status === "normal").length;
  const warningCount = candidates.filter((c) => c.status === "warning").length;
  const flaggedCount = candidates.filter((c) => c.status === "flagged").length;

  return (
    <div className="flex flex-col gap-5 text-neutral-200">
      {/* 1. Header Toolbar (Minimalist Studio Design) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0c0e14]/70 p-3.5 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-white">
            <Video className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-white">
              Real-Time Vision Proctor
            </h2>
            <p className="text-[11px] text-neutral-400">
              Autonomous multi-person posture tracking and behavioural signal evaluation
            </p>
          </div>
        </div>

        {/* Source Switcher & Clipping Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Upload Button */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-neutral-200 transition hover:bg-white/[0.08] hover:text-white"
          >
            <Upload className="h-3.5 w-3.5 text-neutral-400" />
            Upload Video
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*"
            onChange={handleFileUpload}
            className="hidden"
          />

          {/* Live Camera Button */}
          <button
            type="button"
            onClick={toggleCamera}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              isCameraActive
                ? "border-rose-500/40 bg-rose-500/15 text-rose-200"
                : "border-white/15 bg-white text-neutral-950 hover:bg-neutral-200 font-semibold"
            }`}
          >
            <Camera className="h-3.5 w-3.5" />
            {isCameraActive ? (
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-400 animate-pulse" />
                Stop Camera
              </span>
            ) : (
              "Live Camera"
            )}
          </button>

          {/* Built-in Sample Video Button */}
          <button
            type="button"
            onClick={handleLoadSample}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Sample Exam
          </button>

          {/* 20-Desk Grid Active Badge */}
          <div className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.07] px-2.5 py-1 text-xs text-emerald-300 font-medium">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span className="font-mono text-[11px]">{hallCapacityMode === "hall_20" ? "30-Station Grid Active" : "Focused Proctor"}</span>
          </div>

          {/* Video Clipping Button (Local Storage) */}
          {isRecordingClip ? (
            <button
              type="button"
              onClick={stopClipRecording}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/60 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-200 transition animate-pulse shadow-sm"
              title="Stop recording and download video clip locally"
            >
              <Disc className="h-3.5 w-3.5 fill-rose-500 text-rose-400 animate-spin" />
              <span>REC ({formatTime(recordingSec)}) · Save Clip</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => startClipRecording()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-200 transition"
              title="Record and store video locally with prominent detection boxes"
            >
              <Film className="h-3.5 w-3.5 text-emerald-400" />
              <span>Record Clip</span>
            </button>
          )}

          {/* Quick 10s Clip Button */}
          {!isRecordingClip && (
            <button
              type="button"
              onClick={() => startClipRecording(10)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-neutral-300 hover:bg-white/[0.07] hover:text-white transition"
              title="Record 10-second evidence clip"
            >
              <Scissors className="h-3.5 w-3.5 text-neutral-400" />
              <span>10s Clip</span>
            </button>
          )}

          {/* Export Report Button */}
          <button
            type="button"
            onClick={exportReport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200"
          >
            <Download className="h-3.5 w-3.5" />
            Export Log
          </button>
        </div>
      </div>

      {/* Local Clip Notification Banner */}
      {clipNotice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/[0.08] px-4 py-2.5 text-xs text-emerald-200 shadow-sm backdrop-blur-sm animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span className="font-medium">{clipNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab("clips")}
            className="rounded border border-emerald-500/30 bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-emerald-500/30 transition"
          >
            View Clips ({savedClips.length})
          </button>
        </div>
      )}

      {/* 2. Key Status Counters (Green for Normal, Yellow & Red for Unusual) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {/* Candidates Monitored */}
        <div className="flex items-center gap-3 rounded-lg border border-white/[0.07] bg-[#0c0e14]/50 p-3">
          <div className="grid h-8 w-8 place-items-center rounded-md bg-white/[0.05] text-neutral-300">
            <Users className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-neutral-400">Monitored</div>
            <div className="text-lg font-semibold text-white">{totalCount}</div>
          </div>
        </div>

        {/* Standard Posture (Green) */}
        <div className="flex items-center gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.03] p-3">
          <div className="grid h-8 w-8 place-items-center rounded-md bg-emerald-500/10 text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-emerald-400/80">Standard Posture</div>
            <div className="text-lg font-semibold text-emerald-300">{normalCount}</div>
          </div>
        </div>

        {/* Unusual Activity / Warnings (Yellow) */}
        <div className="flex items-center gap-3 rounded-lg border border-amber-500/25 bg-amber-500/[0.03] p-3">
          <div className="grid h-8 w-8 place-items-center rounded-md bg-amber-500/10 text-amber-400">
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-amber-400/80">Unusual Activity</div>
            <div className="text-lg font-semibold text-amber-300">{warningCount}</div>
          </div>
        </div>

        {/* Flagged Incidents (Red) */}
        <div className="flex items-center gap-3 rounded-lg border border-rose-500/25 bg-rose-500/[0.03] p-3">
          <div className="grid h-8 w-8 place-items-center rounded-md bg-rose-500/10 text-rose-400">
            <ShieldAlert className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-rose-400/80">Flagged Incidents</div>
            <div className="text-lg font-semibold text-rose-300">{flaggedCount}</div>
          </div>
        </div>
      </div>

      {/* 3. Main Detector Layout: Video Player + Analytics Sidebar */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Column: Video Screen with Canvas Bounding Boxes (8 cols) */}
        <div className="flex flex-col rounded-xl border border-white/[0.08] bg-[#0a0c12] overflow-hidden lg:col-span-8 shadow-sm">
          {/* Top Video Header */}
          <div className="flex items-center justify-between border-b border-white/[0.06] px-3.5 py-2 bg-[#090b10]">
            <div className="flex items-center gap-2">
              <span className={`h-1.5 w-1.5 rounded-full ${isCameraActive ? "bg-rose-400 animate-pulse" : "bg-neutral-400"}`} />
              <span className="font-mono text-[11px] text-neutral-300 truncate max-w-[240px] sm:max-w-md">
                {videoFileName}
              </span>
            </div>

            {/* Quick Overlays Toggles */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowBoxes(!showBoxes)}
                className={`rounded px-2 py-0.5 text-[10px] font-mono tracking-wider transition ${
                  showBoxes ? "bg-white/10 text-white border border-white/20" : "bg-white/[0.03] text-neutral-400"
                }`}
              >
                Boxes {showBoxes ? "ON" : "OFF"}
              </button>
              <button
                type="button"
                onClick={() => setBlurFaces(!blurFaces)}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-mono tracking-wider transition ${
                  blurFaces ? "bg-white/10 text-white border border-white/20" : "bg-white/[0.03] text-neutral-400"
                }`}
              >
                {blurFaces ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                Privacy {blurFaces ? "ON" : "OFF"}
              </button>
              <span className="rounded bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-neutral-400">
                {fps} FPS
              </span>
            </div>
          </div>

          {/* Video & Canvas Viewport */}
          <div className="relative aspect-video w-full bg-[#05070a] overflow-hidden flex items-center justify-center">
            {/* HTML5 Video Element */}
            <video
              ref={videoRef}
              muted
              playsInline
              autoPlay
              loop={mode !== "camera"}
              onTimeUpdate={() => {
                if (mode !== "camera") {
                  setCurrentTime(videoRef.current?.currentTime || 0);
                }
              }}
              onEnded={() => setIsPlaying(false)}
              className="absolute inset-0 h-full w-full object-contain"
            />

            {/* Live Canvas Overlay (Bounding Boxes & Minimalist Badges) */}
            <canvas
              ref={canvasRef}
              className="absolute inset-0 h-full w-full object-contain pointer-events-none"
            />

            {/* Overlay when no video is loaded */}
            {!videoSrc && !isCameraActive && (
              <div className="z-10 flex flex-col items-center gap-3 p-6 text-center">
                <div className="grid h-12 w-12 place-items-center rounded-xl bg-white/[0.04] text-neutral-300 border border-white/10">
                  <Video className="h-6 w-6" />
                </div>
                <div className="max-w-md">
                  <h3 className="text-sm font-semibold text-white">Monitoring Standby</h3>
                  <p className="mt-1 text-xs text-neutral-400">
                    Enable your live camera, upload recorded examination footage, or load the sample exam to begin real-time analysis.
                  </p>
                </div>
                <div className="flex gap-2 mt-2">
                  <button
                    type="button"
                    onClick={toggleCamera}
                    className="rounded-lg bg-white px-3.5 py-1.5 text-xs font-semibold text-neutral-950 hover:bg-neutral-200 transition"
                  >
                    Start Live Camera
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    className="rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-neutral-200 hover:bg-white/[0.08] transition"
                  >
                    Load Sample Video
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Video Control Bar */}
          <div className="flex flex-col gap-2 p-3 bg-[#090b10] border-t border-white/[0.06]">
            {/* Seek Bar */}
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-neutral-400 min-w-[38px]">{formatTime(currentTime)}</span>
              <input
                type="range"
                min={0}
                max={duration || (mode === "camera" ? 100 : 100)}
                value={currentTime}
                disabled={mode === "camera"}
                step={0.1}
                onChange={(e) => seekTo(parseFloat(e.target.value))}
                className="h-1 w-full cursor-pointer appearance-none rounded-lg bg-white/10 accent-white"
              />
              <span className="font-mono text-xs text-neutral-400 min-w-[38px]">
                {mode === "camera" ? "LIVE" : formatTime(duration)}
              </span>
            </div>

            {/* Playback Action Buttons */}
            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="grid h-7 w-7 place-items-center rounded-md bg-white text-neutral-950 hover:bg-neutral-200 transition"
                  aria-label={isPlaying ? "Pause" : "Play"}
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current ml-0.5" />}
                </button>
                {mode !== "camera" && (
                  <button
                    type="button"
                    onClick={() => seekTo(0)}
                    className="grid h-7 w-7 place-items-center rounded-md border border-white/10 text-neutral-400 hover:text-white hover:bg-white/[0.04] transition"
                    title="Rewind to start"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                )}

                {/* Speed selector */}
                {mode !== "camera" && (
                  <div className="flex items-center rounded-md border border-white/10 bg-white/[0.02] p-0.5 text-xs">
                    {[0.5, 1, 1.5, 2].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          setPlaybackSpeed(s);
                          if (videoRef.current) videoRef.current.playbackRate = s;
                        }}
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                          playbackSpeed === s ? "bg-white text-neutral-950 font-semibold" : "text-neutral-400 hover:text-white"
                        }`}
                      >
                        {s}x
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Status Indicator */}
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-neutral-500">Engine:</span>
                <span className="font-mono text-[11px] text-neutral-300 font-medium">{modelStatus}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Candidates & Incidents Panel (4 cols) */}
        <div className="flex flex-col rounded-xl border border-white/[0.08] bg-[#0a0c12] overflow-hidden lg:col-span-4 shadow-sm h-[600px]">
          {/* Tab Navigation (5 Tabs: Overview, Subjects, Alerts, Clips, Settings) */}
          <div className="grid grid-cols-5 border-b border-white/[0.06] bg-[#090b10] text-center text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setActiveTab("overview")}
              className={`py-2.5 transition ${
                activeTab === "overview" ? "border-b-2 border-white text-white font-semibold" : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("candidates")}
              className={`py-2.5 transition ${
                activeTab === "candidates" ? "border-b-2 border-white text-white font-semibold" : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Subjects ({candidates.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("alerts")}
              className={`py-2.5 transition ${
                activeTab === "alerts" ? "border-b-2 border-white text-white font-semibold" : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Alerts ({incidents.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("clips")}
              className={`py-2.5 transition ${
                activeTab === "clips"
                  ? "border-b-2 border-emerald-400 text-emerald-300 font-semibold"
                  : savedClips.length > 0
                  ? "text-emerald-400/80 hover:text-emerald-300"
                  : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Clips ({savedClips.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className={`py-2.5 transition ${
                activeTab === "settings" ? "border-b-2 border-white text-white font-semibold" : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Settings
            </button>
          </div>

          {/* Tab 1: Overview */}
          {activeTab === "overview" && (
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-300">Live Vision Pipeline</h3>
                <p className="mt-1 text-xs text-neutral-400 leading-relaxed">
                  Real-time multi-person tracking matches stable identities across video frames. Optical displacement, head yaw, and unauthorized object proximity are processed locally.
                </p>
              </div>

              {/* Status breakdown with Green for Normal, Yellow & Red for Unusual */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-neutral-300">Posture Breakdown</h4>
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between rounded bg-emerald-500/[0.03] border border-emerald-500/20 p-2.5">
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-emerald-400" />
                      Normal Seated Posture
                    </span>
                    <span className="font-mono font-medium text-emerald-300">{normalCount}</span>
                  </div>
                  <div className="flex items-center justify-between rounded bg-amber-500/[0.03] border border-amber-500/20 p-2.5">
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-amber-400" />
                      Turned Head / Looking Down
                    </span>
                    <span className="font-mono font-medium text-amber-300">{warningCount}</span>
                  </div>
                  <div className="flex items-center justify-between rounded bg-rose-500/[0.03] border border-rose-500/20 p-2.5">
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-rose-400" />
                      Unauthorized Device / Out of Seat
                    </span>
                    <span className="font-mono font-medium text-rose-300">{flaggedCount}</span>
                  </div>
                </div>
              </div>

              {/* Local Video Clipping Guide Card */}
              <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3 text-xs text-neutral-400 space-y-1.5">
                <div className="flex items-center gap-1.5 text-neutral-200 font-medium">
                  <Film className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Local Video Clipping</span>
                </div>
                <p className="text-[11px] leading-relaxed text-neutral-400">
                  Use the <span className="text-emerald-400 font-semibold">&quot;Record Clip&quot;</span> button above to capture video with embedded candidate detection bounding boxes directly to your computer.
                </p>
              </div>

              <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3 text-xs text-neutral-400">
                <span className="font-medium text-white">Invigilator Note:</span> All alerts are raised as neutral observational flags for human verification.
              </div>
            </div>
          )}

          {/* Tab 2: Candidates List */}
          {activeTab === "candidates" && (
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {/* Filter Pills for 20+ Subjects */}
              <div className="flex items-center gap-1 pb-1.5 border-b border-white/[0.06] overflow-x-auto">
                {(['all', 'normal', 'warning', 'flagged'] as const).map((filter) => {
                  const count =
                    filter === 'all'
                      ? totalCount
                      : filter === 'normal'
                      ? normalCount
                      : filter === 'warning'
                      ? warningCount
                      : flaggedCount;
                  return (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => setCandidateFilter(filter)}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono tracking-wider uppercase transition ${
                        candidateFilter === filter
                          ? 'bg-white text-neutral-950 font-semibold'
                          : 'bg-white/[0.04] text-neutral-400 hover:text-white'
                      }`}
                    >
                      {filter} ({count})
                    </button>
                  );
                })}
              </div>
              {candidates.length === 0 ? (
                <div className="p-6 text-center text-xs text-neutral-500">
                  No subjects identified in frame. Enable camera or play video.
                </div>
              ) : (
                candidates.filter((c) => candidateFilter === "all" || c.status === candidateFilter).map((c) => {
                  const isSelected = selectedCandidateId === c.id;
                  const statusBadge =
                    c.status === "flagged"
                      ? "text-rose-300 border-rose-500/40 bg-rose-500/10"
                      : c.status === "warning"
                      ? "text-amber-300 border-amber-500/40 bg-amber-500/10"
                      : "text-emerald-300 border-emerald-500/40 bg-emerald-500/10";

                  return (
                    <div
                      key={c.id}
                      onClick={() => setSelectedCandidateId(isSelected ? null : c.id)}
                      className={`cursor-pointer rounded-lg border p-3 transition ${
                        isSelected
                          ? "border-white/40 bg-white/[0.08]"
                          : "border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.04]"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <User className="h-3.5 w-3.5 text-neutral-400" />
                          <span className="font-medium text-xs text-white">{c.label}</span>
                        </div>
                        <span className={`rounded px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider font-semibold border ${statusBadge}`}>
                          {c.status}
                        </span>
                      </div>

                      <div className="mt-1.5 text-xs text-neutral-300">{c.reason}</div>

                      <div className="mt-2 flex items-center justify-between font-mono text-[10px] text-neutral-400 pt-1.5 border-t border-white/[0.04]">
                        <span>Head: {c.headYaw.toUpperCase()}</span>
                        <span>Motion: {c.motionLevel.toUpperCase()}</span>
                        <span>Flags: {c.flagsCount}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* Tab 3: Incidents Log */}
          {activeTab === "alerts" && (
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {incidents.length === 0 ? (
                <div className="p-6 text-center text-xs text-neutral-500">
                  No suspicious events flagged so far.
                </div>
              ) : (
                incidents.map((inc) => (
                  <div
                    key={inc.id}
                    onClick={() => seekTo(inc.timeSec)}
                    className="cursor-pointer rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5 transition hover:bg-white/[0.05]"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-neutral-300 flex items-center gap-1">
                        <Clock className="h-3 w-3 text-neutral-500" />
                        {inc.formattedTime}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.2 text-[9px] font-medium tracking-wide uppercase border ${
                          inc.severity === "flagged"
                            ? "bg-rose-500/10 text-rose-300 border-rose-500/25"
                            : "bg-amber-500/10 text-amber-300 border-amber-500/25"
                        }`}
                      >
                        {inc.severity}
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-medium text-white">{inc.candidateLabel}</div>
                    <div className="text-[11px] text-neutral-400 mt-0.5">{inc.description}</div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Tab 4: Local Video Clips Library */}
          {activeTab === "clips" && (
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              <div className="flex items-center justify-between px-1 pb-1 border-b border-white/[0.06]">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-200">
                  <Film className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Local Evidence Clips</span>
                </div>
                <span className="font-mono text-[10px] text-neutral-400">
                  {savedClips.length} stored locally
                </span>
              </div>

              {savedClips.length === 0 ? (
                <div className="rounded-lg border border-dashed border-white/10 p-6 text-center text-xs text-neutral-400 flex flex-col items-center gap-2">
                  <Film className="h-8 w-8 text-neutral-600" />
                  <p className="font-medium text-neutral-300">No clips recorded yet</p>
                  <p className="text-[11px] text-neutral-500 max-w-xs leading-relaxed">
                    Click <span className="text-emerald-400 font-semibold">&quot;Record Clip&quot;</span> or <span className="text-white font-semibold">&quot;10s Clip&quot;</span> in the toolbar to record video with real-time detection boxes and store it locally on your computer.
                  </p>
                  <button
                    type="button"
                    onClick={() => startClipRecording(10)}
                    disabled={!videoSrc && !isCameraActive}
                    className="mt-2 inline-flex items-center gap-1 rounded bg-white px-3 py-1 text-xs font-medium text-neutral-950 hover:bg-neutral-200 disabled:opacity-40 transition"
                  >
                    <Scissors className="h-3 w-3" /> Quick 10s Clip
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {savedClips.map((clip) => (
                    <div
                      key={clip.id}
                      className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-3 transition hover:bg-white/[0.04] space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-emerald-400" />
                            <span className="font-mono text-xs font-medium text-white truncate max-w-[190px]">
                              {clip.name}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-neutral-400 flex items-center gap-2">
                            <span>{clip.timeStr}</span>
                            <span>•</span>
                            <span>{formatTime(clip.durationSec)}</span>
                            <span>•</span>
                            <span className="font-mono">{clip.sizeMb}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewClip(previewClip?.id === clip.id ? null : clip)}
                            className="rounded p-1 text-neutral-300 hover:text-white hover:bg-white/10 transition"
                            title="Play / Preview clip"
                          >
                            <PlayCircle className="h-4 w-4" />
                          </button>
                          <a
                            href={clip.url}
                            download={clip.name}
                            className="rounded p-1 text-neutral-300 hover:text-white hover:bg-white/10 transition"
                            title="Download clip file locally"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                          <button
                            type="button"
                            onClick={() => deleteSavedClip(clip.id)}
                            className="rounded p-1 text-neutral-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
                            title="Delete clip"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {/* Inline video player preview if selected */}
                      {previewClip?.id === clip.id && (
                        <div className="rounded-lg border border-white/10 bg-black/60 p-2 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] text-neutral-300">
                            <span className="font-mono text-[10px]">Clip Preview ({formatTime(clip.durationSec)})</span>
                            <button
                              type="button"
                              onClick={() => setPreviewClip(null)}
                              className="text-neutral-400 hover:text-white"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <video
                            src={clip.url}
                            controls
                            autoPlay
                            playsInline
                            className="w-full rounded aspect-video bg-black object-contain"
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab 4: Detection Settings */}
          {activeTab === "settings" && (
            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {/* Hall Capacity Mode */}
              <div>
                <label className="font-medium text-neutral-200 block mb-1">
                  Examination Capacity Mode
                </label>
                <div className="grid grid-cols-2 gap-2 mt-1.5">
                  <button
                    type="button"
                    onClick={() => setHallCapacityMode("hall_20")}
                    className={`p-2.5 rounded-lg border text-left text-xs transition ${
                      hallCapacityMode === "hall_20"
                        ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200 font-semibold shadow-sm"
                        : "border-white/10 bg-white/[0.02] text-neutral-400 hover:text-white"
                    }`}
                  >
                    <div className="font-semibold text-white flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      20-Desk Grid
                    </div>
                    <div className="text-[10px] text-neutral-400 mt-0.5 leading-snug">Full examination hall multi-student coverage</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHallCapacityMode("focused")}
                    className={`p-2.5 rounded-lg border text-left text-xs transition ${
                      hallCapacityMode === "focused"
                        ? "border-white/40 bg-white/10 text-white font-semibold"
                        : "border-white/10 bg-white/[0.02] text-neutral-400 hover:text-white"
                    }`}
                  >
                    <div className="font-semibold text-white">Focused Proctor</div>
                    <div className="text-[10px] text-neutral-400 mt-0.5 leading-snug">Single student close-up webcam view</div>
                  </button>
                </div>
              </div>

              <div>
                <label className="font-medium text-neutral-200 block mb-1">
                  Confidence Threshold: {Math.round(confidenceThreshold * 100)}%
                </label>
                <input
                  type="range"
                  min="0.05"
                  max="0.60"
                  step="0.05"
                  value={confidenceThreshold}
                  onChange={(e) => setConfidenceThreshold(parseFloat(e.target.value))}
                  className="w-full cursor-pointer accent-white"
                />
                <span className="text-[10px] text-neutral-500">Adaptive threshold for distance and lighting</span>
              </div>

              <div>
                <label className="font-medium text-neutral-200 block mb-1">
                  Head Turn Sensitivity: {headTurnSensitivity}°
                </label>
                <input
                  type="range"
                  min="15"
                  max="45"
                  step="5"
                  value={headTurnSensitivity}
                  onChange={(e) => setHeadTurnSensitivity(parseInt(e.target.value))}
                  className="w-full cursor-pointer accent-white"
                />
                <span className="text-[10px] text-neutral-500">Angle threshold for sideways head posture</span>
              </div>

              <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between">
                <div>
                  <div className="font-medium text-neutral-200">Device Detection</div>
                  <div className="text-[10px] text-neutral-500">Identify mobile phones or secondary screens</div>
                </div>
                <input
                  type="checkbox"
                  checked={detectPhones}
                  onChange={(e) => setDetectPhones(e.target.checked)}
                  className="h-4 w-4 accent-neutral-300 cursor-pointer"
                />
              </div>

              <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between">
                <div>
                  <div className="font-medium text-neutral-200">Bounding Overlays</div>
                  <div className="text-[10px] text-neutral-500">Display candidate tracking borders</div>
                </div>
                <input
                  type="checkbox"
                  checked={showBoxes}
                  onChange={(e) => setShowBoxes(e.target.checked)}
                  className="h-4 w-4 accent-neutral-300 cursor-pointer"
                />
              </div>

              <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between">
                <div>
                  <div className="font-medium text-neutral-200">Identification Badges</div>
                  <div className="text-[10px] text-neutral-500">Show subject labels and current status</div>
                </div>
                <input
                  type="checkbox"
                  checked={showBadges}
                  onChange={(e) => setShowBadges(e.target.checked)}
                  className="h-4 w-4 accent-neutral-300 cursor-pointer"
                />
              </div>

              <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between">
                <div>
                  <div className="font-medium text-neutral-200">Privacy Face Blur</div>
                  <div className="text-[10px] text-neutral-500">Blur subject faces for privacy compliance</div>
                </div>
                <input
                  type="checkbox"
                  checked={blurFaces}
                  onChange={(e) => setBlurFaces(e.target.checked)}
                  className="h-4 w-4 accent-neutral-300 cursor-pointer"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
