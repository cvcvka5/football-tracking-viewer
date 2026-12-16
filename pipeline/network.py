"""Passing network per team, from the event log.

A node is a player at the average spot where he played passes from and received them, with the pitch
flipped in each half so the team always attacks to the right. An edge counts the completed passes from one
player to another. A pass counts as completed when its recipient is named in the event log.
Per team it also reports graph measures on the drawn network (undirected, edge weight = passes between a pair):
betweenness (shortest paths with length 1/passes), eigenvector centrality, local clustering, and the algebraic
connectivity (second-smallest eigenvalue of the Laplacian built from each pair's share of all drawn passes).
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


def graph_metrics(nodes: list[dict], edges: list[dict]) -> dict:
    """Centrality measures on the drawn network. Small graph (at most about 16 nodes), so plain NumPy is enough."""
    ids = [n["p"] for n in nodes]
    k = len(ids)
    if k < 3:
        return {"lambda2": 0.0, "density": 0.0}
    ix = {p: i for i, p in enumerate(ids)}
    W = np.zeros((k, k))
    for e in edges:
        if e["a"] in ix and e["b"] in ix:
            W[ix[e["a"]], ix[e["b"]]] = W[ix[e["b"]], ix[e["a"]]] = e["n"]
    A = (W > 0).astype(float)
    D = np.where(W > 0, 1.0 / np.where(W > 0, W, 1), np.inf)
    np.fill_diagonal(D, 0)
    dist, sigma = D.copy(), A.copy() + np.eye(k)          # shortest-path length and number of shortest paths
    # Floyd-Warshall with path counting (ties are rare with 1/n weights, so counts stay near 1)
    sigma = np.where(np.isfinite(D) & (D > 0), 1.0, np.eye(k))
    for m in range(k):
        for i in range(k):
            for j in range(k):
                if i == j or i == m or j == m:
                    continue
                via = dist[i, m] + dist[m, j]
                if via < dist[i, j] - 1e-12:
                    dist[i, j], sigma[i, j] = via, sigma[i, m] * sigma[m, j]
                elif np.isfinite(via) and np.isfinite(dist[i, j]) and abs(via - dist[i, j]) <= 1e-12:
                    sigma[i, j] += sigma[i, m] * sigma[m, j]
    bet = np.zeros(k)
    for s_ in range(k):
        for t_ in range(s_ + 1, k):
            if not np.isfinite(dist[s_, t_]):
                continue
            for v in range(k):
                if v in (s_, t_):
                    continue
                if abs(dist[s_, v] + dist[v, t_] - dist[s_, t_]) <= 1e-12:
                    bet[v] += sigma[s_, v] * sigma[v, t_] / sigma[s_, t_]
    bet /= max(1, (k - 1) * (k - 2) / 2)
    vals, vecs = np.linalg.eigh(W)
    eig = np.abs(vecs[:, -1]); eig = eig / eig.max() if eig.max() > 0 else eig
    clu = np.zeros(k)
    for i in range(k):
        nb = np.flatnonzero(A[i])
        if len(nb) >= 2:
            clu[i] = A[np.ix_(nb, nb)].sum() / (len(nb) * (len(nb) - 1))
    Wn = W / W.sum() * 2 if W.sum() else W              # each pair's share of all drawn passes (sums to 1 over pairs)
    L = np.diag(Wn.sum(1)) - Wn
    lam2 = float(np.sort(np.linalg.eigvalsh(L))[1])
    for n, b, e, c in zip(nodes, bet, eig, clu):
        n["bet"], n["eig"], n["clu"] = round(float(b), 3), round(float(e), 3), round(float(c), 3)
    return {"lambda2": round(lam2, 4), "density": round(float(A.sum() / (k * (k - 1))), 3)}


def analyse(game_dir: Path) -> dict:
    events = pd.read_csv(f"{file_prefix(game_dir)}RawEventsData.csv")
    dirs = attack_directions(events)
    out = {t: team_network(events, t, dirs) for t in ("Home", "Away")}
    for t in out:
        out[t]["graph"] = graph_metrics(out[t]["nodes"], out[t]["edges"])
    return out
