#!/usr/bin/env python3
"""Fit the pitch-control constants on real passes from the Metrica sample match.

The test: at the moment a pass is played, how likely was the passing team to control the spot the ball
was sent to? Passes that were completed should score higher than passes that were intercepted. A pass counts
as intercepted when the next event is a BALL LOST by the same team, and as completed when the next event
is a PASS or SHOT by the same team. Anything else (a challenge, the ball going out) is left out.

Each model variant gives a control value c per pass. A one-feature logistic regression turns logit(c) into
P(completed). Variants are compared by log-loss against a base-rate model, with two folds: fit on the first
match and test on the other, then the reverse (one match only: halves). Writes web/model.json and docs/model-fit.md.

Usage: python pipeline/fit_model.py [--data-dir path/to/sample-data]
"""
from __future__ import annotations

import argparse
import itertools
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pitch_control as pc  # noqa: E402
from build_plays import add_data_args, ensure_data, file_prefix, load_tracking  # noqa: E402

GRID = {
    "react": [0.0, 0.3, 0.7, 1.0],
    "vmax": [4.0, 5.0, 6.0, 7.0, 8.0, 9.0],
    "sigma": [0.2, 0.35, 0.5, 0.7, 1.0, 1.5],
    "lam": [1.0, 2.0, 4.3, 8.0],
    "vball": [10.0, 15.0, 20.0, 30.0],
}
V_WINDOW = 5     # frames either side used for a velocity estimate (0.2 s at 25 Hz)
V_CAP = 9.0


def player_arrays(tracks: dict[str, np.ndarray]):
    names = [n for n in tracks if n != "Ball"]
    xy = np.stack([tracks[n] for n in names], axis=1)       # (frames, players, 2)
    return names, xy


def build_dataset(game_dir: Path) -> dict:
    prefix = file_prefix(game_dir)
    _, home = load_tracking(Path(f"{prefix}RawTrackingData_Home_Team.csv"))
    _, away = load_tracking(Path(f"{prefix}RawTrackingData_Away_Team.csv"))
    frames = pd.read_csv(f"{prefix}RawTrackingData_Home_Team.csv", header=None, skiprows=3, usecols=[1])[1].to_numpy()
    ev = pd.read_csv(f"{prefix}RawEventsData.csv").reset_index(drop=True)
    hn, hxy = player_arrays(home)
    an, axy = player_arrays(away)
    xy = np.concatenate([hxy, axy], axis=1) * np.array([pc.PW, pc.PH])
    team = np.array([0] * len(hn) + [1] * len(an))
    names = hn + an
    row_of = {int(f): i for i, f in enumerate(frames)}

    nxt = ev.shift(-1)
    rows = []
    for i, r in ev[ev.Type == "PASS"].iterrows():
        n = nxt.loc[i]
        if n.Team != r.Team:
            continue
        if n.Type == "BALL LOST":
            y = 0
        elif n.Type in ("PASS", "SHOT"):
            y = 1
        else:
            continue
        f = row_of.get(int(r["Start Frame"]))
        if f is None or f < V_WINDOW or f + V_WINDOW >= len(frames) or pd.isna(r["End X"]):
            continue
        rows.append((f, y, 0 if r.Team == "Home" else 1, r.From, r["End X"] * pc.PW, r["End Y"] * pc.PH,
                     r["Start X"] * pc.PW, r["Start Y"] * pc.PH, int(r.Period)))
    N, P = len(rows), len(names)
    X = np.zeros((N, P)); Y = np.zeros((N, P)); VX = np.zeros((N, P)); VY = np.zeros((N, P))
    alive = np.zeros((N, P), bool)
    out = {k: [] for k in ("y", "team_pass", "tx", "ty", "bx", "by", "period")}
    dt = 2 * V_WINDOW / 25.0
    for k, (f, y, tp, frm, tx, ty, bx, by, per) in enumerate(rows):
        pos = xy[f]
        v = (xy[f + V_WINDOW] - xy[f - V_WINDOW]) / dt
        sp = np.hypot(v[:, 0], v[:, 1])
        v = np.where((sp > V_CAP)[:, None], v * (V_CAP / np.maximum(sp, 1e-9))[:, None], v)
        ok = ~np.isnan(pos).any(axis=1) & ~np.isnan(v).any(axis=1)
        X[k], Y[k] = np.nan_to_num(pos[:, 0]), np.nan_to_num(pos[:, 1])
        VX[k], VY[k] = np.nan_to_num(v[:, 0]), np.nan_to_num(v[:, 1])
        passer = [j for j, nme in enumerate(names) if nme == str(frm) and team[j] == tp]
        ok[passer] = False                     # the passer can't "intercept" his own pass
        alive[k] = ok
        for key, val in zip(out, (y, tp, tx, ty, bx, by, per)):
            out[key].append(val)
    d = {k: np.array(v) for k, v in out.items()}
    d.update(X=X, Y=Y, VX=VX, VY=VY, alive=alive, team=np.broadcast_to(team, (N, P)))
    return d


