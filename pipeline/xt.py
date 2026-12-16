"""Fit an expected-threat (xT) grid from the events of every match the viewer has.

Method (Singh's value iteration): split the pitch into 16 x 12 zones. A possession in a zone ends in a shot with
probability s, a goal from that shot with probability g, is moved to another zone with probability m (using the
observed transitions T), and is otherwise lost, which is worth nothing. xT(z) = s(z) g(z) + m(z) * sum T(z, z') xT(z'), solved by iteration.

Two choices that differ from the textbook version because there is little data (9 matches, a few hundred shots):
- g comes from a two-parameter logistic fit on shot distance and the angle the goal mouth covers, not from
  per-zone goal counts, which would be mostly zero.
- Counts are smoothed over neighbouring zones, and the final grid is smoothed once more.

Coordinates are flipped so the team with the ball always attacks towards x = 1. The result is written to
web/data/xt.json, with the zone grid in row-major order (row 0 is y = 0), the same layout as the pitch-control grid.
It is a rough surface for comparing spots on the pitch, not a calibrated probability, and it knows nothing about the
opposition's shape.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_plays as bp  # noqa: E402

NX, NY, PW, PH = 16, 12, 105.0, 68.0


def smooth(a: np.ndarray, s: float) -> np.ndarray:
    """Gaussian smoothing of a (NY, NX) array, edges renormalised."""
    r = int(np.ceil(3 * s))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / s) ** 2)
    out = np.zeros_like(a, dtype=float)
    for axis in (1, 0):
        src = a if axis == 1 else out
        num = np.apply_along_axis(lambda v: np.convolve(v, k, "same"), axis, src)
        den = np.apply_along_axis(lambda v: np.convolve(np.ones_like(v), k, "same"), axis, np.ones_like(src))
        out = num / den
    return out


def goal_geometry(x01, y01):
    """Distance (m) to the goal centre and the angle (rad) the posts subtend, for shots towards x = 1."""
    dx, dy = (1 - np.asarray(x01)) * PW, (np.asarray(y01) - 0.5) * PH
    d = np.hypot(dx, dy)
    a1, a2 = np.arctan2(dy - 3.66, dx), np.arctan2(dy + 3.66, dx)
    return d, np.abs(a2 - a1)


def fit_logistic(X: np.ndarray, y: np.ndarray, l2: float = 1.0) -> np.ndarray:
    """Ridge-penalised logistic regression by Newton steps. X includes the intercept column."""
    w = np.zeros(X.shape[1])
    for _ in range(50):
        p = 1 / (1 + np.exp(-X @ w))
        g = X.T @ (p - y) + l2 * np.r_[0, w[1:]]
        H = (X * (p * (1 - p))[:, None]).T @ X + l2 * np.diag(np.r_[0, np.ones(len(w) - 1)])
        step = np.linalg.solve(H, g)
        w -= step
        if np.abs(step).max() < 1e-8:
            break
    return w


def gather(dirs: list[Path]):
    """Completed moves (start and end in 0..1), shots (x, y, goal) and failed passes (start), attacking towards x = 1."""
    moves, shots, fails = [], [], []
    for d in dirs:
        prefix = bp.file_prefix(d)
        ev = pd.read_csv(f"{prefix}RawEventsData.csv")
        dr = bp.attack_directions(ev)
        ev = ev.reset_index(drop=True)
        lost = ev[ev.Type == "BALL LOST"][["Team", "Start Frame"]].to_numpy()
        for _, r in ev.iterrows():
            right = dr.get((r.Team, int(r.Period)))
            if right is None or r.Type not in ("PASS", "SHOT") or pd.isna(r["Start X"]):
                continue
            fx = (lambda v: v) if right else (lambda v: 1 - v)
            fy = (lambda v: v) if right else (lambda v: 1 - v)
            x0, y0 = fx(r["Start X"]), fy(r["Start Y"])
            if r.Type == "SHOT":
                shots.append((x0, y0, "GOAL" in str(r.Subtype)))
            else:
                failed = any(t == r.Team and r["Start Frame"] <= f <= r["End Frame"] + 5 for t, f in lost)
                if failed or pd.isna(r["End X"]):
                    fails.append((x0, y0))
                else:
                    moves.append((x0, y0, fx(r["End X"]), fy(r["End Y"])))
    return np.array(moves, float), np.array(shots, float), np.array(fails, float)


def zone(x, y):
    return np.clip((np.asarray(y) * NY).astype(int), 0, NY - 1) * NX + np.clip((np.asarray(x) * NX).astype(int), 0, NX - 1)


def fit(dirs: list[Path]) -> dict:
    moves, shots, fails = gather(dirs)
    X = np.c_[np.ones(len(shots)), *goal_geometry(shots[:, 0], shots[:, 1])]
    scale = np.array([1, 30.0, 1.0])
    w = fit_logistic(X / scale, shots[:, 2])
    cx, cy = (np.arange(NX) + .5) / NX, (np.arange(NY) + .5) / NY
    gx, gy = np.meshgrid(cx, cy)
    d, a = goal_geometry(gx, gy)
    g = 1 / (1 + np.exp(-(np.c_[np.ones(NX * NY), d.ravel(), a.ravel()] / scale) @ w))
    n_shot = smooth(np.bincount(zone(shots[:, 0], shots[:, 1]), minlength=NX * NY).reshape(NY, NX).astype(float), 1.0).ravel()
    n_move = smooth(np.bincount(zone(moves[:, 0], moves[:, 1]), minlength=NX * NY).reshape(NY, NX).astype(float), 1.0).ravel()
    n_fail = smooth(np.bincount(zone(fails[:, 0], fails[:, 1]), minlength=NX * NY).reshape(NY, NX).astype(float), 1.0).ravel()
    total = np.maximum(n_shot + n_move + n_fail, 1e-9)
    s, m = n_shot / total, n_move / total          # what is left is a lost ball, worth nothing
    # transition matrix from smoothed counts, rows with too little data fall back to "stay where you are"
    T = np.zeros((NX * NY, NX * NY))
    np.add.at(T, (zone(moves[:, 0], moves[:, 1]), zone(moves[:, 2], moves[:, 3])), 1.0)
    rows = T.sum(1)
    T = np.where(rows[:, None] >= 4, T / np.maximum(rows[:, None], 1), np.eye(NX * NY))
    xt = np.zeros(NX * NY)
    for _ in range(200):
        new = s * g + m * (T @ xt)
        if np.abs(new - xt).max() < 1e-9:
            break
        xt = new
    xt = smooth(xt.reshape(NY, NX), 1.0).ravel()
    return {"nx": NX, "ny": NY, "xt": [round(float(v), 5) for v in xt], "g": [round(float(v), 5) for v in g],
            "n": {"moves": int(len(moves)), "failed": int(len(fails)), "shots": int(len(shots)), "goals": int(shots[:, 2].sum())},
            "goalModel": {"intercept": round(float(w[0]), 4), "distance_per_30m": round(float(w[1]), 4),
                          "angle_rad": round(float(w[2]), 4)}}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", type=Path, default=Path(".cache/metrica-sample-data"))
    ap.add_argument("--dfl-cache", type=Path, default=Path(".cache/dfl"))
    ap.add_argument("--out", type=Path, default=Path("web/data/xt.json"))
    a = ap.parse_args()
    dirs = [a.data_dir / "data" / f for f in ("Sample_Game_1", "Sample_Game_2")]
    dirs += sorted(p for p in a.dfl_cache.glob("J03*") if p.is_dir())
    res = fit([d for d in dirs if d.is_dir()])
    a.out.write_text(json.dumps(res, separators=(",", ":")) + "\n")
    xt = np.array(res["xt"]).reshape(NY, NX)
    print(res["n"], res["goalModel"])
    print("xT by column (mean over rows):", np.round(xt.mean(0), 4).tolist())


if __name__ == "__main__":
    main()
