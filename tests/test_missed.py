import json
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "web" / "data"


def test_missed_output_is_consistent():
    for mid in ("m1", "d4"):
        f = DATA / mid / "missed.json"
        if not f.exists():
            continue
        m = json.loads(f.read_text())
        assert m["passes"] > 100
        for r in m["top"]:
            assert r["best"] >= r["played"] >= 0
            assert abs(r["gap"] - (r["best"] - r["played"])) < 0.01
        gaps = [r["gap"] for r in m["top"]]
        assert gaps == sorted(gaps, reverse=True)
