"""Person tracking + head pose + object association + annotation.

Heavy imports (cv2, ultralytics, mediapipe) are lazy so the API can boot and
serve pre-computed sessions on machines without the CV wheels installed.
"""
from __future__ import annotations

import base64
import math
import os
import threading
from dataclasses import dataclass, field
from typing import Callable, Iterable

from .config import ANTHROPIC_API_KEY, ANTHROPIC_MODEL, OUTPUT_DIR, SNAPSHOT_DIR, RuleConfig
from .rules import Observation, RuleEngine, status_at

PERSON_CLASS = 0
PHONE_CLASS = 67
BOOK_CLASSES = {73, 63, 64, 66}  # book, laptop, mouse(ish), keyboard
TRACKED_CLASSES = [PERSON_CLASS, PHONE_CLASS, *sorted(BOOK_CLASSES)]


@dataclass
class Detection:
    track_id: int
    bbox: tuple[float, float, float, float]  # x1, y1, x2, y2 (pixels)
    phone: bool = False
    book: bool = False
    yaw: float = 0.0
    pitch: float = 0.0
    out_of_seat: bool = False


@dataclass
class AnalysisResult:
    duration_sec: float
    overlay: list[dict] = field(default_factory=list)
    students: list[dict] = field(default_factory=list)
    events: list[dict] = field(default_factory=list)
    annotated_path: str | None = None


def resolve_device() -> str:
    try:
        import torch  # type: ignore

        return "0" if torch.cuda.is_available() else "cpu"
    except Exception:  # pragma: no cover - torch optional
        return "cpu"


class HeadPoseEstimator:
    """MediaPipe face mesh + solvePnP -> yaw / pitch in degrees."""

    MODEL_POINTS = [
        (0.0, 0.0, 0.0),
        (0.0, -63.6, -12.5),
        (-43.3, 32.7, -26.0),
        (43.3, 32.7, -26.0),
        (-28.9, -28.9, -24.1),
        (28.9, -28.9, -24.1),
    ]
    LANDMARKS = [1, 199, 33, 263, 61, 291]

    def __init__(self) -> None:
        self._mesh = None

    def _ensure(self) -> bool:
        if self._mesh is not None:
            return True
        try:
            import mediapipe as mp  # type: ignore

            self._mesh = mp.solutions.face_mesh.FaceMesh(
                static_image_mode=True, max_num_faces=1, refine_landmarks=False,
                min_detection_confidence=0.4,
            )
            return True
        except Exception:
            self._mesh = None
            return False

    def estimate(self, crop) -> tuple[float, float] | None:
        if not self._ensure():
            return None
        import cv2  # type: ignore
        import numpy as np  # type: ignore

        try:
            rgb = cv2.cvtColor(crop, cv2.COLOR_BGR2RGB)
            result = self._mesh.process(rgb)  # type: ignore[union-attr]
            if not result.multi_face_landmarks:
                return None
            h, w = crop.shape[:2]
            landmarks = result.multi_face_landmarks[0].landmark
            image_points = np.array(
                [(landmarks[i].x * w, landmarks[i].y * h) for i in self.LANDMARKS],
                dtype="double",
            )
            focal = float(w)
            camera = np.array([[focal, 0, w / 2], [0, focal, h / 2], [0, 0, 1]], dtype="double")
            ok, rotation, _ = cv2.solvePnP(
                np.array(self.MODEL_POINTS, dtype="double"),
                image_points,
                camera,
                np.zeros((4, 1)),
                flags=cv2.SOLVEPNP_ITERATIVE,
            )
            if not ok:
                return None
            matrix, _ = cv2.Rodrigues(rotation)
            sy = math.sqrt(matrix[0, 0] ** 2 + matrix[1, 0] ** 2)
            pitch = math.degrees(math.atan2(-matrix[2, 0], sy))
            yaw = math.degrees(math.atan2(matrix[1, 0], matrix[0, 0]))
            return yaw, pitch
        except Exception:
            return None


