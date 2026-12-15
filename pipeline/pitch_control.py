"""NumPy twin of web/lib/pitchcontrol.js: a simplified time-to-intercept pitch-control model.

A player keeps moving for `react` seconds, then runs straight to the point at `vmax` m/s.
A team's arrival time at a point is its fastest player's. P(team 0 controls the point) is
logistic((t1 - t0) / sigma). The ball is ignored.

The browser does the real work; this file exists so the maths can be tested on its own and
so the JavaScript can be checked against an independent implementation.
"""
from __future__ import annotations

import numpy as np

REACT, VMAX, SIGMA = 0.7, 5.0, 0.7
PW, PH = 105.0, 68.0


def control_grid(x, y, vx, vy, team, gx: int = 70, gy: int = 45, pw: float = PW, ph: float = PH) -> np.ndarray:
    """P(team 0 controls each cell), shape (gy, gx). Inputs are 1-D arrays, one entry per player."""
    x, y, vx, vy, team = (np.asarray(a, dtype=float) for a in (x, y, vx, vy, team))
    sx, sy = x + vx * REACT, y + vy * REACT
    cx = (np.arange(gx) + 0.5) * pw / gx
    cy = (np.arange(gy) + 0.5) * ph / gy
    dist = np.hypot(sx[:, None, None] - cx[None, None, :], sy[:, None, None] - cy[None, :, None])
    t = dist / VMAX
    t0 = t[team == 0].min(axis=0)
    t1 = t[team == 1].min(axis=0)
    return 1.0 / (1.0 + np.exp(-(t1 - t0) / SIGMA))


def box_control(grid: np.ndarray, attacking_team: int, pw: float = PW, ph: float = PH) -> float:
    """Mean control of the attacking team inside the penalty box it attacks (x >= pw - 16.5)."""
    gy, gx = grid.shape
    cx = (np.arange(gx) + 0.5) * pw / gx
    cy = (np.arange(gy) + 0.5) * ph / gy
    mask = (np.abs(cy[:, None] - ph / 2) <= 20.16) & (cx[None, :] >= pw - 16.5)
    vals = grid[mask] if attacking_team == 0 else 1.0 - grid[mask]
    return float(vals.mean())
