"""Runtime configuration for the ExamGuard AI CV service."""
from __future__ import annotations

import os
from dataclasses import dataclass, field, asdict
from pathlib import Path

try:  # optional in minimal environments (e.g. rule-engine unit tests)
    from dotenv import load_dotenv

    load_dotenv()
except ModuleNotFoundError:  # pragma: no cover
    pass

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.getenv("EXAMGUARD_DATA_DIR", BASE_DIR / "data"))
SNAPSHOT_DIR = DATA_DIR / "snapshots"
OUTPUT_DIR = DATA_DIR / "output"
for directory in (DATA_DIR, SNAPSHOT_DIR, OUTPUT_DIR):
    directory.mkdir(parents=True, exist_ok=True)

DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{DATA_DIR / 'examguard.db'}")
MODEL_PATH = os.getenv("MODEL_PATH", "yolov8n.pt")
PROCESSING_FPS = float(os.getenv("PROCESSING_FPS", "5"))
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
    if origin.strip()
]
SAMPLE_VIDEO = Path(os.getenv("SAMPLE_VIDEO", BASE_DIR / "samples" / "demo_exam.mp4"))
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
ANTHROPIC_MODEL = os.getenv("ANTHROPIC_MODEL", "claude-sonnet-4-5")
BLUR_FACES = os.getenv("BLUR_FACES", "true").lower() == "true"


@dataclass
class RuleConfig:
    """Mirrors src/lib/config.ts — keep both in sync."""

    fps: float = PROCESSING_FPS
    head_yaw_threshold: float = 40.0
    head_turn_min_duration: float = 3.0
    looking_down_pitch_threshold: float = 30.0
    looking_down_repeats: int = 3
    looking_down_window_sec: float = 120.0
    phone_min_duration: float = 2.0
    out_of_seat_min_duration: float = 2.0
    proximity_distance_ratio: float = 0.22
    proximity_min_duration: float = 2.0
    status_window_sec: float = 120.0
    cooldown_sec: float = 60.0
    red_score_threshold: float = 3.0
    yellow_score_threshold: float = 1.0
    minor_weight: float = 1.0
    major_weight: float = 3.0
    blur_faces: bool = BLUR_FACES
    save_only_flagged_clips: bool = False
    enable_ai_second_opinion: bool = True

    def to_dict(self) -> dict:
        return asdict(self)

    def weight_for(self, severity: str) -> float:
        return self.major_weight if severity == "major" else self.minor_weight

    @classmethod
    def from_dict(cls, payload: dict) -> "RuleConfig":
        allowed = {f for f in cls.__dataclass_fields__}  # type: ignore[attr-defined]
        return cls(**{k: v for k, v in payload.items() if k in allowed})


DEFAULT_RULES = RuleConfig()
