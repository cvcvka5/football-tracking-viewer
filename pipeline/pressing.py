"""Counter-pressing after lost balls, from the event log and the tracking data.

For every BALL LOST event, one second later, count the losing team's players within PRESS_RADIUS of the
ball, and check whether that team had the ball back within REGAIN_S: its next event inside the window is a
RECOVERY, PASS or SHOT. Per team that gives the regain rate and the average number of players close to the
ball. It says nothing about why the ball came back (a long pressing spell, or a lucky bounce).

Writes web/data/<match>/pressing.json via build_all.py.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from build_plays import file_prefix, load_tracking

PW, PH = 105.0, 68.0
PRESS_RADIUS = 8.0     # metres
LOOK_S = 1.0           # count players this long after the loss
REGAIN_S = 5.0         # seconds the team has to get the ball back
GOOD = ("RECOVERY", "PASS", "SHOT")


def analyse(game_dir: Path) -> dict:
    prefix = file_prefix(game_dir)
    time_s, home = load_tracking(Path(f"{prefix}RawTrackingData_Home_Team.csv"))
    _, away = load_tracking(Path(f"{prefix}RawTrackingData_Away_Team.csv"))
    ev = pd.read_csv(f"{prefix}RawEventsData.csv").reset_index(drop=True)
    ball = home["Ball"] * [PW, PH]
    squads = {"Home": np.stack([v for k, v in home.items() if k != "Ball"], axis=1) * [PW, PH],
              "Away": np.stack([v for k, v in away.items() if k != "Ball"], axis=1) * [PW, PH]}
    out_events, tot = [], {"Home": [], "Away": []}
    for i, r in ev[ev.Type == "BALL LOST"].iterrows():
        t0 = float(r["Start Time [s]"])
        k = int(np.searchsorted(time_s, t0 + LOOK_S))
        if k >= len(time_s) or np.isnan(ball[k]).any():
            continue
        d = np.hypot(*(squads[r.Team][k] - ball[k]).T)
        near = int((d <= PRESS_RADIUS).sum())          # NaN (absent players) compare False
        later = ev[(ev.Team == r.Team) & (ev["Start Time [s]"] > t0) & (ev["Start Time [s]"] <= t0 + REGAIN_S)
                   & ev.Type.isin(GOOD)]
        regained = bool(len(later))
        out_events.append({"t": round(t0, 1), "team": r.Team, "period": int(r.Period), "near": near, "regained": regained})
        tot[r.Team].append((near, regained))
    teams = {}
    for team, rows in tot.items():
        n = len(rows)
        teams[team] = {"losses": n,
                       "regain_pct": round(100 * sum(r for _, r in rows) / n, 1) if n else None,
                       "avg_near": round(sum(x for x, _ in rows) / n, 2) if n else None}
    return {"radius_m": PRESS_RADIUS, "regain_s": REGAIN_S, "teams": teams, "events": out_events}
