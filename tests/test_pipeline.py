import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import build_plays as bp  # noqa: E402

COLS = ["Team", "Type", "Subtype", "Period", "Start Time [s]", "End Time [s]", "From", "To",
        "Start X", "Start Y", "End X", "End Y"]


def events(rows):
    return pd.DataFrame(rows, columns=COLS)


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


def test_attack_directions_come_from_shots_and_fill_the_gaps():
    ev = events([
        ["Home", "SHOT", "ON TARGET-SAVED", 1, 10, 11, "Player9", None, .1, .5, -.02, .5],   # home attacks left in half 1
        ["Away", "SHOT", "OFF TARGET-OUT", 2, 3000, 3001, "Player20", None, .2, .5, -.02, .5],  # away attacks left in half 2
    ])
    d = bp.attack_directions(ev)
    assert d[("Home", 1)] is False and d[("Away", 1)] is True
    assert d[("Away", 2)] is False and d[("Home", 2)] is True


def test_in_box_respects_side_and_width():
    assert bp.in_box(0.95, 0.5, True) and not bp.in_box(0.95, 0.5, False)
    assert bp.in_box(0.05, 0.5, False)
    assert not bp.in_box(0.95, 0.05, True)      # far out wide
    assert not bp.in_box(0.7, 0.5, True)        # not deep enough


def test_select_plays_finds_goal_box_entry_and_high_turnover():
    dirs = {("Home", 1): True, ("Away", 1): False}
    ev = events([
        ["Home", "PASS", None, 1, 100, 101, "Player8", "Player9", .6, .5, .92, .5],      # into the box
        ["Home", "PASS", None, 1, 105, 106, "Player9", "Player10", .92, .5, .95, .4],    # already inside: not an entry
        ["Home", "SHOT", "ON TARGET-GOAL", 1, 110, 111, "Player10", None, .95, .4, 1.0, .5],
        ["Away", "RECOVERY", "INTERCEPTION", 1, 200, 200, "Player5", None, .2, .5, .2, .5],   # Away attacks left: high
        ["Away", "RECOVERY", "INTERCEPTION", 1, 205, 205, "Player6", None, .2, .5, .2, .5],   # too soon after the last
        ["Home", "RECOVERY", "INTERCEPTION", 1, 300, 300, "Player4", None, .2, .5, .2, .5],   # deep in own half: ignored
    ])
    specs = bp.select_plays(ev, dirs)
    assert [(s["kind"], s["team"], s["player"]) for s in specs] == [
        ("box", "Home", "9"), ("goal", "Home", "10"), ("turnover", "Away", "5")]
    assert [s["t"] for s in specs] == sorted(s["t"] for s in specs)


def test_a_second_box_entry_within_the_gap_is_dropped():
    dirs = {("Home", 1): True}
    ev = events([
        ["Home", "PASS", None, 1, 100, 101, "Player8", "Player9", .6, .5, .92, .5],
        ["Home", "PASS", None, 1, 110, 111, "Player9", "Player7", .7, .3, .93, .6],
    ])
    assert len([s for s in bp.select_plays(ev, dirs) if s["kind"] == "box"]) == 1


def test_write_json_makes_an_index_and_one_file_per_play(tmp_path):
    plays = [{"id": "g01", "kind": "goal", "team": "Home", "period": 1, "clock": 488, "at": 16.0, "player": "10",
              "subtype": "x", "label": "GOAL", "n": 3, "feat": {"passes": 2}},
             {"id": "s01", "kind": "shot", "team": "Away", "period": 2, "clock": 3000, "at": 16.0, "player": "7",
              "subtype": "y", "label": "SHOT", "n": 4, "feat": {"passes": 0}}]
    out = tmp_path / "plays.json"
    bp.write_json(plays, out)
    index = json.loads(out.read_text())
    assert [i["id"] for i in index] == ["g01", "s01"]
    assert "n" not in index[0]                       # the index holds metadata only
    assert json.loads((tmp_path / "plays" / "s01.json").read_text())["n"] == 4


def test_features_count_passes_crosses_counters_and_set_pieces():
    play = {"kind": "shot", "team": "Home", "events": [
        [2.0, "Home", "SET PIECE", "THROW IN", "7", ""],
        [8.0, "Home", "RECOVERY", "", "4", ""],
        [10.0, "Home", "PASS", "", "4", "8"],
        [12.0, "Home", "PASS", "CROSS", "8", "9"],
        [13.0, "Away", "PASS", "", "20", "21"],         # the other team doesn't count
        [16.0, "Home", "SHOT", "ON TARGET", "9", ""],   # the anchor itself doesn't count
    ]}
    f = bp.features(play)
    assert f == {"passes": 2, "crosses": 1, "counter": True, "setpiece": True}
    play["kind"] = "turnover"
    assert bp.features(play)["counter"] is False


REL = np.arange(-16, 3.01, 0.08)   # sampled frame times relative to the event, as build_play sees them


def test_ball_start_cuts_after_the_last_long_gap_before_the_event():
    k = bp.ball_start(REL < -6, REL)   # 10 s without the ball, then continuous from -6 s
    assert k is not None and abs(REL[k] + 6) < 0.081


def test_ball_start_is_none_when_less_than_five_seconds_remain():
    assert bp.ball_start(REL < -4, REL) is None


def test_ball_start_is_none_when_the_ball_is_missing_at_the_event():
    assert bp.ball_start(REL < 0.5, REL) is None


def test_ball_start_ignores_gaps_after_the_event():
    assert bp.ball_start(REL > 0, REL) == 0


def test_ball_start_ignores_short_gaps():
    assert bp.ball_start((REL > -10) & (REL < -9.2), REL) == 0   # 0.8 s, under BALL_GAP_S


def _synthetic_play(ball_from: float, holes_until: float = 0):
    time_s = np.arange(1, 1001) / 25
    xy = np.column_stack([np.linspace(0.2, 0.8, 1000), np.full(1000, 0.5)])
    ball = xy.copy()
    ball[time_s < ball_from] = np.nan
    ball[((np.arange(1000) // 2) % 3 != 0) & (time_s < holes_until)] = np.nan   # 2 of every 3 sampled frames
    spec = dict(kind="goal", team="Home", period=1, t=30.0, player="1", subtype="")
    return bp.build_play(spec, time_s, {"Ball": ball, "Player1": xy}, {"Player12": xy},
                         events([]), {("Home", 1): True})


def test_build_play_trims_a_play_whose_ball_starts_late():
    play = _synthetic_play(ball_from=24)
    assert play is not None
    assert 5.9 <= play["at"] <= 6.05
    assert abs(play["dur"] - (play["at"] + 3)) <= 0.01
    assert play["ball"][0][0] is not None


def test_build_play_keeps_full_plays_unchanged():
    play = _synthetic_play(ball_from=0)
    assert play["at"] == 16.0 and play["dur"] == 19.0


def test_features_only_count_events_before_a_trimmed_anchor():
    play = {"kind": "shot", "team": "Home", "at": 6.0, "events": [
        [2.0, "Home", "PASS", "", "4", "8"],
        [6.0, "Home", "SHOT", "ON TARGET", "8", ""],
        [7.0, "Home", "PASS", "", "8", "9"],            # after the anchor
    ]}
    assert bp.features(play)["passes"] == 1


def test_index_keeps_the_anchor_time():
    assert "at" in bp.INDEX_KEYS


def test_build_play_still_skips_a_play_whose_ball_flickers_without_one_long_gap():
    assert _synthetic_play(ball_from=0, holes_until=29) is None   # ~125 frames missing, never more than 2 in a row
