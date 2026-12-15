"""Build the data for every match: plays, whole-match stats, pressing, passing networks and the match list.

Writes web/data/matches.json and, per match, web/data/<id>/plays.json, web/data/<id>/plays/*.json and
web/data/<id>/match-stats.json pressing.json network.json and timeline.json. Matches are Metrica sample games 1 and 2, which share one CSV layout.
(Sample game 3 comes in a different format and isn't read.)
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_plays as bp  # noqa: E402
import match_stats as ms  # noqa: E402
import network  # noqa: E402
import pressing  # noqa: E402
import timeline  # noqa: E402

MATCHES = [("m1", "Sample Game 1", "Sample_Game_1"), ("m2", "Sample Game 2", "Sample_Game_2")]


def build_all(root: Path, out: Path) -> list[dict]:
    index = []
    for mid, name, folder in MATCHES:
        game_dir = root / "data" / folder
        if not game_dir.is_dir():
            print(f"skip {name}: {game_dir} not found", file=sys.stderr)
            continue
        plays = bp.build_plays(game_dir)
        mdir = out / mid
        bp.write_json(plays, mdir / "plays.json")
        (mdir / "match-stats.json").write_text(json.dumps(ms.match_stats(game_dir), separators=(",", ":")) + "\n")
        (mdir / "pressing.json").write_text(json.dumps(pressing.analyse(game_dir), separators=(",", ":")) + "\n")
        (mdir / "network.json").write_text(json.dumps(network.analyse(game_dir), separators=(",", ":")) + "\n")
        (mdir / "timeline.json").write_text(json.dumps(timeline.analyse(game_dir), separators=(",", ":")) + "\n")
        by = {k: sum(p["kind"] == k for p in plays) for k in bp.KINDS}
        index.append({"id": mid, "name": name, "plays": by})
        print(f"{name}: {len(plays)} plays {by}")
    out.mkdir(parents=True, exist_ok=True)
    (out / "matches.json").write_text(json.dumps(index) + "\n")
    return index


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data-dir", type=Path, default=Path(".cache/metrica-sample-data"))
    ap.add_argument("--out", type=Path, default=Path("web/data"))
    a = ap.parse_args()
    root = bp.ensure_data(a.data_dir)
    if not build_all(root, a.out):
        sys.exit("No matches built.")


if __name__ == "__main__":
    main()