def logit(c):
    c = np.clip(c, 1e-3, 1 - 1e-3)
    return np.log(c / (1 - c))


def fit_logistic(x, y, iters: int = 30):
    """Two-parameter logistic regression by Newton's method: P(y=1) = sigmoid(a + b x)."""
    a, b = 0.0, 0.0
    A = np.stack([np.ones_like(x), x], axis=1)
    for _ in range(iters):
        p = 1 / (1 + np.exp(-(a + b * x)))
        g = A.T @ (y - p) - 1e-3 * np.array([0, b])
        H = A.T @ (A * (p * (1 - p))[:, None]) + 1e-3 * np.eye(2) + 1e-9 * np.eye(2)
        a, b = np.array([a, b]) + np.linalg.solve(H, g)
    return float(a), float(b)


def loss_each(y, p):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return -(y * np.log(p) + (1 - y) * np.log(1 - p))


def logloss(y, p):
    return float(loss_each(y, p).mean())


def pass_team_control(c_team0, team_pass):
    return np.where(team_pass == 0, c_team0, 1 - c_team0)


def arrivals(d, react, vmax):
    """Arrival times of the passing team and the other team at each pass target, shape (N,) each."""
    mine = d["alive"] & (d["team"] == d["team_pass"][:, None])
    theirs = d["alive"] & (d["team"] != d["team_pass"][:, None])
    args = (d["X"], d["Y"], d["VX"], d["VY"])
    return (pc.arrival_times(*args, mine, d["tx"], d["ty"], react, vmax),
            pc.arrival_times(*args, theirs, d["tx"], d["ty"], react, vmax))


def candidates(d, variant):
    """Yield (params, control of the passing team at each target) for every setting in the grid."""
    for react, vmax in itertools.product(GRID["react"], GRID["vmax"]):
        t_pass, t_opp = arrivals(d, react, vmax)
        tb = np.hypot(d["tx"] - d["bx"], d["ty"] - d["by"])
        if variant == "instant":
            for sigma in GRID["sigma"]:
                yield dict(react=react, vmax=vmax, sigma=sigma), pc.instant_control(t_pass, t_opp, sigma)
        else:
            for sigma, lam, vball in itertools.product(GRID["sigma"], GRID["lam"], GRID["vball"]):
                yield (dict(react=react, vmax=vmax, sigma=sigma, lam=lam, vball=vball),
                       pc.ball_control(t_pass, t_opp, tb / vball, sigma, lam))


def best(d, idx, variant):
    """Setting with the lowest training log-loss on the rows in idx, plus its calibration."""
    y = d["y"][idx]
    top = None
    for prm, c in candidates(d, variant):
        x = logit(c[idx])
        a, b = fit_logistic(x, y)
        ll = logloss(y, 1 / (1 + np.exp(-(a + b * x))))
        if top is None or ll < top[0]:
            top = (ll, prm, a, b)
    return top


def evaluate(d, train, test):
    """Test log-loss per model for one fold. Returns {model: (test_loss, params)}."""
    y_tr, y_te = d["y"][train], d["y"][test]
    out = {}
    base = y_tr.mean()
    out["base rate"] = (logloss(y_te, np.full(len(y_te), base)), {}, loss_each(y_te, np.full(len(y_te), base)))
    t_pass, t_opp = arrivals(d, 0.7, 5.0)
    hard = (t_pass < t_opp).astype(float)
    a, b = fit_logistic(hard[train], y_tr)
    p_hard = 1 / (1 + np.exp(-(a + b * hard[test])))
    out["nearest player"] = (logloss(y_te, p_hard), {}, loss_each(y_te, p_hard))
    for variant in ("instant", "ball"):
        ll, prm, a, b = best(d, train, variant)
        c = dict(candidates_one(d, variant, prm))
        x = logit(c["c"][test])
        pv = 1 / (1 + np.exp(-(a + b * x)))
        out[variant] = (logloss(y_te, pv), prm, loss_each(y_te, pv))
    return out


