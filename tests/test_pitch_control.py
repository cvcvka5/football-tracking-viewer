import json
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
import pitch_control as pc  # noqa: E402


def squad(rng, n=11):
    """Two loose 11-man blocks, team 0 on the left half and team 1 on the right half."""
    x = np.concatenate([rng.uniform(5, 60, n), rng.uniform(45, 100, n)])
    y = rng.uniform(4, 64, 2 * n)
    vx, vy = rng.uniform(-4, 4, 2 * n), rng.uniform(-4, 4, 2 * n)
    team = np.array([0] * n + [1] * n)
    return x, y, vx, vy, team


def test_probabilities_are_between_zero_and_one():
    g = pc.control_grid(*squad(np.random.default_rng(1)))
    assert g.shape == (45, 70)
    assert g.min() >= 0.0 and g.max() <= 1.0


def test_a_lone_player_owns_the_ground_next_to_him():
    # one player per team, facing each other, standing still
    g = pc.control_grid([20, 80], [34, 34], [0, 0], [0, 0], [0, 1])
    left, right, middle = g[22, 5], g[22, 64], g[22, 33]
    assert left > 0.95 and right < 0.05
    assert abs(middle - 0.5) < 0.1


def test_moving_toward_a_point_helps_you_get_there():
    still = pc.control_grid([30, 75], [34, 34], [0, 0], [0, 0], [0, 1])
    running = pc.control_grid([30, 75], [34, 34], [6, 0], [0, 0], [0, 1])
    assert running[22, 40] > still[22, 40]


def test_swapping_teams_mirrors_the_result():
    x, y, vx, vy, team = squad(np.random.default_rng(2))
    a = pc.control_grid(x, y, vx, vy, team)
    b = pc.control_grid(x, y, vx, vy, 1 - team)
    assert np.allclose(a, 1.0 - b)


def test_box_control_sides_add_to_one():
    g = pc.control_grid(*squad(np.random.default_rng(3)))
    assert pc.box_control(g, 0) + pc.box_control(g, 1) == pytest.approx(1.0)


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_browser_model_matches_numpy_twin(tmp_path):
    x, y, vx, vy, team = squad(np.random.default_rng(4))
    grid = pc.control_grid(x, y, vx, vy, team, 70, 45)
    ball = (52.0, 30.0)
    bgrid = pc.control_grid(x, y, vx, vy, team, 70, 45, ball=ball, mode="ball")
    fixture = tmp_path / "fixture.json"
    fixture.write_text(json.dumps({
        "ball": list(ball), "ballGrid": bgrid.ravel().tolist(),
        "x": x.tolist(), "y": y.tolist(), "vx": vx.tolist(), "vy": vy.tolist(), "team": team.tolist(),
        "gx": 70, "gy": 45, "grid": grid.ravel().tolist(), "box0": pc.box_control(grid, 0),
    }))
    res = subprocess.run(["node", str(ROOT / "tests" / "js" / "check_model.js"), str(fixture)],
                         capture_output=True, text=True)
    assert res.returncode == 0, res.stderr
    assert res.stdout.startswith("ok")


def test_ball_model_stays_in_range_and_favours_the_team_near_the_ball():
    x, y, vx, vy, team = squad(np.random.default_rng(5))
    g = pc.control_grid(x, y, vx, vy, team, ball=(30.0, 34.0), mode="ball")
    assert 0.0 <= g.min() and g.max() <= 1.0
    # the team that gets to a point first wins it, whether or not the ball is close
    first = pc.control_grid([30, 50], [34, 34], [0, 0], [0, 0], [0, 1], ball=(31, 34), mode="ball")
    assert first[22, 20] > 0.9 and first[22, 50] < 0.1


def test_ball_model_swaps_teams_symmetrically():
    x, y, vx, vy, team = squad(np.random.default_rng(6))
    a = pc.control_grid(x, y, vx, vy, team, ball=(40, 30), mode="ball")
    b = pc.control_grid(x, y, vx, vy, 1 - team, ball=(40, 30), mode="ball")
    assert np.allclose(a, 1.0 - b)