class ExamAnalyzer:
    """Runs the detection pipeline over a file or a live stream URL."""

    def __init__(self, rules: RuleConfig | None = None, model_path: str | None = None) -> None:
        self.rules = rules or RuleConfig()
        self.model_path = model_path or os.getenv("MODEL_PATH", "yolov8n.pt")
        self._model = None
        self.head_pose = HeadPoseEstimator()

    @property
    def model(self):
        if self._model is None:
            from ultralytics import YOLO  # type: ignore

            self._model = YOLO(self.model_path)
            try:
                self._model.to(resolve_device())
            except Exception:
                pass
        return self._model

    # ------------------------------------------------------------------
    def track_frame(self, frame) -> list[Detection]:
        results = self.model.track(
            frame,
            persist=True,
            tracker="bytetrack.yaml",
            verbose=False,
            classes=TRACKED_CLASSES,
            conf=0.25,
            iou=0.35,
        )
        detections: list[Detection] = []
        phones: list[tuple[float, float, float, float]] = []
        if not results:
            return detections
        boxes = results[0].boxes
        if boxes is None or len(boxes) == 0:
            return detections
        track_ids = boxes.id.tolist() if boxes.id is not None else list(range(1, len(boxes) + 1))
        cls_list = boxes.cls.tolist() if boxes.cls is not None else [0] * len(boxes)
        xyxy_list = boxes.xyxy.tolist() if boxes.xyxy is not None else []
        raw = []
        for box, track_id, cls in zip(xyxy_list, track_ids, cls_list):
            raw.append((int(track_id), [float(v) for v in box], int(cls)))
        persons = [(tid, box) for tid, box, cls in raw if cls == PERSON_CLASS]
        for tid, box, cls in raw:
            if cls == PHONE_CLASS:
                phones.append((box[0], box[1], box[2], box[3]))
        for track_id, box in persons:
            det = Detection(track_id=track_id, bbox=(box[0], box[1], box[2], box[3]))
            for phone in phones:
                cx, cy = (phone[0] + phone[2]) / 2, (phone[1] + phone[3]) / 2
                if box[0] - 30 < cx < box[2] + 30 and box[1] - 30 < cy < box[3] + 60:
                    det.phone = True
            detections.append(det)
        return detections

    def _observe(self, detections: list[Detection], frame, duration: float) -> list[Observation]:
        observations: list[Observation] = []
        height, width = frame.shape[:2]
        for det in detections:
            x1, y1, x2, y2 = det.bbox
            w = max(1.0, x2 - x1)
            h = max(1.0, y2 - y1)
            crop_h = int(min(h, height))
            crop = frame[int(y1): int(y1 + crop_h), int(x1): int(x1 + w)]
            pose = self.head_pose.estimate(crop) if crop.size else None
            if pose:
                det.yaw, det.pitch = pose
            det.out_of_seat = (y2 / max(height, 1)) < 0.55 or h > height * 0.4
            observations.append(
                Observation(
                    student_id=f"S{det.track_id}",
                    label=f"Student {det.track_id}",
                    head_yaw=det.yaw,
                    head_pitch=det.pitch,
                    bbox={"x": x1 / width, "y": y1 / height, "w": w / width, "h": h / height},
                    standing=det.out_of_seat,
                    out_of_seat=det.out_of_seat,
                    phone_visible=det.phone,
                )
            )
        # nearest-neighbour proximity, normalised by frame diagonal
        diagonal = math.hypot(width, height)
        for obs in observations:
            cx = obs.bbox["x"] + obs.bbox["w"] / 2
            cy = obs.bbox["y"] + obs.bbox["h"] / 2
            best = None
            for other in observations:
                if other is obs:
                    continue
                ox = other.bbox["x"] + other.bbox["w"] / 2
                oy = other.bbox["y"] + other.bbox["h"] / 2
                distance = math.hypot(ox - cx, oy - cy)
                if best is None or distance < best[0]:
                    best = (distance, other.student_id)
            if best:
                obs.nearest_distance, obs.nearest_student_id = best
            # Determine if head yaw is directed toward the nearest neighbor.
            # If so, mark a special field so the rule engine can escalate to red.
            if best and obs.nearest_distance is not None:
                nearest_other = next((o for o in observations if o.student_id == best[1]), None)
                if nearest_other:
                    n_cx = nearest_other.bbox["x"] + nearest_other.bbox["w"] / 2
                    neighbor_on_right = n_cx > cx
                    # yaw > 0 → face turned right; yaw < 0 → face turned left
                    gaze_toward_neighbor = (
                        neighbor_on_right and obs.head_yaw > 15
                    ) or (
                        not neighbor_on_right and obs.head_yaw < -15
                    )
                    # Store on observation so the rule engine can read it
                    obs.gazing_at_neighbor = gaze_toward_neighbor and obs.nearest_distance < 0.35
                else:
                    obs.gazing_at_neighbor = False
            else:
                obs.gazing_at_neighbor = False
        del duration
        return observations

    # ------------------------------------------------------------------
    def analyze(
        self,
        video_source: str | int,
        progress_cb: Callable[[int], None] | None = None,
        title_prefix: str = "session",
        blur_faces: bool | None = None,
        keep_video: bool = True,
    ) -> AnalysisResult:
        import cv2  # type: ignore
        import numpy as np  # type: ignore

        blur = self.rules.blur_faces if blur_faces is None else blur_faces
        capture = cv2.VideoCapture(video_source)
        if not capture.isOpened():
            raise RuntimeError(f"Could not open video source: {video_source}")
        native_fps = capture.get(cv2.CAP_PROP_FPS) or 25.0
        total_frames = int(capture.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        step = max(1, int(round(native_fps / max(self.rules.fps, 1))))
        duration = total_frames / native_fps if total_frames else 0.0

        engine = RuleEngine(self.rules)
        result = AnalysisResult(duration_sec=round(duration, 2))
        sample_index = 0
        width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        writer = None
        if keep_video and width and height:
            path = OUTPUT_DIR / f"{title_prefix}-annotated.mp4"
            writer = cv2.VideoWriter(
                str(path), cv2.VideoWriter_fourcc(*"mp4v"), max(self.rules.fps, 1), (width, height)
            )
            result.annotated_path = str(path)

        flags_by_student: dict[str, list[dict]] = {}
        all_students: dict[str, str] = {}
        second_boxes: dict[int, list[dict]] = {}
        frame_index = 0
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            if frame_index % step != 0:
                frame_index += 1
                continue
            t = frame_index / native_fps
            sec_key = int(t)
            detections = self.track_frame(frame)
            observations = self._observe(detections, frame, duration)
            for obs in observations:
                all_students[obs.student_id] = obs.label or f"Student {obs.student_id.lstrip('S')}"
            
            # Record real bounding boxes for this second
            current_boxes = []
            for obs in observations:
                current_boxes.append({
                    "id": obs.student_id,
                    "label": obs.label or f"Student {obs.student_id.lstrip('S')}",
                    "x": round(obs.bbox["x"], 4),
                    "y": round(obs.bbox["y"], 4),
                    "w": round(obs.bbox["w"], 4),
                    "h": round(obs.bbox["h"], 4),
                    "yaw": round(obs.head_yaw, 1),
                    "pitch": round(obs.head_pitch, 1),
                })
            second_boxes[sec_key] = current_boxes

            flags = engine.process(t, observations)
            for flag in flags:
                snapshot = self._write_snapshot(frame, flag, observations, blur, sample_index)
                sample_index += 1
                flags_by_student.setdefault(flag.student_id, []).append(
                    {"videoTimeSec": flag.video_time_sec, "weight": flag.weight, "dismissed": False}
                )
                result.events.append(
                    {
                        "studentKey": flag.student_id,
                        "studentLabel": flag.student_label,
                        "code": flag.code,
                        "reason": flag.reason,
                        "severity": flag.severity,
                        "weight": flag.weight,
                        "videoTimeSec": flag.video_time_sec,
                        "windowStart": flag.window_start,
                        "windowEnd": flag.window_end,
                        "details": flag.details,
                        "bbox": flag.bbox,
                        "snapshotPath": snapshot,
                    }
                )
            if writer is not None:
                writer.write(self.annotate(frame, observations, flags_by_student))
            if int(t) % 1 == 0 and progress_cb and total_frames:
                progress_cb(min(99, int((frame_index / total_frames) * 100)))
            frame_index += 1

        capture.release()
        if writer is not None:
            writer.release()
        if isinstance(video_source, str) and os.path.exists(str(video_source)):
            result.duration_sec = round(duration or 0, 2)

        # Build candidate list with EVERY student detected in video
        tracked_keys = sorted(all_students.keys())
        result.students = [
            {
                "id": key,
                "label": all_students.get(key, f"Student {key.lstrip('S')}"),
                "seat": "—",
                "status": status_at(duration, flags_by_student.get(key, []), self.rules),
            }
            for key in tracked_keys
        ]
        result.overlay = self._build_overlay(result.events, duration, flags_by_student, second_boxes)
        if progress_cb:
            progress_cb(100)
        return result

    # ------------------------------------------------------------------
    def _write_snapshot(self, frame, flag, observations, blur: bool, index: int) -> str | None:
        try:
            import cv2  # type: ignore

            image = self.annotate(frame, observations, {flag.student_id: [{
                "videoTimeSec": flag.video_time_sec, "weight": flag.weight, "dismissed": False,
            }]})
            if blur:
                image = blur_faces(image, observations)
            path = SNAPSHOT_DIR / f"{flag.student_id}-{int(flag.video_time_sec * 10)}-{index}.jpg"
            cv2.imwrite(str(path), image)
            return str(path)
        except Exception:
            return None

    def _build_overlay(self, events, duration, flags_by_student, second_boxes=None) -> list[dict]:
        frames = []
        second_boxes = second_boxes or {}
        last_seen_boxes: dict[str, dict] = {}

        for second in range(0, int(duration) + 1):
            boxes = []
            if second in second_boxes:
                for b in second_boxes[second]:
                    sid = b["id"]
                    status = status_at(second, flags_by_student.get(sid, []), self.rules)
                    active = [e for e in events if e["studentKey"] == sid and e["videoTimeSec"] <= second]
                    box_item = {
                        "id": sid,
                        "label": b["label"],
                        "x": b["x"],
                        "y": b["y"],
                        "w": b["w"],
                        "h": b["h"],
                        "status": status,
                        "reason": active[-1]["reason"] if active and status != "blue" else None,
                    }
                    last_seen_boxes[sid] = box_item
                    boxes.append(box_item)
            else:
                # Use last known real positions
                for sid, prev in last_seen_boxes.items():
                    status = status_at(second, flags_by_student.get(sid, []), self.rules)
                    boxes.append({**prev, "status": status})

            frames.append({"t": second, "boxes": boxes})
        return frames

    @staticmethod
    def annotate(frame, observations: Iterable[Observation], flags_by_student) -> "object":
        import cv2  # type: ignore
        import numpy as np  # type: ignore

        image = np.array(frame, copy=True)
        palette = {"blue": (245, 158, 11), "yellow": (36, 191, 251), "red": (110, 110, 251)}
        height, width = image.shape[:2]
        for obs in observations:
            t = max((flag["videoTimeSec"] for flag in flags_by_student.get(obs.student_id, [])), default=0)
            status = status_at(
                max(t, 0), flags_by_student.get(obs.student_id, [])
            )
            color = palette.get(status, palette["blue"])
            x1, y1 = int(obs.bbox["x"] * width), int(obs.bbox["y"] * height)
            x2, y2 = int((obs.bbox["x"] + obs.bbox["w"]) * width), int((obs.bbox["y"] + obs.bbox["h"]) * height)
            cv2.rectangle(image, (x1, y1), (x2, y2), color, 2)
            label = f"{obs.label or obs.student_id} [{status}]"
            cv2.rectangle(image, (x1, max(0, y1 - 18)), (x1 + 9 * len(label), y1), color, -1)
            cv2.putText(
                image, label, (x1 + 3, max(12, y1 - 5)), cv2.FONT_HERSHEY_SIMPLEX, 0.42,
                (10, 16, 26), 1, cv2.LINE_AA,
            )
        return image


def blur_faces(image, observations: Iterable[Observation]):
    """Blur the upper third of every person box (face region) for privacy."""
    import cv2  # type: ignore

    height, width = image.shape[:2]
    for obs in observations:
        x1 = int(obs.bbox["x"] * width)
        y1 = int(obs.bbox["y"] * height)
        w = int(obs.bbox["w"] * width)
        h = int(obs.bbox["h"] * height)
        fx1, fy1 = max(0, x1 + int(w * 0.2)), max(0, y1)
        fx2, fy2 = min(width, x1 + int(w * 0.8)), min(height, y1 + int(h * 0.35))
        if fx2 > fx1 and fy2 > fy1:
            region = image[fy1:fy2, fx1:fx2]
            image[fy1:fy2, fx1:fx2] = cv2.GaussianBlur(region, (31, 31), 0)
    return image


def read_stream_in_background(url: str, session_id: str, rules: RuleConfig, on_event: Callable[[dict], None]):
    """Read an RTSP/HTTP stream in a daemon thread (CCTV mode)."""

    def runner() -> None:
        analyzer = ExamAnalyzer(rules)
        try:
            result = analyzer.analyze(url, title_prefix=session_id, keep_video=False)
            for event in result.events:
                on_event(event)
        except Exception as exc:  # pragma: no cover - hardware dependent
            print(f"[stream {session_id}] stopped: {exc}")

    thread = threading.Thread(target=runner, daemon=True, name=f"rtsp-{session_id}")
    thread.start()
    return thread


def second_opinion(event_row, snapshot_path: str | None) -> dict:
    """Optional Claude vision description. Gracefully degrades without a key."""
    disclaimer = "AI assistance only. Final decision rests with the invigilator."
    if not ANTHROPIC_API_KEY:
        return {"status": "unavailable", "opinion": None, "model": None, "disclaimer": disclaimer,
                "message": "ANTHROPIC_API_KEY is not configured; skipped."}
    try:
        import anthropic  # type: ignore

        client = anthropic.Anthropic(api_key=ANTHROPIC_API_KEY)
        content: list[dict] = []
        if snapshot_path and os.path.exists(snapshot_path):
            with open(snapshot_path, "rb") as handle:
                encoded = base64.b64encode(handle.read()).decode("utf-8")
            content.append(
                {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": encoded}}
            )
        content.append(
            {
                "type": "text",
                "text": (
                    f"Flag for human review: {event_row.reason}. Severity {event_row.severity}. "
                    f"Timestamp {event_row.video_time_sec:.1f}s. Track {event_row.student_label}. "
                    f"Rule detail: {event_row.details}. Describe only what is visible and whether the "
                    "behaviour could be innocent (thinking, stretching, reading the paper). Never accuse."
                ),
            }
        )
        message = client.messages.create(
            model=ANTHROPIC_MODEL,
            max_tokens=420,
            temperature=0.2,
            system=(
                "You are a neutral exam-invigilation review assistant. Never accuse anyone, never infer "
                "intent or emotion, never recommend disciplinary action. Three short factual bullets."
            ),
            messages=[{"role": "user", "content": content}],
        )
        text = "".join(block.text for block in message.content if getattr(block, "type", "") == "text")
        return {"status": "ready", "opinion": text.strip(), "model": ANTHROPIC_MODEL,
                "disclaimer": disclaimer}
    except Exception as exc:  # pragma: no cover - network dependent
        return {"status": "error", "opinion": None, "model": ANTHROPIC_MODEL,
                "disclaimer": disclaimer, "message": str(exc)}
