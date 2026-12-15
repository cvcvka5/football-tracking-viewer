"""NumPy twin of web/lib/pitchcontrol.js: a simplified time-to-intercept pitch-control model.

A player keeps moving for `react` seconds, then runs straight to the point at `vmax` m/s. A team's
arrival time at a point is its fastest player's. Two ways to turn the two arrival times into a
probability that team 0 controls the point:

  "instant"  logistic((t1 - t0) / sigma). The ball is ignored.
  "ball"     closer to Spearman (2017): the ball takes dist / vball seconds to arrive, and from then on
             each team gains control at rate lam * (1 - control so far) * P(it has arrived by now).
             The team that is there first, and early, collects most of the control.

The browser does the real work; this file exists so the maths can be tested and fitted on its own, and
so the JavaScript can be checked against an independent implementation.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

PW, PH = 105.0, 68.0
DEFAULTS = {"react": 0.7, "vmax": 5.0, "sigma": 0.7, "lam": 4.3, "vball": 15.0}
DT, STEPS = 0.1, 40          # integration step and count for the "ball" model (4 s)


def params(overrides: dict | None = None) -> dict:
    return {**DEFAULTS, **(overrides or {})}


def load_params(path: Path) -> dict:
    """Read the fitted constants written by fit_model.py (missing file -> defaults)."""
    if not Path(path).exists():
        return params()
    data = json.loads(Path(path).read_text())
    return params(data.get("params"))


def arrival_times(x, y, vx, vy, mask, px, py, react, vmax):
    """Fastest arrival time over the players selected by `mask`.

    x, y, vx, vy, mask have shape (..., P); px, py have shape (...) and are the target points.
    """
    sx, sy = x + vx * react, y + vy * react
    d = np.hypot(sx - px[..., None], sy - py[..., None])
    return np.where(mask, d / vmax, np.inf).min(axis=-1)


def instant_control(t0, t1, sigma):
    return 1.0 / (1.0 + np.exp(-(t1 - t0) / sigma))


def ball_control(t0, t1, tb, sigma, lam, dt: float = DT, steps: int = STEPS):
    """P(team 0 controls the point) with the ball arriving after tb seconds. All arguments broadcast."""
    t0, t1, tb = np.broadcast_arrays(np.asarray(t0, float), np.asarray(t1, float), np.asarray(tb, float))
    p0, p1 = np.zeros(t0.shape), np.zeros(t0.shape)
    for i in range(steps):
        t = tb + i * dt
        f0 = 1.0 / (1.0 + np.exp(-(t - t0) / sigma))
        f1 = 1.0 / (1.0 + np.exp(-(t - t1) / sigma))
        rest = 1.0 - p0 - p1
        p0, p1 = p0 + rest * f0 * lam * dt, p1 + rest * f1 * lam * dt
    return p0 / np.maximum(p0 + p1, 1e-12)


def control_at(x, y, vx, vy, team, px, py, ball=None, mode: str = "instant", prm: dict | None = None):
    """P(team 0 controls each point (px, py)). Player arrays have shape (..., P), points shape (...)."""
    p = params(prm)
    team = np.asarray(team)
    t0 = arrival_times(x, y, vx, vy, team == 0, px, py, p["react"], p["vmax"])
    t1 = arrival_times(x, y, vx, vy, team == 1, px, py, p["react"], p["vmax"])
    if mode == "ball":
        bx, by = ball
        tb = np.hypot(px - bx, py - by) / p["vball"]
        return ball_control(t0, t1, tb, p["sigma"], p["lam"])
    return instant_control(t0, t1, p["sigma"])


def control_grid(x, y, vx, vy, team, gx: int = 70, gy: int = 45, pw: float = PW, ph: float = PH,
                 ball=None, mode: str = "instant", prm: dict | None = None) -> np.ndarray:
    """P(team 0 controls each cell), shape (gy, gx). Inputs are 1-D arrays, one entry per player."""
    x, y, vx, vy, team = (np.asarray(a, dtype=float) for a in (x, y, vx, vy, team))
    cx = (np.arange(gx) + 0.5) * pw / gx
    cy = (np.arange(gy) + 0.5) * ph / gy
    px, py = np.meshgrid(cx, cy)
    shape = (1, 1, -1)
    return control_at(x.reshape(shape) + 0 * px[..., None], y.reshape(shape) + 0 * px[..., None],
                      vx.reshape(shape) + 0 * px[..., None], vy.reshape(shape) + 0 * px[..., None],
                      team.reshape(shape) + 0 * px[..., None], px, py, ball=ball, mode=mode, prm=prm)


def box_control(grid: np.ndarray, attacking_team: int, pw: float = PW, ph: float = PH) -> float:
    """Mean control of the attacking team inside the penalty box it attacks (x >= pw - 16.5)."""
    gy, gx = grid.shape
    cx = (np.arange(gx) + 0.5) * pw / gx
    cy = (np.arange(gy) + 0.5) * ph / gy
    mask = (np.abs(cy[:, None] - ph / 2) <= 20.16) & (cx[None, :] >= pw - 16.5)
    vals = grid[mask] if attacking_team == 0 else 1.0 - grid[mask]
    return float(vals.mean())
