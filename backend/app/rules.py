"""Pure rule engine — mirrors src/lib/rules.ts.

Receives per-frame observations and emits review flags. No intent, emotion,
identity or accusation logic lives here: geometry and timing only.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from .config import RuleConfig

REASON_LABELS = {
    "head_toward_neighbor": "Looking at neighbor's desk",
    "repeated_looking_down": "Repeated looking down off-desk",
    "phone_visible": "Phone visible",
    "out_of_seat": "Out of seat",
    "possible_object_passing": "Possible object passing",
}
REASON_SEVERITY = {
    "head_toward_neighbor": "major",
    "repeated_looking_down": "minor",
    "phone_visible": "major",
    "out_of_seat": "major",
    "possible_object_passing": "major",
}


@dataclass
class Observation:
    student_id: str
    head_yaw: float
    head_pitch: float
    bbox: dict[str, float]
    label: str | None = None
    standing: bool = False
    out_of_seat: bool = False
    phone_visible: bool = False
    nearest_student_id: str | None = None
    nearest_distance: float | None = None
    gazing_at_neighbor: bool = False


@dataclass
class RuleFlag:
    student_id: str
    student_label: str
    code: str
    reason: str
    severity: str
    weight: float
    video_time_sec: float
    window_start: float
    window_end: float
    bbox: dict[str, float]
    details: str


@dataclass
class _State:
    head_turn_since: float | None = None
    head_turn_emitted: bool = False
    phone_since: float | None = None
    phone_emitted: bool = False
    out_of_seat_since: float | None = None
    out_of_seat_emitted: bool = False
    proximity_since: float | None = None
    proximity_emitted: bool = False
    down_events: list[float] = field(default_factory=list)
    down_episode_open: bool = False
    down_emitted: bool = False


class RuleEngine:
    def __init__(self, config: RuleConfig | None = None) -> None:
        self.config = config or RuleConfig()
        self._states: dict[str, _State] = {}

    def _state(self, student_id: str) -> _State:
        if student_id not in self._states:
            self._states[student_id] = _State()
        return self._states[student_id]

    def _flag(self, obs: Observation, code: str, t: float, start: float, details: str) -> RuleFlag:
        severity = REASON_SEVERITY[code]
        return RuleFlag(
            student_id=obs.student_id,
            student_label=obs.label or f"Student {obs.student_id}",
            code=code,
            reason=REASON_LABELS[code],
            severity=severity,
            weight=self.config.weight_for(severity),
            video_time_sec=round(t, 1),
            window_start=round(start, 1),
            window_end=round(t, 1),
            bbox=obs.bbox,
            details=details,
        )

    def process(self, t: float, observations: list[Observation]) -> list[RuleFlag]:
        flags: list[RuleFlag] = []
        for obs in observations:
            state = self._state(obs.student_id)
            cfg = self.config

            # 1. head turned toward a neighbour, sustained
            if abs(obs.head_yaw) > cfg.head_yaw_threshold:
                if state.head_turn_since is None:
                    state.head_turn_since = t
                # Escalate immediately to major if gazing directly at a neighbor's paper
                if obs.gazing_at_neighbor:
                    # Use a shorter duration threshold for confirmed neighbor-gaze
                    min_dur = max(1.0, cfg.head_turn_min_duration * 0.6)
                else:
                    min_dur = cfg.head_turn_min_duration
                if (
                    t - state.head_turn_since >= min_dur
                    and not state.head_turn_emitted
                ):
                    flags.append(
                        self._flag(
                            obs,
                            "head_toward_neighbor",
                            t,
                            state.head_turn_since,
                            f"Head yaw {obs.head_yaw:.0f}° sustained "
                            f"{t - state.head_turn_since:.1f}s (threshold {cfg.head_yaw_threshold:.0f}°)",
                        )
                    )
                    state.head_turn_emitted = True
            else:
                state.head_turn_since = None
                state.head_turn_emitted = False

            # 2. repeated downward pitch off-desk (lap/floor inspection, not normal exam paper writing)
            off_desk_pitch_threshold = max(cfg.looking_down_pitch_threshold, 48.0)
            if obs.head_pitch > off_desk_pitch_threshold:
                if not state.down_episode_open:
                    state.down_events.append(t)
                    state.down_episode_open = True
            elif obs.head_pitch < off_desk_pitch_threshold - 8:
                state.down_episode_open = False
            state.down_events = [
                at for at in state.down_events if t - at <= cfg.looking_down_window_sec
            ]
            if len(state.down_events) >= cfg.looking_down_repeats and not state.down_emitted:
                flags.append(
                    self._flag(
                        obs,
                        "repeated_looking_down",
                        t,
                        state.down_events[0],
                        f"{len(state.down_events)} off-desk downward episodes in "
                        f"{cfg.looking_down_window_sec:.0f}s (threshold {off_desk_pitch_threshold:.0f}°)",
                    )
                )
                state.down_emitted = True

            # 3. phone associated with the track
            if obs.phone_visible:
                if state.phone_since is None:
                    state.phone_since = t
                if t - state.phone_since >= cfg.phone_min_duration and not state.phone_emitted:
                    flags.append(
                        self._flag(
                            obs,
                            "phone_visible",
                            t,
                            state.phone_since,
                            f"Phone-class object associated with the track for "
                            f"{t - state.phone_since:.1f}s",
                        )
                    )
                    state.phone_emitted = True
            else:
                state.phone_since = None
                state.phone_emitted = False

            # 4. standing / out of seat
            if obs.standing or obs.out_of_seat:
                if state.out_of_seat_since is None:
                    state.out_of_seat_since = t
                if (
                    t - state.out_of_seat_since >= cfg.out_of_seat_min_duration
                    and not state.out_of_seat_emitted
                ):
                    flags.append(
                        self._flag(
                            obs,
                            "out_of_seat",
                            t,
                            state.out_of_seat_since,
                            f"Outside seat region for {t - state.out_of_seat_since:.1f}s",
                        )
                    )
                    state.out_of_seat_emitted = True
            else:
                state.out_of_seat_since = None
                state.out_of_seat_emitted = False

            # 5. close contact (possible object passing)
            close = (
                obs.nearest_student_id is not None
                and obs.nearest_distance is not None
                and obs.nearest_distance <= cfg.proximity_distance_ratio
            )
            if close:
                if state.proximity_since is None:
                    state.proximity_since = t
                if (
                    t - state.proximity_since >= cfg.proximity_min_duration
                    and not state.proximity_emitted
                ):
                    flags.append(
                        self._flag(
                            obs,
                            "possible_object_passing",
                            t,
                            state.proximity_since,
                            f"Close contact with {obs.nearest_student_id} for "
                            f"{t - state.proximity_since:.1f}s",
                        )
                    )
                    state.proximity_emitted = True
            else:
                state.proximity_since = None
                state.proximity_emitted = False
        return flags


def status_at(t: float, flags: list[dict], config: RuleConfig | None = None) -> str:
    """blue / yellow / red for a track at analysis time ``t``.

    ``flags`` entries: {"videoTimeSec": float, "weight": float, "dismissed": bool}
    """
    cfg = config or RuleConfig()
    score = sum(
        float(flag.get("weight", 1))
        for flag in flags
        if not flag.get("dismissed")
        and float(flag.get("videoTimeSec", 0)) <= t
        and t - float(flag.get("videoTimeSec", 0)) <= cfg.status_window_sec
    )
    if score >= cfg.red_score_threshold:
        return "red"
    if score >= cfg.yellow_score_threshold:
        return "yellow"
    return "blue"
