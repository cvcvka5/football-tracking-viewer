#!/usr/bin/env python3
"""Build web/plays.json from the Metrica Sports open sample data (Sample Game 2).

Cuts a window around every goal (16 s before the shot, 3 s after), halves the
25 Hz tracking to 12.5 Hz and writes one JSON record per play.

Usage:
    python pipeline/build_plays.py                      # clones the sample data into .cache/
    python pipeline/build_plays.py --data-dir path/to/sample-data --out web/plays.json
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd

REPO_URL = "https://github.com/metrica-sports/sample-data.git"
GAME = "Sample_Game_2"
PRE_S, POST_S = 16.0, 3.0   # seconds before / after the shot
STEP = 2                    # keep every 2nd frame: 25 Hz -> 12.5 Hz
MAX_BALL_GAPS = 100         # skip plays where the ball is missing for too long (e.g. free kicks)


def ensure_data(data_dir: Path) -> Path:
    """Return the sample-data checkout, cloning it first if it isn't there."""
    if (data_dir / "data" / GAME).is_dir():
        return data_dir
    data_dir.parent.mkdir(parents=True, exist_ok=True)
    print(f"Cloning {REPO_URL} into {data_dir} ...", file=sys.stderr)
    subprocess.run(["git", "clone", "--depth", "1", REPO_URL, str(data_dir)], check=True)
    return data_dir


def load_tracking(path: Path) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    """Parse one Metrica tracking CSV into (time_s, {name: Nx2 array in 0..1 coordinates})."""
    names = pd.read_csv(path, header=None, skiprows=2, nrows=1).iloc[0].tolist()
    raw = pd.read_csv(path, header=None, skiprows=3)
    time_s = raw.iloc[:, 2].to_numpy(dtype=float)
    tracks: dict[str, np.ndarray] = {}
    for k, i in enumerate(range(3, len(names), 2)):
        tracks[str(names[i])] = raw.iloc[:, 3 + 2 * k : 5 + 2 * k].to_numpy(dtype=float)
    return time_s, tracks


def clean(values: np.ndarray) -> list[float | None]:
    """Round to 3 decimals, NaN -> None (valid JSON null)."""
    return [None if np.isnan(v) else round(float(v), 3) for v in values]


def pack_players(tracks: dict[str, np.ndarray], idx: np.ndarray) -> dict[str, list]:
    """Players only (no ball), keyed by shirt number. Players with no data in the window are dropped."""
    out: dict[str, list] = {}
    for name, xy in tracks.items():
        if name == "Ball":
            continue
        window = xy[idx]
        if np.isnan(window).all():
            continue
        out[name.replace("Player", "").strip()] = [clean(window[:, 0]), clean(window[:, 1])]
    return out


def shirt(value) -> str:
    return "" if pd.isna(value) else str(value).replace("Player", "").strip()


def build_plays(game_dir: Path) -> list[dict]:
    prefix = game_dir / f"{GAME}_"
    time_s, home = load_tracking(Path(f"{prefix}RawTrackingData_Home_Team.csv"))
    _, away = load_tracking(Path(f"{prefix}RawTrackingData_Away_Team.csv"))
    events = pd.read_csv(f"{prefix}RawEventsData.csv")
    goals = events[(events.Type == "SHOT") & events.Subtype.str.contains("GOAL", na=False)]

    plays = []
    for _, goal in goals.iterrows():
        shot_t = float(goal["Start Time [s]"])
        t0, t1 = shot_t - PRE_S, shot_t + POST_S
        idx = np.where((time_s >= t0) & (time_s <= t1))[0][::STEP]
        ball = home["Ball"][idx]
        if np.isnan(ball[:, 0]).sum() > MAX_BALL_GAPS:
            print(f"skip {goal.Team} goal at {shot_t:.0f}s: ball missing too often", file=sys.stderr)
            continue
        window_events = events[
            (events["Start Time [s]"] >= t0)
            & (events["Start Time [s]"] <= t1)
            & events.Type.isin(["PASS", "SHOT", "RECOVERY", "BALL LOST", "CHALLENGE", "SET PIECE"])
        ]
        plays.append({
            "team": goal.Team,
            "period": int(goal.Period),
            "clock": round(shot_t),
            "shooter": shirt(goal["From"]),
            "subtype": goal.Subtype,
            "dur": round(t1 - t0, 2),
            "n": len(idx),
            "home": pack_players(home, idx),
            "away": pack_players(away, idx),
            "ball": [clean(ball[:, 0]), clean(ball[:, 1])],
            "events": [
                [round(float(r["Start Time [s]"] - t0), 2), r.Team, r.Type,
                 "" if pd.isna(r.Subtype) else str(r.Subtype), shirt(r["From"]), shirt(r.To)]
                for _, r in window_events.iterrows()
            ],
        })
    return plays


def write_json(plays: list[dict], out: Path) -> None:
    """One array, one play per line: diff-friendly and easy to fetch() in the browser."""
    out.parent.mkdir(parents=True, exist_ok=True)
    body = ",\n".join(json.dumps(p, separators=(",", ":")) for p in plays)
    out.write_text("[\n" + body + "\n]\n", encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", type=Path, default=Path(".cache/metrica-sample-data"))
    ap.add_argument("--out", type=Path, default=Path("web/plays.json"))
    args = ap.parse_args()

    root = ensure_data(args.data_dir)
    plays = build_plays(root / "data" / GAME)
    if not plays:
        sys.exit("No plays produced.")
    write_json(plays, args.out)
    print(f"Wrote {len(plays)} plays to {args.out} ({args.out.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
