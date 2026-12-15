"""Physical stats per player for the whole match, from the Metrica tracking data.

Distance, top speed and time spent sprinting, per team and shirt number. Speeds come from positions
measured over a 0.4 s window; values above 11 m/s are treated as tracking glitches and dropped. Time only counts
while the player has data. Writes web/match-stats.json, keyed by "Home"/"Away" and shirt number.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_plays import GAME, load_tracking, shirt  # noqa: E402

PW, PH, HZ = 105.0, 68.0, 25
SMOOTH = 5            # frames either side: 0.4 s window in total for the speed estimate
V_GLITCH = 11.0       # m/s (39.6 km/h), faster than any player in a match
SPRINT = 7.0          # m/s, about 25 km/h


def speeds(xy: np.ndarray) -> np.ndarray:
    """Speed in m/s per frame from an (N, 2) array in 0..1 coordinates (NaN stays NaN)."""
    pos = xy * np.array([PW, PH])
    out = np.full(len(pos), np.nan)
    w = SMOOTH
    out[w:-w] = np.hypot(*(pos[2 * w:] - pos[: -2 * w]).T) / (2 * w / HZ)
    out[out > V_GLITCH] = np.nan
    return out


def steady(v: np.ndarray) -> np.ndarray:
    """Rolling median over 0.5 s. A one-frame tracking spike can't survive it, a real sprint does."""
    return pd.Series(v).rolling(HZ // 2, center=True, min_periods=HZ // 4).median().to_numpy()


def player_stats(xy: np.ndarray) -> dict | None:
    raw = speeds(xy)
    ok = ~np.isnan(raw)
    v = steady(raw)
    if ok.sum() < HZ * 60:        # under a minute of data: not a real appearance
        return None
    return {
        "minutes": round(float(ok.sum()) / HZ / 60, 1),
        "distance_km": round(float(np.nansum(raw) / HZ) / 1000, 2),
        "top_speed_kmh": round(float(np.nanmax(v)) * 3.6, 1),
        "sprint_s": round(float((v >= SPRINT).sum()) / HZ, 0),
        "sprints": int(((v[1:] >= SPRINT) & (v[:-1] < SPRINT)).sum()),
    }


def match_stats(game_dir: Path) -> dict:
    prefix = game_dir / f"{GAME}_RawTrackingData_"
    out: dict = {}
    for side in ("Home", "Away"):
        _, tracks = load_tracking(Path(f"{prefix}{side}_Team.csv"))
        out[side] = {}
        for name, xy in tracks.items():
            if name == "Ball":
                continue
            s = player_stats(xy)
            if s:
                out[side][shirt(name)] = s
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data-dir", type=Path, default=Path(".cache/metrica-sample-data"))
    ap.add_argument("--out", type=Path, default=Path("web/match-stats.json"))
    a = ap.parse_args()
    stats = match_stats(a.data_dir / "data" / GAME)
    a.out.write_text(json.dumps(stats, separators=(",", ":")) + "\n")
    print({k: len(v) for k, v in stats.items()}, "players")


if __name__ == "__main__":
    main()
