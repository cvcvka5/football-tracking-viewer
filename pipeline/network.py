"""Passing network per team, from the event log.

A node is a player at the average spot where he played passes from and received them, with the pitch
flipped in each half so the team always attacks to the right. An edge counts the completed passes from one
player to another. A pass counts as completed when its recipient is named in the event log.
Writes web/data/<match>/network.json via build_all.py.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import pandas as pd

from build_plays import attack_directions, file_prefix, shirt

MIN_NODE = 5     # touches (passes made plus received) for a player to be drawn
MIN_EDGE = 3     # passes between two players for a line to be drawn


def team_network(events: pd.DataFrame, team: str, dirs: dict) -> dict:
    passes = events[(events.Type == "PASS") & (events.Team == team) & events.To.notna()]
    spots: dict[str, list] = defaultdict(list)
    edges: Counter = Counter()
    for _, r in passes.iterrows():
        d = dirs.get((team, int(r.Period)))
        if d is None or r[["Start X", "Start Y", "End X", "End Y"]].isna().any():
            continue
        f = (lambda x: x) if d else (lambda x: 1 - x)
        a, b = shirt(r["From"]), shirt(r["To"])
        spots[a].append((f(r["Start X"]), r["Start Y"] if d else 1 - r["Start Y"]))
        spots[b].append((f(r["End X"]), r["End Y"] if d else 1 - r["End Y"]))
        edges[(a, b)] += 1
    nodes = [{"p": p, "x": round(float(np.mean([s[0] for s in v])), 3), "y": round(float(np.mean([s[1] for s in v])), 3),
              "touches": len(v)} for p, v in spots.items() if len(v) >= MIN_NODE]
    keep = {n["p"] for n in nodes}
    # one line per pair: passes in both directions are added together
    pair: Counter = Counter()
    for (a, b), n in edges.items():
        if a in keep and b in keep and a != b:
            pair[tuple(sorted((a, b)))] += n
    return {"passes": int(len(passes)), "nodes": sorted(nodes, key=lambda n: -n["touches"]),
            "edges": [{"a": a, "b": b, "n": n} for (a, b), n in pair.most_common() if n >= MIN_EDGE]}


def analyse(game_dir: Path) -> dict:
    events = pd.read_csv(f"{file_prefix(game_dir)}RawEventsData.csv")
    dirs = attack_directions(events)
    return {t: team_network(events, t, dirs) for t in ("Home", "Away")}
