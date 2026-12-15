"""Write a small made-up game in Metrica's open-data CSV layout, for trying the viewer's loader.

Nothing here is real data. Two minutes of an invented match: 11 against 11, 25 frames per second, a handful of
scripted possessions (a goal, a missed shot, a ball won high up the pitch, a cross into the box for the other team,
and a goal from a corner). Players hold a loose 4-4-2 and drift with the ball. Whoever is closest to each scripted
touch plays it. Run again to rewrite the files (the output is deterministic):

    python examples/make_synthetic_game.py
"""
from __future__ import annotations

import math
import random
from pathlib import Path

OUT = Path(__file__).resolve().parent / "synthetic-game"
NAME = "Synthetic_Game"
HZ, SECONDS = 25, 120
# Home attacks towards x = 1. Base positions (x, y) in 0..1, one per shirt 1..11 (1 is the keeper).
HOME = {1: (.05, .5), 2: (.22, .85), 3: (.20, .62), 4: (.20, .38), 5: (.22, .15), 6: (.45, .88), 7: (.42, .62),
        8: (.42, .38), 9: (.45, .12), 10: (.62, .60), 11: (.62, .40)}
AWAY = {12 + k - 1: (1 - x, 1 - y) for k, (x, y) in HOME.items()}   # shirts 12..22, mirrored, attacking towards x = 0

# (time s, team, x, y, flag). A touch is where the ball is when a player plays it.
# Flags: kickoff, corner, cross (the pass that follows is a cross), shot:<subtype> (the player shoots, ball ends at the
# given point), none otherwise. Consecutive touches by one team are passes, a change of team is a lost and a won ball.
TOUCHES = [
    (2.0, "H", .50, .50, "kickoff"), (3.4, "H", .45, .58, ""), (5.2, "H", .33, .40, ""), (7.2, "H", .42, .17, ""),
    (9.2, "H", .62, .15, ""), (11.2, "H", .70, .42, ""), (13.0, "H", .80, .50, ""), (14.6, "H", .92, .62, ""),
    (16.0, "H", .93, .60, "shot:ON TARGET-GOAL:1.0:.47"),
    (22.0, "A", .50, .50, "kickoff"), (23.5, "A", .42, .58, ""), (25.5, "A", .30, .40, ""), (27.8, "A", .38, .62, ""),
    (30.0, "A", .28, .70, ""), (32.5, "A", .34, .78, ""),
    (34.5, "H", .36, .76, ""), (36.5, "H", .50, .60, ""), (38.5, "H", .64, .40, ""),
    (40.0, "A", .66, .38, ""), (42.0, "A", .55, .50, ""),
    (44.0, "H", .70, .55, ""), (46.0, "H", .80, .48, ""), (48.0, "H", .88, .38, "shot:OFF TARGET-WIDE:1.0:.18"),
    (53.0, "A", .92, .50, ""), (55.0, "A", .80, .30, ""), (57.5, "A", .64, .28, ""), (60.0, "A", .50, .50, ""),
    (62.0, "A", .30, .88, ""), (64.0, "A", .16, .88, "cross"), (66.0, "A", .08, .50, "shot:ON TARGET-SAVED:.0:.52"),
    (70.0, "H", .06, .50, ""), (72.5, "H", .18, .80, ""), (75.0, "H", .40, .85, ""), (77.5, "H", .55, .60, ""),
    (80.0, "H", .66, .50, ""),
    (83.0, "A", .70, .45, ""), (85.0, "A", .55, .55, ""),
    (88.0, "H", .56, .50, ""), (90.0, "H", .66, .25, ""), (92.0, "H", .80, .35, ""),
    (96.0, "A", .84, .32, ""),
    (99.0, "H", .99, .01, "corner"), (101.4, "H", .90, .48, "shot:ON TARGET-GOAL:1.0:.52"),
    (106.0, "A", .50, .50, "kickoff"), (108.0, "A", .42, .44, ""), (111.0, "A", .34, .60, ""),
]


def fmt(v: float) -> str:
    return "NaN" if v is None else f"{v:.5f}"


