"""Build the data for every match: plays, whole-match stats, pressing, passing networks and the match list.

Writes web/data/matches.json and, per match, web/data/<id>/plays.json, web/data/<id>/plays/*.json and
web/data/<id>/match-stats.json pressing.json network.json and timeline.json. Matches are Metrica sample games 1 and 2, which share one CSV layout, plus any DFL open matches converted by fetch_dfl.py.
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
import missed  # noqa: E402
import export_lab  # noqa: E402
import xt as xtmod  # noqa: E402

MATCHES = [("m1", "Sample Game 1", "Sample_Game_1"), ("m2", "Sample Game 2", "Sample_Game_2")]


def dfl_matches(cache: Path) -> list[tuple[str, str, Path]]:
    """The DFL open matches that pipeline/fetch_dfl.py has already converted, as (id, name, folder)."""
    import fetch_dfl as fd
    found = []
    for k, m in enumerate(fd.MATCHES, 1):
        folder = cache / m
        info = sorted((cache / "raw").glob(f"DFL_02_01_matchinformation_*{m}.xml"))
        if folder.is_dir() and list(folder.glob("*RawEventsData.csv")) and info:
            home, away = fd.names(info[0])
            found.append((f"d{k}", f"{home} vs {away}", folder))
    return found


def build_all(root: Path, out: Path, dfl_cache: Path | None = None) -> list[dict]:
    index = []
    games = [(mid, name, root / "data" / folder) for mid, name, folder in MATCHES]
    if dfl_cache is not None:
        games += dfl_matches(dfl_cache)
    # Expected threat is refitted whenever the DFL files are at hand, otherwise the committed web/data/xt.json is used.
    out.mkdir(parents=True, exist_ok=True)
    xt_path = out / "xt.json"
    dirs = [g for _, _, g in games if g.is_dir()]
    if dfl_cache is not None and any(p.is_dir() for p in dfl_cache.glob("J03*")) or not xt_path.exists():
        xt_path.write_text(json.dumps(xtmod.fit(dirs), separators=(",", ":")) + "\n")
    metrica = [g for _, _, g in games[:2] if g.is_dir()]
    if len(metrica) == 2:
        export_lab.export(metrica, out / "model-lab.json")
    for mid, name, game_dir in games:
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
        missed.write(game_dir, xt_path, json.loads((mdir / "plays.json").read_text()), mdir / "missed.json")
        by = {k: sum(p["kind"] == k for p in plays) for k in bp.KINDS}
        index.append({"id": mid, "name": name, "plays": by})
        print(f"{name}: {len(plays)} plays {by}")
    out.mkdir(parents=True, exist_ok=True)
    # The DFL matches are too big to fetch on every build, so their derived files (web/data/d*) are committed together
    # with this list. With the converted CSVs at hand they are rebuilt, without them the committed ones are used.
    committed = out / "dfl-matches.json"
    if dfl_cache is not None and any(i["id"].startswith("d") for i in index):
        committed.write_text(json.dumps([i for i in index if i["id"].startswith("d")]) + "\n")
    elif committed.exists():
        index += [i for i in json.loads(committed.read_text()) if (out / i["id"] / "plays.json").exists()]
    (out / "matches.json").write_text(json.dumps(index) + "\n")
    return index


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data-dir", type=Path, default=Path(".cache/metrica-sample-data"))
    ap.add_argument("--out", type=Path, default=Path("web/data"))
    ap.add_argument("--dfl-cache", type=Path, default=Path(".cache/dfl"),
                    help="where pipeline/fetch_dfl.py put the converted DFL matches (skipped if empty)")
    a = ap.parse_args()
    root = bp.ensure_data(a.data_dir)
    if not build_all(root, a.out, a.dfl_cache):
        sys.exit("No matches built.")


if __name__ == "__main__":
    main()
