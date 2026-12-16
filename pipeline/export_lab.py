"""Export the pass dataset behind docs/model-fit.md for the viewer's Model Lab.

One row per pass whose outcome is known (the next event by the same team is a pass or shot: completed, or a lost ball:
intercepted), from the two Metrica sample games. For each pass: outcome, the passing team, the target spot and the
positions and velocities of every player present, rounded to 0.1 m and 0.1 m/s. The passer is left out, as in the fit.
The browser recomputes pitch control at each target with sliders for reaction time, speed and sigma.
Writes web/data/model-lab.json.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fit_model import build_dataset  # noqa: E402


def export(game_dirs: list[Path], out: Path) -> int:
    passes = []
    for m, g in enumerate(game_dirs):
        d = build_dataset(g)
        for k in range(len(d["y"])):
            idx = np.flatnonzero(d["alive"][k])
            r = lambda a, s: [int(round(float(v) * s)) for v in a[k][idx]]  # noqa: E731
            passes.append({"m": m, "y": int(d["y"][k]), "tp": int(d["team_pass"][k]),
                           "t": [round(float(d["tx"][k]), 1), round(float(d["ty"][k]), 1)],
                           "x": r(d["X"], 10), "yy": r(d["Y"], 10), "vx": r(d["VX"], 10), "vy": r(d["VY"], 10),
                           "tm": [int(v) for v in d["team"][k][idx]]})
    out.write_text(json.dumps({"n": len(passes), "passes": passes}, separators=(",", ":")) + "\n")
    return len(passes)


if __name__ == "__main__":
    from build_all import MATCHES
    from build_plays import ensure_data
    root = ensure_data(Path(".cache/metrica-sample-data"))
    print(export([root / "data" / f for _, _, f in MATCHES], Path("web/data/model-lab.json")), "passes")
