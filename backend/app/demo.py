"""Deterministic demo session generator (no GPU required).

Feeds a scripted observation stream through the real RuleEngine so the demo
can never contradict the rules. Produces 3 RED, 2 YELLOW and 4 BLUE tracks.
"""
from __future__ import annotations

import math

from .config import RuleConfig
from .rules import Observation, RuleEngine, status_at

STUDENTS = 9
SEATS = ["A1", "A2", "A3", "B1", "B2", "B3", "C1", "C2", "C3"]
DURATION = 150.0
FPS = 5.0


def _base(index: int) -> dict[str, float]:
    col, row = index % 3, index // 3
    return {"x": 0.075 + col * 0.3, "y": 0.34 + row * 0.2, "w": 0.22, "h": 0.18}


def scripted_behaviours() -> dict[str, dict]:
    return {
        "S2": {"head_turns": [(18.2, 22.4, -57)], "phone": [(62.0, 65.4)], "downs": [100.5, 103.4, 106.2]},
        "S3": {"downs": [50.4, 52.9, 55.3]},
        "S5": {"proximity": [(41.0, 44.2, "S6")], "standing": [(88.0, 95.5)]},
        "S7": {"downs": [108.5, 111.2, 113.8]},
        "S8": {"phone": [(33.2, 36.6)], "downs": [68.0, 70.6, 73.2], "head_turns": [(118.0, 122.2, 62)]},
    }


def build_demo_session(config: RuleConfig | None = None) -> dict:
    rules = config or RuleConfig()
    behaviours = scripted_behaviours()
    engine = RuleEngine(rules)
    events: list[dict] = []
    flags_by_student: dict[str, list[dict]] = {}
    step = 1.0 / FPS
    total = int(DURATION * FPS)

    for frame_index in range(total + 1):
        t = round(frame_index * step, 2)
        observations: list[Observation] = []
        for index in range(STUDENTS):
            student_id = f"S{index + 1}"
            script = behaviours.get(student_id, {})
            turn = next((w for w in script.get("head_turns", []) if w[0] <= t <= w[1]), None)
            phone = next((w for w in script.get("phone", []) if w[0] <= t <= w[1]), None)
            stand = next((w for w in script.get("standing", []) if w[0] <= t <= w[1]), None)
            near = next((w for w in script.get("proximity", []) if w[0] <= t <= w[1]), None)
            down = next((at for at in script.get("downs", []) if at <= t <= at + 1.7), None)
            base = _base(index)
            observations.append(
                Observation(
                    student_id=student_id,
                    label=f"Student {index + 1}",
                    head_yaw=(turn[2] if turn else math.sin(t * 0.8 + index) * 6),
                    head_pitch=(41.0 if down else math.cos(t * 0.5 + index * 2) * 5),
                    bbox=dict(base),
                    standing=bool(stand),
                    out_of_seat=bool(stand),
                    phone_visible=bool(phone),
                    nearest_student_id=near[2] if near else None,
                    nearest_distance=(0.18 if near else 0.5),
                )
            )
        for flag in engine.process(t, observations):
            key = (flag.student_id, flag.code, round(flag.video_time_sec))
            if any((e["studentKey"], e["code"], round(e["videoTimeSec"])) == key for e in events):
                continue
            events.append(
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
                }
            )
            flags_by_student.setdefault(flag.student_id, []).append(
                {"videoTimeSec": flag.video_time_sec, "weight": flag.weight, "dismissed": False}
            )

    students = []
    for index in range(STUDENTS):
        student_id = f"S{index + 1}"
        status = status_at(DURATION, flags_by_student.get(student_id, []), rules)
        students.append(
            {"id": student_id, "label": f"Student {index + 1}", "seat": SEATS[index], "status": status}
        )

    overlay = []
    for second in range(int(DURATION) + 1):
        boxes = []
        for index in range(STUDENTS):
            student_id = f"S{index + 1}"
            base = _base(index)
            status = status_at(second, flags_by_student.get(student_id, []), rules)
            active = [
                event for event in events
                if event["studentKey"] == student_id and event["videoTimeSec"] <= second
            ]
            boxes.append(
                {
                    "id": student_id,
                    "label": f"Student {index + 1}",
                    "x": base["x"],
                    "y": base["y"],
                    "w": base["w"],
                    "h": base["h"],
                    "status": status,
                    "reason": active[-1]["reason"] if active and status != "blue" else None,
                }
            )
        overlay.append({"t": second, "boxes": boxes})

    return {
        "title": "Demo · Hall A — Mathematics Paper 2",
        "source": "demo",
        "engine": "simulated",
        "durationSec": DURATION,
        "fps": FPS,
        "students": students,
        "events": sorted(events, key=lambda event: event["videoTimeSec"]),
        "overlay": overlay,
        "summary": {
            "totalFlags": len(events),
            "red": sum(1 for s in students if s["status"] == "red"),
            "yellow": sum(1 for s in students if s["status"] == "yellow"),
            "blue": sum(1 for s in students if s["status"] == "blue"),
        },
    }
