import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import render_assets  # noqa: E402

META = {"team": "Home", "label": "GOAL", "player": "9", "clock_text": "1'", "match_name": "Sample Game 1",
        "match": "m1", "id": "g01"}


def test_share_page_says_how_long_the_play_runs_before_the_goal(tmp_path):
    render_assets.share_page({**META, "at": 5.84}, "https://x", tmp_path / "a.html")
    assert "Watch the 6 seconds before it" in (tmp_path / "a.html").read_text()


def test_share_page_keeps_16_seconds_for_plays_without_an_event_time(tmp_path):
    render_assets.share_page(META, "https://x", tmp_path / "b.html")
    assert "Watch the 16 seconds before it" in (tmp_path / "b.html").read_text()
