"""ExamGuard AI — FastAPI CV service.

Run:  uvicorn app.main:app --reload --port 8000
Docs: http://localhost:8000/docs
"""
from __future__ import annotations

import base64
import json
import threading
import uuid
from pathlib import Path
from typing import Any

from fastapi import BackgroundTasks, Depends, FastAPI, File, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session as OrmSession

from .config import CORS_ORIGINS, DATA_DIR, OUTPUT_DIR, SAMPLE_VIDEO, SNAPSHOT_DIR, RuleConfig
from .database import SessionLocal, get_db, init_db
from .demo import build_demo_session
from .models import Event, Session, Settings, Student
from .pipeline import ExamAnalyzer, read_stream_in_background, second_opinion
from .rules import status_at

app = FastAPI(title="ExamGuard AI — CV service", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS + ["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

MEDIA_ROOT = DATA_DIR
DEMO_JSON = DATA_DIR / "demo_session.json"
SEED_VIDEO = DATA_DIR / "demo_seed.mp4"


def get_rules(db: OrmSession) -> RuleConfig:
    row = db.get(Settings, "default")
    return RuleConfig.from_dict(row.config) if row else RuleConfig()


def event_dict(event: Event) -> dict[str, Any]:
    return {
        "id": event.id,
        "sessionId": event.session_id,
        "studentKey": event.student_key,
        "studentLabel": event.student_label,
        "code": event.code,
        "reason": event.reason,
        "severity": event.severity,
        "weight": event.weight,
        "videoTimeSec": event.video_time_sec,
        "windowStart": event.window_start,
        "windowEnd": event.window_end,
        "details": event.details,
        "bbox": event.bbox,
        "snapshotUrl": f"/media/{Path(event.snapshot_path).name}" if event.snapshot_path else None,
        "status": event.status,
        "notes": event.notes,
        "reviewer": event.reviewer,
        "aiOpinion": event.ai_opinion,
        "aiModel": event.ai_model,
        "aiStatus": event.ai_status,
    }


def session_summary(session: Session) -> dict[str, Any]:
    return {
        "id": session.id,
        "title": session.title,
        "source": session.source,
        "engine": session.engine,
        "status": session.status,
        "durationSec": session.duration_sec,
        "fps": session.fps,
        "progress": session.progress,
        "studentCount": len(session.students),
        "flagCount": len(session.events),
        "reviewedCount": sum(1 for event in session.events if event.status != "pending"),
        "annotatedUrl": f"/media/{Path(session.annotated_path).name}" if session.annotated_path else None,
        "details": session.details or {},
    }


def session_detail(session: Session) -> dict[str, Any]:
    payload = session_summary(session)
    payload.update(
        {
            "students": [
                {"key": student.student_key, "label": student.label, "seat": student.seat,
                 "status": student.status}
                for student in session.students
            ],
            "events": [event_dict(event) for event in sorted(session.events, key=lambda e: e.video_time_sec)],
            "overlay": session.overlay or [],
            "sourceUrl": session.source_url,
        }
    )
    return payload


def persist_analysis(session_id: str, result, poster: str | None = None) -> None:
    db = SessionLocal()
    try:
        session = db.get(Session, session_id)
        if not session:
            return
        session.status = "ready"
        session.progress = 100
        session.duration_sec = result.duration_sec
        session.annotated_path = result.annotated_path
        session.overlay = result.overlay
        session.details = {**(session.details or {}), "poster": poster}
        for student in result.students:
            db.add(Student(session_id=session_id, student_key=student["id"], label=student["label"],
                           seat=student["seat"], status=student["status"]))
        for item in result.events:
            db.add(Event(
                session_id=session_id, student_key=item["studentKey"], student_label=item["studentLabel"],
                code=item["code"], reason=item["reason"], severity=item["severity"], weight=item["weight"],
                video_time_sec=item["videoTimeSec"], window_start=item["windowStart"],
                window_end=item["windowEnd"], details=item["details"], bbox=item["bbox"],
                snapshot_path=item.get("snapshotPath"),
            ))
        db.commit()
    finally:
        db.close()


def run_analysis(video_path: str, session_id: str) -> None:
    db = SessionLocal()
    try:
        rules = get_rules(db)
        session = db.get(Session, session_id)
        if session:
            session.status = "processing"
            db.commit()
    finally:
        db.close()

    def progress(value: int) -> None:
        local = SessionLocal()
        try:
            row = local.get(Session, session_id)
            if row:
                row.progress = value
                row.status = "processing" if value < 100 else "ready"
                local.commit()
        finally:
            local.close()

    try:
        analyzer = ExamAnalyzer(rules)
        result = analyzer.analyze(video_path, progress_cb=progress, title_prefix=session_id)
        persist_analysis(session_id, result)
    except Exception as exc:  # pragma: no cover
        local = SessionLocal()
        try:
            row = local.get(Session, session_id)
            if row:
                row.status = "failed"
                row.details = {**(row.details or {}), "error": str(exc)}
                local.commit()
        finally:
            local.close()


def seed_demo(db: OrmSession) -> None:
    if db.scalar(select(Session).where(Session.source == "demo")):
        return
    payload = json.loads(DEMO_JSON.read_text(encoding="utf-8")) if DEMO_JSON.exists() else build_demo_session()
    session = Session(
        id="demo-hall-a",
        title=payload["title"],
        source="demo",
        engine="simulated",
        status="ready",
        duration_sec=payload["durationSec"],
        fps=payload["fps"],
        progress=100,
        overlay=payload["overlay"],
        details={"demo": True, "precomputed": True},
    )
    db.add(session)
    db.flush()
    for student in payload["students"]:
        db.add(Student(session_id=session.id, student_key=student["id"], label=student["label"],
                       seat=student["seat"], status=student["status"]))
    for item in payload["events"]:
        db.add(Event(
            session_id=session.id, student_key=item["studentKey"], student_label=item["studentLabel"],
            code=item["code"], reason=item["reason"], severity=item["severity"], weight=item["weight"],
            video_time_sec=item["videoTimeSec"], window_start=item["windowStart"],
            window_end=item["windowEnd"], details=item["details"], bbox=item["bbox"],
        ))
    db.commit()


@app.on_event("startup")
def on_startup() -> None:
    init_db()
    db = SessionLocal()
    try:
        seed_demo(db)
    finally:
        db.close()
    if SAMPLE_VIDEO.exists():
        threading.Thread(target=_process_sample, daemon=True).start()


def _process_sample() -> None:
    session_id = "demo-real"
    db = SessionLocal()
    try:
        if not db.get(Session, session_id):
            db.add(Session(id=session_id, title="Demo · real pipeline on demo_exam.mp4",
                           source="demo", engine="yolo+mediapipe", status="processing"))
            db.commit()
    finally:
        db.close()
    run_analysis(str(SAMPLE_VIDEO), session_id)


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"ok": True, "service": "examguard-cv", "sample_video": SAMPLE_VIDEO.exists()}


@app.get("/api/settings")
def read_settings(db: OrmSession = Depends(get_db)) -> dict[str, Any]:
    return {"ok": True, "config": get_rules(db).to_dict()}


@app.put("/api/settings")
def write_settings(payload: dict[str, Any], db: OrmSession = Depends(get_db)) -> dict[str, Any]:
    merged = RuleConfig.from_dict({**get_rules(db).to_dict(), **payload.get("config", payload)})
    row = db.get(Settings, "default") or Settings(id="default")
    row.config = merged.to_dict()
    db.merge(row)
    db.commit()
    return {"ok": True, "config": merged.to_dict()}


@app.get("/api/sessions")
def list_sessions(db: OrmSession = Depends(get_db)) -> dict[str, Any]:
    rows = db.scalars(select(Session).order_by(Session.created_at.desc())).all()
    return {"ok": True, "sessions": [session_summary(row) for row in rows]}


@app.get("/api/sessions/{session_id}")
def get_session(session_id: str, db: OrmSession = Depends(get_db)) -> dict[str, Any]:
    session = db.get(Session, session_id)
    if not session:
        raise HTTPException(404, "Session not found")
    return {"ok": True, "session": session_detail(session), "rules": get_rules(db).to_dict()}


@app.delete("/api/sessions/{session_id}")
def delete_session(session_id: str, db: OrmSession = Depends(get_db)) -> dict[str, Any]:
    session = db.get(Session, session_id)
    if not session:
        raise HTTPException(404, "Session not found")
    for path in (session.video_path, session.annotated_path):
        if path and Path(path).exists():
            Path(path).unlink(missing_ok=True)
    db.delete(session)
    db.commit()
    return {"ok": True}


@app.post("/api/demo")
def create_demo(db: OrmSession = Depends(get_db)) -> dict[str, Any]:
    seed_demo(db)
    session = db.scalar(select(Session).where(Session.source == "demo"))
    return {"ok": True, "sessionId": session.id if session else None}


@app.post("/api/demo/process-sample")
def process_sample(background: BackgroundTasks, db: OrmSession = Depends(get_db)) -> dict[str, Any]:
    if not SAMPLE_VIDEO.exists():
        raise HTTPException(400, f"Place a video at {SAMPLE_VIDEO} first")
    session_id = f"sample-{uuid.uuid4().hex[:8]}"
    db.add(Session(id=session_id, title=f"Sample · {SAMPLE_VIDEO.name}", source="upload",
                   engine="yolo+mediapipe", status="queued"+""))
    db.commit()
    background.add_task(run_analysis, str(SAMPLE_VIDEO), session_id)
    return {"ok": True, "sessionId": session_id}


@app.post("/api/upload")
async def upload_video(background: BackgroundTasks, file: UploadFile = File(...),
                       db: OrmSession = Depends(get_db)) -> dict[str, Any]:
    suffix = Path(file.filename or "upload.mp4").suffix or ".mp4"
    session_id = f"upload-{uuid.uuid4().hex[:8]}"
    target = MEDIA_ROOT / f"{session_id}{suffix}"
    target.write_bytes(await file.read())
    db.add(Session(id=session_id, title=file.filename or session_id, source="upload",
                   engine="yolo+mediapipe", status="queued", video_path=str(target)))
    db.commit()
    background.add_task(run_analysis, str(target), session_id)
    return {"ok": True, "sessionId": session_id}


@app.patch("/api/events/{event_id}")
def review_event(event_id: int, payload: dict[str, Any], db: OrmSession = Depends(get_db)) -> dict[str, Any]:
    event = db.get(Event, event_id)
    if not event:
        raise HTTPException(404, "Event not found")
    if payload.get("status") in {"pending", "confirmed", "dismissed"}:
        event.status = payload["status"]
    if "notes" in payload:
        event.notes = str(payload["notes"])[:2000]
    if "reviewer" in payload:
        event.reviewer = str(payload["reviewer"])[:120]
    db.commit()
    return {"ok": True, "event": event_dict(event)}


@app.post("/api/events/{event_id}/second-opinion")
def event_second_opinion(event_id: int, db: OrmSession = Depends(get_db)) -> dict[str, Any]:
    event = db.get(Event, event_id)
    if not event:
        raise HTTPException(404, "Event not found")
    result = second_opinion(event, event.snapshot_path)
    event.ai_status = result["status"]
    event.ai_opinion = result.get("opinion")
    event.ai_model = result.get("model")
    db.commit()
    return {"ok": True, **result}


@app.get("/api/report/{session_id}")
def report(session_id: str, db: OrmSession = Depends(get_db)) -> dict[str, Any]:
    session = db.get(Session, session_id)
    if not session:
        raise HTTPException(404, "Session not found")
    rules = get_rules(db)
    flags: dict[str, list[dict]] = {}
    for event in session.events:
        flags.setdefault(event.student_key, []).append(
            {"videoTimeSec": event.video_time_sec, "weight": event.weight,
             "dismissed": event.status == "dismissed"}
        )
    confirmed = [event_dict(event) for event in session.events if event.status == "confirmed"]
    return {
        "ok": True,
        "session": session_summary(session),
        "confirmed": confirmed,
        "dismissed": [event_dict(event) for event in session.events if event.status == "dismissed"],
        "pending": [event_dict(event) for event in session.events if event.status == "pending"],
        "students": [
            {"key": student.student_key, "label": student.label, "seat": student.seat,
             "status": status_at(session.duration_sec, flags.get(student.student_key, []), rules)}
            for student in session.students
        ],
        "disclaimer": "Review record only — not a finding of misconduct.",
    }


@app.post("/api/streams")
def connect_stream(payload: dict[str, Any], db: OrmSession = Depends(get_db)) -> dict[str, Any]:
    url = str(payload.get("url", ""))
    if not url.startswith(("rtsp://", "http://", "https://")):
        raise HTTPException(400, "Provide an RTSP or HTTP(S) stream URL")
    session_id = f"rtsp-{uuid.uuid4().hex[:8]}"
    db.add(Session(id=session_id, title=str(payload.get("name") or "CCTV stream"),
                   source="rtsp", engine="yolo+mediapipe", status="live", source_url=url))
    db.commit()
    read_stream_in_background(url, session_id, get_rules(db), on_event=lambda event: None)
    return {"ok": True, "sessionId": session_id}


@app.websocket("/ws/frames/{session_id}")
async def live_frames(websocket: WebSocket, session_id: str) -> None:
    """Browser / phone frame ingest. Returns flags detected on each frame batch."""
    await websocket.accept()
    analyzer = ExamAnalyzer(get_rules(SessionLocal()))
    await websocket.send_json({"type": "ready", "sessionId": session_id,
                              "message": "Send {type:'frame', data:base64-jpeg}"})
    try:
        while True:
            raw = await websocket.receive_text()
            try:
                payload = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if payload.get("type") != "frame":
                continue
            try:
                import cv2  # type: ignore
                import numpy as np  # type: ignore

                binary = base64.b64decode(str(payload.get("data", "")).split(",")[-1])
                frame = cv2.imdecode(np.frombuffer(binary, np.uint8), cv2.IMREAD_COLOR)
                if frame is None:
                    await websocket.send_json({"type": "error", "message": "Undecodable frame"})
                    continue
                observations = analyzer._observe(analyzer.track_frame(frame), frame, 0)
                await websocket.send_json(
                    {
                        "type": "detections",
                        "tracks": [
                            {"id": obs.student_id, "bbox": obs.bbox, "yaw": obs.head_yaw,
                             "pitch": obs.head_pitch, "phone": obs.phone_visible}
                            for obs in observations
                        ],
                    }
                )
            except Exception as exc:  # pragma: no cover
                await websocket.send_json({"type": "error", "message": str(exc)})
    except WebSocketDisconnect:
        return


@app.get("/media/{filename}")
def media(filename: str):
    for directory in (OUTPUT_DIR, SNAPSHOT_DIR, MEDIA_ROOT):
        candidate = (directory / filename).resolve()
        if candidate.exists() and candidate.is_file():
            return FileResponse(candidate)
    raise HTTPException(404, "Media not found")


@app.get("/")
def root() -> dict[str, Any]:
    return {"service": "ExamGuard AI CV worker", "docs": "/docs", "health": "/api/health"}
