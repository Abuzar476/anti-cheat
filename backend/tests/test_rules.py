"""Unit tests for the observable-behaviour rule engine."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import RuleConfig
from app.rules import Observation, RuleEngine, status_at


def obs(**kwargs) -> Observation:
    base = {"head_yaw": 0.0, "head_pitch": 0.0, "bbox": {"x": 0.1, "y": 0.4, "w": 0.2, "h": 0.2}}
    base.update(kwargs)
    return Observation(**base)  # type: ignore[arg-type]


def test_head_turn_requires_three_seconds():
    engine = RuleEngine(RuleConfig(head_turn_min_duration=3.0))
    flags = []
    for t in [0.0, 1.0, 2.0]:
        flags += engine.process(t, [obs(student_id="S1", head_yaw=55)])
    assert flags == []
    flags = engine.process(3.0, [obs(student_id="S1", head_yaw=55)])
    assert len(flags) == 1
    assert flags[0].code == "head_toward_neighbor"
    assert flags[0].severity == "major"
    # the flag is not re-emitted while the turn continues
    assert engine.process(4.0, [obs(student_id="S1", head_yaw=55)]) == []


def test_head_turn_below_threshold_never_flags():
    engine = RuleEngine(RuleConfig(head_yaw_threshold=40))
    flags = []
    for t in range(0, 8):
        flags += engine.process(float(t), [obs(student_id="S2", head_yaw=39)])
    assert flags == []


def test_phone_requires_duration_and_resets_between_episodes():
    engine = RuleEngine(RuleConfig(phone_min_duration=2.0))
    assert engine.process(0.0, [obs(student_id="S3", phone_visible=True)]) == []
    flags = engine.process(2.0, [obs(student_id="S3", phone_visible=True)])
    assert [flag.code for flag in flags] == ["phone_visible"]
    # object disappears, then reappears: a new episode can be flagged again
    engine.process(3.0, [obs(student_id="S3", phone_visible=False)])
    assert engine.process(4.0, [obs(student_id="S3", phone_visible=True)]) == []
    flags = engine.process(6.0, [obs(student_id="S3", phone_visible=True)])
    assert len(flags) == 1


def test_repeated_looking_down_threshold():
    engine = RuleEngine(RuleConfig(looking_down_repeats=3, looking_down_window_sec=120))
    flags = []
    for t in (10.0, 30.0):
        flags += engine.process(t, [obs(student_id="S4", head_pitch=45)])
        engine.process(t + 3, [obs(student_id="S4", head_pitch=0)])
    assert flags == []
    flags = engine.process(50.0, [obs(student_id="S4", head_pitch=45)])
    assert [flag.code for flag in flags] == ["repeated_looking_down"]
    assert flags[0].severity == "minor"


def test_out_of_seat_sustained():
    engine = RuleEngine(RuleConfig(out_of_seat_min_duration=2.0))
    assert engine.process(0.0, [obs(student_id="S5", standing=True)]) == []
    flags = engine.process(2.0, [obs(student_id="S5", standing=True)])
    assert [flag.code for flag in flags] == ["out_of_seat"]


def test_possible_object_passing():
    engine = RuleEngine(RuleConfig(proximity_min_duration=2.0, proximity_distance_ratio=0.22))
    near = obs(student_id="S6", nearest_student_id="S7", nearest_distance=0.18)
    assert engine.process(0.0, [near]) == []
    flags = engine.process(2.0, [near])
    assert [flag.code for flag in flags] == ["possible_object_passing"]
    far = obs(student_id="S6", nearest_student_id="S7", nearest_distance=0.5)
    assert engine.process(9.0, [far]) == []


def test_status_colours_and_decay():
    config = RuleConfig(status_window_sec=120, red_score_threshold=3, yellow_score_threshold=1,
                        major_weight=3, minor_weight=1)
    flags = [{"videoTimeSec": 10.0, "weight": 3}]
    assert status_at(0, flags, config) == "blue"
    assert status_at(11, flags, config) == "red"
    assert status_at(200, flags, config) == "blue"  # aged out of the window
    minor = [{"videoTimeSec": 10.0, "weight": 1}]
    assert status_at(20, minor, config) == "yellow"


def test_dismissed_flag_removes_score():
    config = RuleConfig()
    flags = [{"videoTimeSec": 5.0, "weight": 3, "dismissed": True}]
    assert status_at(6, flags, config) == "blue"