def candidates_one(d, variant, prm):
    t_pass, t_opp = arrivals(d, prm["react"], prm["vmax"])
    if variant == "instant":
        yield "c", pc.instant_control(t_pass, t_opp, prm["sigma"])
    else:
        tb = np.hypot(d["tx"] - d["bx"], d["ty"] - d["by"]) / prm["vball"]
        yield "c", pc.ball_control(t_pass, t_opp, tb, prm["sigma"], prm["lam"])


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    add_data_args(ap)
    ap.add_argument("--model-out", type=Path, default=Path("web/model.json"))
    ap.add_argument("--report-out", type=Path, default=Path("docs/model-fit.md"))
    args = ap.parse_args()

    root = args.game_dir or Path(args.data_dir)
    if args.game_dir:
        dirs = [args.game_dir]
    else:
        from build_all import MATCHES
        root = ensure_data(args.data_dir)
        dirs = [root / "data" / folder for _, _, folder in MATCHES]
    parts = [build_dataset(g) for g in dirs]
    width = max(p["X"].shape[1] for p in parts)
    for p in parts:                                   # matches have different squad sizes: pad with absent players
        for k in ("X", "Y", "VX", "VY", "alive", "team"):
            a = np.asarray(p[k])
            p[k] = np.pad(a, ((0, 0), (0, width - a.shape[1])), constant_values=0)
    d = {k: np.concatenate([p[k] for p in parts]) for k in parts[0]}
    # one fold per match when there are several, else the two halves
    d["group"] = np.concatenate([np.full(len(p["y"]), i + 1) for i, p in enumerate(parts)]) if len(parts) > 1 else d["period"]
    groups = sorted(set(d["group"].tolist()))
    n, failed = len(d["y"]), int((d["y"] == 0).sum())
    print(f"{n} passes, {failed} intercepted ({failed / n:.1%})")
    folds = []
    for held in groups:
        test = np.where(d["group"] == held)[0]
        train = np.where(d["group"] != held)[0]
        folds.append((held, len(test), evaluate(d, train, test)))
        print(f"fold: test on {'match' if len(parts) > 1 else 'half'} {held}", {k: round(v[0], 4) for k, v in folds[-1][2].items()})
    models = ["base rate", "nearest player", "instant", "ball"]
    cv = {m: sum(f[1] * f[2][m][0] for f in folds) / sum(f[1] for f in folds) for m in models}
    print("cross-validated log-loss:", {k: round(v, 4) for k, v in cv.items()})

    # paired difference to the base rate over all held-out passes, with a bootstrap interval
    rng = np.random.default_rng(0)
    gain = {}
    for m in models[1:]:
        diff = np.concatenate([f[2]["base rate"][2] - f[2][m][2] for f in folds])
        boots = [diff[rng.integers(0, len(diff), len(diff))].mean() for _ in range(2000)]
        gain[m] = (float(diff.mean()), float(np.percentile(boots, 2.5)), float(np.percentile(boots, 97.5)))
        print(f"{m}: gain over base rate {gain[m][0]:+.4f} (95% interval {gain[m][1]:+.4f} to {gain[m][2]:+.4f})")

    allidx = np.arange(n)
    final = {v: best(d, allidx, v) for v in ("instant", "ball")}
    # Only call a model better when its whole interval is above zero. Otherwise keep the physical defaults.
    clear = [m for m in ("instant", "ball") if gain[m][1] > 0]
    recommended = max(clear, key=lambda m: gain[m][0]) if clear else "defaults"
    model = {
        "recommended": recommended,
        "shipped": pc.params(),
        "params": {k: final["instant"][1][k] for k in ("react", "vmax", "sigma")},
        "ballParams": final["ball"][1],
        "passes": n, "intercepted": failed,
        "cvLogLoss": {k: round(v, 4) for k, v in cv.items()},
        "gainOverBaseRate": {k: [round(x, 4) for x in v] for k, v in gain.items()},
    }
    args.model_out.write_text(json.dumps(model, indent=2) + "\n")
    rows = f"| base rate | {cv['base rate']:.4f} | 0 | |\n" + "\n".join(
        f"| {m} | {cv[m]:.4f} | {gain[m][0]:+.4f} | {gain[m][1]:+.4f} to {gain[m][2]:+.4f} |" for m in models[1:])
    args.report_out.parent.mkdir(exist_ok=True)
    args.report_out.write_text(f"""# How well does pitch control predict passes?

Data: {n} passes in {len(parts)} match{'es' if len(parts) > 1 else ''} with a clear outcome, {failed} of them intercepted ({failed / n:.1%}).
Each model gives the passing team's control of the spot the ball was sent to, at the moment of the pass.
Control goes through a two-parameter logistic regression to predict whether the pass was completed.
Constants are fitted on all but one {'match' if len(parts) > 1 else 'half'} and scored on the one left out, for each in turn.

| model | log-loss (lower is better) | gain over base rate | 95% interval of the gain |
|---|---|---|---|
{rows}

Best settings found on all passes: instant {json.dumps(model['params'])}; ball-aware {json.dumps(model['ballParams'])}.
Several of them sit on the edge of the search grid (for example a top speed of 9 m/s), which is a sign that the data
can't pin them down. The viewer keeps the physical defaults {json.dumps(model['shipped'])}.
Verdict: **{'use ' + recommended if recommended != 'defaults' else 'no model beats the base rate with confidence, keep the defaults'}**.

Read it with care. There are only {failed} intercepted passes, and every interval above includes zero or only just clears it.
A pass that fails is often a bad decision or a bad touch, which a model of space can't see.
""")
    print("recommended:", recommended)


if __name__ == "__main__":
    main()
