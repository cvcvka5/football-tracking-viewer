"""The synthetic example game in examples/: it must build, match the generator, and load the same in the browser code."""
import filecmp
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
GAME = ROOT / "examples" / "synthetic-game"
sys.path.insert(0, str(ROOT / "pipeline"))
sys.path.insert(0, str(ROOT / "examples"))
import build_plays as bp  # noqa: E402
import match_stats as ms  # noqa: E402
import make_synthetic_game as gen  # noqa: E402


def test_the_files_in_the_repo_are_what_the_generator_writes(tmp_path):
    gen.build(tmp_path)
    for f in GAME.glob("*.csv"):
        assert filecmp.cmp(f, tmp_path / f.name, shallow=False), f"{f.name} is out of date: run python examples/make_synthetic_game.py"


def test_the_example_game_gives_the_plays_the_readme_promises():
    plays = bp.build_plays(GAME)
    by = {k: sum(p["kind"] == k for p in plays) for k in bp.KINDS}
    assert by == {"goal": 2, "shot": 2, "box": 4, "turnover": 1}
    assert [p["team"] for p in plays if p["kind"] == "goal"] == ["Home", "Home"]
    cross = [p for p in plays if p["feat"]["crosses"]]
    assert cross and all(p["team"] in ("Home", "Away") for p in cross)


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_browser_loader_reads_the_example_like_the_pipeline(tmp_path):
    bp.write_json(bp.build_plays(GAME), tmp_path / "plays.json")
    (tmp_path / "match-stats.json").write_text(json.dumps(ms.match_stats(GAME)))
    res = subprocess.run(["node", str(ROOT / "tests" / "js" / "ingest.parity.js"), str(GAME), str(tmp_path)], capture_output=True, text=True)
    assert res.returncode == 0, res.stdout + res.stderr
    assert "plays match" in res.stdout and "stats match" in res.stdout
