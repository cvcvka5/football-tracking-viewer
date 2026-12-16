"""Passes where a better option was open, for a whole match.

For every completed pass with a named receiver it compares the pass played with the best option the passer had at that
moment, using the same rule as the viewer's "Pass options": a teammate within 35 m, no defender within 2.5 m of the pass
line, and the pass must add expected threat (xT, from pipeline/xt.py). The value of an option is the attacking team's
pitch control at the teammate's spot times the gain in xT, times 100. A pass that is blocked or goes backwards is
worth 0. "Threat left on the table" is the best option's value minus the played pass's value.

This is a comparison under a simple model. It does not know what the passer saw, what the coach asked for, or what
happened next, and a safe pass scores low by design. Writes web/data/<match>/missed.json via build_all.py.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

import pitch_control as pc
from build_plays import attack_directions, file_prefix, load_tracking, shirt

HZ = 25
MAX_PASS, LANE = 35.0, 2.5
FAR = 1e6
TOP = 15


def seg_dist(px, py, ax, ay, bx, by):
    abx, aby = bx - ax, by - ay
    L2 = abx * abx + aby * aby
    t = np.clip(((px - ax) * abx + (py - ay) * aby) / np.where(L2 == 0, 1, L2), 0, 1)
    return np.hypot(px - (ax + t * abx), py - (ay + t * aby))


def xt_at(xt, x, y):
    c = int(np.clip(x / pc.PW * xt["nx"], 0, xt["nx"] - 1))
    r = int(np.clip(y / pc.PH * xt["ny"], 0, xt["ny"] - 1))
    return xt["xt"][r * xt["nx"] + c]


def analyse(game_dir: Path, xt: dict, plays: list[dict]) -> dict:
    prefix = file_prefix(game_dir)
    time_s, home = load_tracking(Path(f"{prefix}RawTrackingData_Home_Team.csv"))
    _, away = load_tracking(Path(f"{prefix}RawTrackingData_Away_Team.csv"))
    names = [shirt(k) for k in home if k != "Ball"] + [shirt(k) for k in away if k != "Ball"]
    nh = sum(k != "Ball" for k in home)
    xy = np.stack([v for k, v in home.items() if k != "Ball"] + [v for k, v in away.items() if k != "Ball"], axis=1)
    xy = xy * np.array([pc.PW, pc.PH])
    team = np.array([0] * nh + [1] * (len(names) - nh))
    events = pd.read_csv(f"{prefix}RawEventsData.csv")
    dirs = attack_directions(events)
    rows = []
    w = 5
    for _, r in events[(events.Type == "PASS") & events.To.notna()].iterrows():
        right = dirs.get((r.Team, int(r.Period)))
        if right is None:
            continue
        f = int(np.searchsorted(time_s, r["Start Time [s]"]))
        if f < w or f >= len(time_s) - w:
            continue
        pos = xy[f].copy()
        vel = (xy[f + w] - xy[f - w]) / (2 * w / HZ)
        vel = np.where(np.hypot(vel[:, 0], vel[:, 1])[:, None] > 9, 0, vel)
        gone = np.isnan(pos).any(axis=1) | np.isnan(vel).any(axis=1)
        if not right:                                     # play every pass towards +x
            pos = np.array([pc.PW, pc.PH]) - pos
            vel = -vel
        atk = 0 if r.Team == "Home" else 1
        a, b = shirt(r["From"]), shirt(r.To)
        mine_idx = [i for i in range(len(names)) if team[i] == atk and not gone[i]]
        car = next((i for i in mine_idx if names[i] == a), None)
        rec = next((i for i in mine_idx if names[i] == b), None)
        if car is None or rec is None:
            continue
        P = np.where(gone[:, None], FAR, pos)
        V = np.where(gone[:, None], 0.0, vel)
        opp = [i for i in range(len(names)) if team[i] != atk and not gone[i]]

        def value(q):
            d = float(np.hypot(*(pos[q] - pos[car])))
            if q == car or d > MAX_PASS:
                return None
            dxt = xt_at(xt, *pos[q]) - xt_at(xt, *pos[car])
            c = pc.control_at(P[:, 0], P[:, 1], V[:, 0], V[:, 1], team, np.array(pos[q][0]), np.array(pos[q][1]))
            mine = float(c if atk == 0 else 1 - c)
            clear = all(seg_dist(pos[o][0], pos[o][1], *pos[car], *pos[q]) >= LANE for o in opp)
            out = sum(1 for o in opp if pos[car][0] < pos[o][0] <= pos[q][0])
            return {"q": q, "score": mine * dxt * 100 if clear and dxt > 0 else 0.0, "out": out}

        played = value(rec) or {"q": rec, "score": 0.0, "out": 0}
        opts = [v for v in (value(q) for q in mine_idx) if v]
        best = max(opts, key=lambda v: v["score"]) if opts else None
        if best is None or best["score"] <= 0:
            best = played
        rows.append({"t": float(r["Start Time [s]"]), "period": int(r.Period), "team": r.Team, "from": a, "to": b,
                     "played": round(played["score"], 3), "best": round(best["score"], 3), "bestq": names[best["q"]],
                     "out_played": played["out"], "out_best": best["out"],
                     "gap": round(max(0.0, best["score"] - played["score"]), 3)})
    df = pd.DataFrame(rows)

    def link(t):
        for p in plays:
            if p["clock"] - p.get("at", 16) <= t <= p["clock"] + 3:
                return p["id"]
        return None

    teams = {}
    for side in ("Home", "Away"):
        d = df[df.team == side]
        teams[side] = {"passes": int(len(d)), "mean_played": round(float(d.played.mean()), 3) if len(d) else 0,
                       "mean_best": round(float(d.best.mean()), 3) if len(d) else 0,
                       "mean_gap": round(float(d.gap.mean()), 3) if len(d) else 0}
    players = []
    for (side, p), d in df.groupby(["team", "from"]):
        if len(d) >= 15:
            players.append({"team": side, "p": p, "passes": int(len(d)), "mean_gap": round(float(d.gap.mean()), 3),
                            "mean_played": round(float(d.played.mean()), 3)})
    players.sort(key=lambda x: -x["mean_gap"])
    top = []
    for _, r in df.sort_values("gap", ascending=False).head(TOP).iterrows():
        top.append({**{k: (r[k].item() if hasattr(r[k], "item") else r[k]) for k in df.columns}, "play": link(r.t)})
    return {"passes": int(len(df)), "teams": teams, "players": players[:12], "top": top}


def write(game_dir: Path, xt_path: Path, plays: list[dict], out: Path) -> None:
    out.write_text(json.dumps(analyse(game_dir, json.loads(xt_path.read_text()), plays), separators=(",", ":")) + "\n")
