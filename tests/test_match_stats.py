import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import match_stats as ms  # noqa: E402


def run(speed_ms, seconds=120):
    """A player jogging along x at a fixed speed, in 0..1 pitch coordinates."""
    n = seconds * ms.HZ
    x = 0.1 + np.arange(n) * speed_ms / ms.HZ / ms.PW
    return np.stack([x, np.full(n, 0.5)], axis=1)


def test_distance_and_speed_of_a_steady_run():
    s = ms.player_stats(run(5.0))
    assert abs(s["distance_km"] - 0.6) < 0.01          # 5 m/s * 120 s
    assert abs(s["top_speed_kmh"] - 18.0) < 0.5
    assert s["sprints"] == 0


def test_a_sprint_is_counted_once():
    xy = run(3.0, 200)
    n = len(xy)
    # speed up to 8 m/s for the middle 10 s
    v = np.full(n, 3.0)
    v[1000:1250] = 8.0
    x = 0.1 + np.cumsum(v) / ms.HZ / ms.PW
    s = ms.player_stats(np.stack([x, np.full(n, 0.5)], axis=1))
    assert s["sprints"] == 1
    assert 9 <= s["sprint_s"] <= 11


def test_one_frame_spike_is_not_a_top_speed():
    xy = run(4.0)
    xy[1500, 0] += 0.02                                  # a 2 m jump for a single frame
    s = ms.player_stats(xy)
    assert s["top_speed_kmh"] < 20


def test_too_little_data_gives_nothing():
    assert ms.player_stats(run(4.0, 30)) is None
