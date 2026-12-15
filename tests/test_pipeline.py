import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import build_plays as bp  # noqa: E402


def test_clean_turns_nan_into_none():
    assert bp.clean(np.array([0.12345, np.nan, 1.0])) == [0.123, None, 1.0]


def test_pack_players_skips_ball_and_empty_players():
    tracks = {
        "Player7": np.array([[0.1, 0.2], [np.nan, np.nan], [0.3, 0.4]]),
        "Player 26": np.full((3, 2), np.nan),  # substitute who never played in the window
        "Ball": np.array([[0.5, 0.5]] * 3),
    }
    out = bp.pack_players(tracks, np.array([0, 1, 2]))
    assert list(out) == ["7"]
    assert out["7"] == [[0.1, None, 0.3], [0.2, None, 0.4]]


def test_shirt_strips_prefix_and_handles_missing():
    assert bp.shirt("Player 12") == "12"
    assert bp.shirt(float("nan")) == ""


def test_write_json_is_valid_one_play_per_line(tmp_path):
    out = tmp_path / "plays.json"
    bp.write_json([{"a": 1}, {"a": 2}], out)
    assert json.loads(out.read_text()) == [{"a": 1}, {"a": 2}]
    assert out.read_text().count("\n") == 4
