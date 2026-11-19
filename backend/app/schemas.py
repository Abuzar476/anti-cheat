"""Pydantic request/response models."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class BBox(BaseModel):
    x: float
    y: float
    w: float
    h: float


class EventOut(BaseModel):
    id: int
    sessionId: str
    studentKey: str
    studentLabel: str
    code: str
    reason: str
    severity: str
    weight: float
    videoTimeSec: float
    windowStart: float
    windowEnd: float
    details: str
    bbox: BBox
    snapshotUrl: str | None = None
    status: str
    notes: str
    reviewer: str
    aiOpinion: str | None = None
    aiModel: str | None = None
    aiStatus: str

    model_config = {"populate_by_name": True}


class StudentOut(BaseModel):
    key: str
    label: str
    seat: str
    status: str


class SessionSummary(BaseModel):
    id: str
    title: str
    source: str
    engine: str
    status: str
    durationSec: float
    fps: float
    progress: int
    studentCount: int
    flagCount: int
    reviewedCount: int
    videoUrl: str | None = None
    annotatedUrl: str | None = None
    details: dict[str, Any] = Field(default_factory=dict)


class SessionDetail(SessionSummary):
    students: list[StudentOut]
    events: list[EventOut]
    overlay: list[Any]
    sourceUrl: str | None = None


class EventReview(BaseModel):
    status: Literal["pending", "confirmed", "dismissed"] | None = None
    notes: str | None = None
    reviewer: str | None = None


class SettingsPayload(BaseModel):
    config: dict[str, Any]


class StreamRequest(BaseModel):
    url: str
    name: str = "CCTV stream"


class LiveFrame(BaseModel):
    type: str = "frame"
    data: str
    t: float | None = None
