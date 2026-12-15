"""Pitch control and closeness to the ball across the whole match, sampled every STEP_S seconds.

For each sample: Team A's share of the pitch under the pitch-control model (the NumPy twin of the viewer's
model, coarse grid) and how many players of each team are within NEAR_M of the ball. Writes
web/data/<match>/timeline.json via build_all.py. Share is symmetric in direction, so no flipping is needed.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np

import pitch_control as pc
from build_plays import file_prefix, load_tracking

STEP_S = 5
HZ = 25
NEAR_M = 10.0
GX, GY = 35, 23
FAR = 1e6          # where absent players are parked, so they never win a point


def analyse(game_dir: Path) -> dict:
    prefix = file_prefix(game_dir)
    time_s, home = load_tracking(Path(f"{prefix}RawTrackingData_Home_Team.csv"))
    _, away = load_tracking(Path(f"{prefix}RawTrackingData_Away_Team.csv"))
    nh = sum(k != "Ball" for k in home)
    xy = np.stack([v for k, v in home.items() if k != "Ball"] + [v for k, v in away.items() if k != "Ball"], axis=1)
    xy = xy * np.array([pc.PW, pc.PH])                        # frames, players, 2
    ball = home["Ball"] * np.array([pc.PW, pc.PH])
    team = np.array([0] * nh + [1] * (xy.shape[1] - nh))
    rows = []
    w = 5
    for f in range(w, len(time_s) - w, STEP_S * HZ):
        pos = xy[f]
        if np.isnan(pos).all():
            continue
        vel = (xy[f + w] - xy[f - w]) / (2 * w / HZ)
        vel = np.where(np.hypot(vel[:, 0], vel[:, 1])[:, None] > 9, 0, vel)
        gone = np.isnan(pos).any(axis=1) | np.isnan(vel).any(axis=1)
        p = np.where(gone[:, None], FAR, pos)
        v = np.where(gone[:, None], 0.0, vel)
        g = pc.control_grid(p[:, 0], p[:, 1], v[:, 0], v[:, 1], team, GX, GY)
        near = [None, None]
        if not np.isnan(ball[f]).any():
            d = np.hypot(*(pos - ball[f]).T)
            near = [int(((d <= NEAR_M) & (team == t)).sum()) for t in (0, 1)]
        rows.append([round(float(time_s[f]), 1), round(float(g.mean()), 3), near[0], near[1]])
    return {"step_s": STEP_S, "near_m": NEAR_M, "rows": rows}
