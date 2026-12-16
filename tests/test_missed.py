import json
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "web" / "data"


def test_missed_output_is_consistent():
    for mid in ("m1", "d4"):
        f = DATA / mid / "missed.json"
        if not f.exists():
            continue
        m = json.loads(f.read_text())
        assert m["passes"] > 100
        for r in m["top"]:
            assert r["best"] >= r["played"] >= 0
            assert abs(r["gap"] - (r["best"] - r["played"])) < 0.01
        gaps = [r["gap"] for r in m["top"]]
        assert gaps == sorted(gaps, reverse=True)


def test_network_metrics_star_and_triangle():
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
    import network
    nodes = [{"p": str(i)} for i in range(4)]
    star = network.graph_metrics(nodes, [{"a": "0", "b": str(i), "n": 5} for i in (1, 2, 3)])
    assert nodes[0]["bet"] == 1.0 and nodes[1]["bet"] == 0.0 and nodes[0]["clu"] == 0.0
    tri_nodes = [{"p": str(i)} for i in range(3)]
    tri = network.graph_metrics(tri_nodes, [{"a": a, "b": b, "n": 5} for a, b in (("0", "1"), ("1", "2"), ("0", "2"))])
    assert tri_nodes[0]["clu"] == 1.0 and tri["density"] == 1.0
    assert tri["lambda2"] > star["lambda2"]


def test_xt_grid_rises_towards_goal():
    import numpy as np
    xt = json.loads((DATA / "xt.json").read_text())
    g = np.array(xt["xt"]).reshape(xt["ny"], xt["nx"])
    cols = g.mean(0)
    assert cols[-1] > 3 * cols[0] and cols[-2] > cols[len(cols) // 2]
    assert xt["n"]["shots"] > 100 and 0 < min(xt["xt"]) and max(xt["xt"]) < 0.5


def test_a_pass_before_a_trimmed_play_starts_is_not_linked_to_it():
    import sys
    sys.path.insert(0, str(DATA.parents[1] / "pipeline"))
    import missed
    game = DATA.parents[1] / "examples" / "synthetic-game"
    xt = json.loads((DATA / "xt.json").read_text())
    plays = [{"id": "b01", "clock": 15, "at": 5.0}, {"id": "g01", "clock": 16, "at": 5.0}]   # windows 10-18 s and 11-19 s
    link = {r["t"]: r["play"] for r in missed.analyse(game, xt, plays)["top"]}
    assert link[11.2] == "b01"
    assert link[9.2] is None
