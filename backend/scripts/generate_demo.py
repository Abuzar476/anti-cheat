"""Generate backend/data/demo_session.json (synthetic demo session).

Run:  python scripts/generate_demo.py
If samples/demo_exam.mp4 exists, the real YOLO + MediaPipe pipeline can be run
over it afterwards (POST /api/demo/process-sample or the /api/upload endpoint).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.config import DATA_DIR, SAMPLE_VIDEO  # noqa: E402
from app.demo import build_demo_session  # noqa: E402


def main() -> None:
    session = build_demo_session()
    target = DATA_DIR / "demo_session.json"
    target.write_text(json.dumps(session, indent=2), encoding="utf-8")
    summary = session["summary"]
    print(f"Wrote {target}")
    print(
        f"{len(session['students'])} students · {summary['totalFlags']} flags · "
        f"{summary['red']} RED / {summary['yellow']} YELLOW / {summary['blue']} BLUE"
    )
    if SAMPLE_VIDEO.exists():
        print(f"Sample video found at {SAMPLE_VIDEO}: run the pipeline to replace pre-computed data.")
    else:
        print(f"No sample video at {SAMPLE_VIDEO}; pre-computed session is used by the UI.")


if __name__ == "__main__":
    main()