def build(out: Path = OUT):
    rng = random.Random(7)
    n = HZ * SECONDS
    times = [(f + 1) / HZ for f in range(n)]
    # intended ball path, used to shift the teams: straight lines through the touch points
    pts = [(0.0, .5, .5)] + [(t, x, y) for t, _, x, y, _ in TOUCHES]
    ends = {}                                           # touch index -> where the ball goes next, for shots
    for i, (t, _, x, y, flag) in enumerate(TOUCHES):
        if flag.startswith("shot:"):
            _, _, ex, ey = flag.split(":")[0:1] + flag.split(":")[1:2] + flag.split(":")[2:4]
            ends[i] = (float(ex), float(ey))

    def ball_at(t):
        if t <= pts[0][0]:
            return pts[0][1], pts[0][2]
        for (t0, x0, y0), (t1, x1, y1) in zip(pts, pts[1:]):
            if t0 <= t <= t1:
                k = (t - t0) / (t1 - t0)
                return x0 + k * (x1 - x0), y0 + k * (y1 - y0)
        return pts[-1][1], pts[-1][2]

    phase = {s: rng.uniform(0, 6.28) for s in list(HOME) + list(AWAY)}

    def base_pos(shirt, t):
        bx, by = ball_at(t)
        x0, y0 = (HOME if shirt in HOME else AWAY)[shirt]
        keeper = shirt in (1, 12)
        kx = 0.12 if keeper else 0.42
        x = x0 + kx * (bx - .5) + 0.012 * math.sin(t / 3 + phase[shirt])
        y = y0 + 0.18 * (by - .5) + 0.012 * math.cos(t / 2.4 + phase[shirt])
        return min(.98, max(.02, x)), min(.98, max(.02, y))

    # who plays each touch: the nearest outfield player of that team (not the one who just touched it); keepers only deep
    toucher = []
    for t, team, x, y, flag in TOUCHES:
        recent = {toucher[j] for j in range(len(toucher)) if t - TOUCHES[j][0] < 9}          # nobody plays twice in 9 s
        deep = x < .12 if team == "H" else x > .88          # only the keeper plays a ball in his own box
        squad = list(HOME if team == "H" else AWAY)
        pool = [s_ for s_ in squad if s_ not in recent and ((s_ in (1, 12)) == deep)] or \
               [s_ for s_ in squad if (s_ in (1, 12)) == deep]
        toucher.append(min(pool, key=lambda s_: math.hypot(base_pos(s_, t)[0] - x, base_pos(s_, t)[1] - y)))

    def pos(shirt, t):
        x, y = base_pos(shirt, t)
        for i, (tt, team, tx, ty, flag) in enumerate(TOUCHES):
            if toucher[i] != shirt:
                continue
            bx0, by0 = base_pos(shirt, tt)
            half = max(2.4, 0.35 * math.hypot((tx - bx0) * 105, (ty - by0) * 68))   # a longer run-in for a longer way
            if abs(t - tt) < half:
                w = math.cos((t - tt) / half * math.pi / 2) ** 2          # 1 at the touch, 0 at +- half seconds
                x, y = x + w * (tx - x), y + w * (ty - y)
        return x, y

    # actual ball path: through the touches, then to the shot target
    path = [(0.0, .5, .5)]
    for i, (t, team, x, y, flag) in enumerate(TOUCHES):
        path.append((t, x, y))
        if i in ends:
            path.append((t + 0.8, *ends[i]))
    path.append((SECONDS + 1, path[-1][1], path[-1][2]))

    def ball(t):
        for (t0, x0, y0), (t1, x1, y1) in zip(path, path[1:]):
            if t0 <= t <= t1:
                k = (t - t0) / (t1 - t0) if t1 > t0 else 1
                return x0 + k * (x1 - x0), y0 + k * (y1 - y0)
        return path[-1][1], path[-1][2]

    # trajectories, smoothed so that nobody accelerates like a car (three passes of a 0.5 s moving average)
    track = {s_: [pos(s_, t) for t in times] for s_ in list(HOME) + list(AWAY)}
    for s_ in track:
        for _ in range(3):
            xs, ys, h = [p[0] for p in track[s_]], [p[1] for p in track[s_]], 6
            track[s_] = [(sum(xs[max(0, i - h):i + h + 1]) / len(xs[max(0, i - h):i + h + 1]),
                          sum(ys[max(0, i - h):i + h + 1]) / len(ys[max(0, i - h):i + h + 1])) for i in range(n)]
    rows = {"H": [], "A": []}
    worst, where = 0.0, (0, 0)
    for f, t in enumerate(times):
        bx, by = ball(t)
        for side, shirts in (("H", HOME), ("A", AWAY)):
            cells = []
            for s_ in shirts:
                x, y = track[s_][f]
                if f:
                    v = math.hypot((x - track[s_][f - 1][0]) * 105, (y - track[s_][f - 1][1]) * 68) * HZ
                    if v > worst:
                        worst, where = v, (s_, round(t, 2))
                cells += [fmt(x), fmt(y)]
            cells += [fmt(bx), fmt(by)]
            rows[side].append(f"1,{f + 1},{t:.2f}," + ",".join(cells) + ",")
    print(f"fastest player: {worst:.1f} m/s (shirt {where[0]} at {where[1]} s)")

    def header(side, shirts):
        team = "Home" if side == "H" else "Away"
        return [",,," + ",,".join([team] * len(shirts)) + ",,,",
                ",,," + ",,".join(str(s) for s in shirts) + ",,,",
                "Period,Frame,Time [s]," + ",,".join(f"Player{s}" for s in shirts) + ",,Ball,"]

    # events
    ev = ["Team,Type,Subtype,Period,Start Frame,Start Time [s],End Frame,End Time [s],From,To,Start X,Start Y,End X,End Y"]
    name = {"H": "Home", "A": "Away"}
    fr = lambda t: round(t * HZ)

    def line(team, typ, sub, t0, t1, frm, to, sx, sy, ex, ey):
        ev.append(",".join([name[team], typ, sub, "1", str(fr(t0)), f"{t0:.2f}", str(fr(t1)), f"{t1:.2f}",
                            f"Player{frm}" if frm else "", f"Player{to}" if to else "", fmt(sx), fmt(sy), fmt(ex), fmt(ey)]))

    for i, (t, team, x, y, flag) in enumerate(TOUCHES):
        me = toucher[i]
        nxt = TOUCHES[i + 1] if i + 1 < len(TOUCHES) else None
        prv = TOUCHES[i - 1] if i else None
        if prv and prv[1] != team:                              # the other team lost it, this team won it
            line(prv[1], "BALL LOST", "", prv[0], t, toucher[i - 1], None, prv[2], prv[3], x, y)
            if flag not in ("kickoff", "corner"):
                line(team, "RECOVERY", "", t, t + .2, me, None, x, y, None, None)
        if flag in ("kickoff", "corner"):
            line(team, "SET PIECE", "KICK OFF" if flag == "kickoff" else "CORNER KICK", t, t, me, None, x, y, None, None)
        if flag.startswith("shot:"):
            _, sub, ex, ey = flag.split(":")
            line(team, "SHOT", sub, t, t + .8, me, None, x, y, float(ex), float(ey))
        elif nxt and nxt[1] == team:
            sub = "CROSS" if flag == "cross" or (flag == "corner") else ""
            line(team, "PASS", sub, t, nxt[0], me, toucher[i + 1], x, y, nxt[2], nxt[3])
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{NAME}_RawTrackingData_Home_Team.csv").write_text("\n".join(header("H", HOME) + rows["H"]) + "\n")
    (out / f"{NAME}_RawTrackingData_Away_Team.csv").write_text("\n".join(header("A", AWAY) + rows["A"]) + "\n")
    (out / f"{NAME}_RawEventsData.csv").write_text("\n".join(ev) + "\n")
    print("wrote", out)


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", type=Path, default=OUT)
    build(ap.parse_args().out)
