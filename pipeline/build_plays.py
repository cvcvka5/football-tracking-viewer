#!/usr/bin/env python3
"""Build the play files for the viewer from the Metrica Sports open sample data (Sample Game 2).

Writes web/plays.json (an index, one entry per play) and web/plays/<id>.json (the tracking for one
play, fetched by the page when you pick it). A play is the 16 s before an event and 3 s after it:

    goal / shot   every SHOT event
    box           the first pass into the opponent's penalty box in a spell of 20 s
    turnover      a ball won (RECOVERY) in the attacking 40% of the pitch, at most one per 15 s per team

Tracking is cut from 25 Hz to 12.5 Hz. Plays where the ball is missing for too long are skipped.

Usage:
    python pipeline/build_plays.py                      # clones the sample data into .cache/
    python pipeline/build_plays.py --data-dir path/to/sample-data --out web/plays.json
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd

REPO_URL = "https://github.com/metrica-sports/sample-data.git"
GAME = "Sample_Game_2"
PRE_S, POST_S = 16.0, 3.0   # seconds before / after the anchor event
STEP = 2                    # keep every 2nd frame: 25 Hz -> 12.5 Hz
MAX_BALL_GAPS = 100         # skip plays where the ball is missing for too long (e.g. free kicks)
MIN_PRE_S = 5.0             # ...unless cutting the start leaves at least this much before the event
BALL_GAP_S = 1.0            # a ball gap this long before the event is where such a play gets cut
BOX_X, BOX_HALF_Y = 16.5 / 105, 20.16 / 68   # penalty box in 0..1 pitch coordinates
ATTACK_THIRD = 0.4          # a turnover counts when won within this fraction of the pitch from the goal attacked
BOX_GAP_S, TURN_GAP_S = 20.0, 15.0
KINDS = {"goal": "g", "shot": "s", "box": "b", "turnover": "t"}
LABELS = {"goal": "GOAL", "shot": "SHOT", "box": "BOX ENTRY", "turnover": "BALL WON"}


def file_prefix(game_dir: Path) -> str:
    """Path prefix of the Metrica files in a game folder, e.g. '<dir>/Sample_Game_2_'. Found from the file names."""
    hits = sorted(Path(game_dir).glob("*RawTrackingData_Home_Team.csv"))
    if not hits:
        raise SystemExit(f"No *RawTrackingData_Home_Team.csv in {game_dir}. Expected Metrica's open-data CSV layout.")
    return str(hits[0])[: -len("RawTrackingData_Home_Team.csv")]


def game_dir_from(args) -> Path:
    """The folder holding one game's CSV files: --game-dir if given, else the cloned sample data."""
    if getattr(args, "game_dir", None):
        return args.game_dir
    return ensure_data(args.data_dir) / "data" / GAME


def add_data_args(ap) -> None:
    ap.add_argument("--data-dir", type=Path, default=Path(".cache/metrica-sample-data"),
                    help="where the Metrica sample data is (cloned if missing)")
    ap.add_argument("--game-dir", type=Path, default=None,
                    help="your own game: a folder with <name>_RawTrackingData_Home_Team.csv, ..._Away_Team.csv and "
                         "<name>_RawEventsData.csv (Metrica open-data layout). Overrides --data-dir.")


def ensure_data(data_dir: Path) -> Path:
    """Return the sample-data checkout, cloning it first if it isn't there."""
    if (data_dir / "data" / GAME).is_dir():
        return data_dir
    data_dir.parent.mkdir(parents=True, exist_ok=True)
    print(f"Cloning {REPO_URL} into {data_dir} ...", file=sys.stderr)
    subprocess.run(["git", "clone", "--depth", "1", REPO_URL, str(data_dir)], check=True)
    return data_dir


def load_tracking(path: Path) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    """Parse one Metrica tracking CSV into (time_s, {name: Nx2 array in 0..1 coordinates})."""
    names = pd.read_csv(path, header=None, skiprows=2, nrows=1).iloc[0].tolist()
    raw = pd.read_csv(path, header=None, skiprows=3)
    time_s = raw.iloc[:, 2].to_numpy(dtype=float)
    tracks: dict[str, np.ndarray] = {}
    for k, i in enumerate(range(3, len(names), 2)):
        tracks[str(names[i])] = raw.iloc[:, 3 + 2 * k : 5 + 2 * k].to_numpy(dtype=float)
    return time_s, tracks


def clean(values: np.ndarray) -> list[float | None]:
    """Round to 3 decimals, NaN -> None (valid JSON null)."""
    return [None if np.isnan(v) else round(float(v), 3) for v in values]


def pack_players(tracks: dict[str, np.ndarray], idx: np.ndarray) -> dict[str, list]:
    """Players only (no ball), keyed by shirt number. Players with no data in the window are dropped."""
    out: dict[str, list] = {}
    for name, xy in tracks.items():
        if name == "Ball":
            continue
        window = xy[idx]
        if np.isnan(window).all():
            continue
        out[name.replace("Player", "").strip()] = [clean(window[:, 0]), clean(window[:, 1])]
    return out


def shirt(value) -> str:
    return "" if pd.isna(value) else str(value).replace("Player", "").strip()


def attack_directions(events: pd.DataFrame) -> dict[tuple[str, int], bool]:
    """{(team, period): True if the team attacks towards x = 1}. Read from where each team's shots end up;
    a (team, period) with no shots takes the opposite of the other team, or the other period flipped."""
    shots = events[events.Type == "SHOT"]
    out: dict[tuple[str, int], bool] = {}
    for (team, period), g in shots.groupby(["Team", "Period"]):
        out[(team, int(period))] = bool((g["End X"] > 0.5).mean() > 0.5)
    other = {"Home": "Away", "Away": "Home"}
    for team in ("Home", "Away"):
        for period in (1, 2):
            if (team, period) in out:
                continue
            if (other[team], period) in out:
                out[(team, period)] = not out[(other[team], period)]
            elif (team, 3 - period) in out:
                out[(team, period)] = not out[(team, 3 - period)]
    return out


def in_box(x: float, y: float, right: bool) -> bool:
    """Is (x, y) inside the penalty box at the end the team attacks?"""
    if abs(y - 0.5) > BOX_HALF_Y:
        return False
    return x >= 1 - BOX_X if right else x <= BOX_X


def select_plays(events: pd.DataFrame, dirs: dict[tuple[str, int], bool]) -> list[dict]:
    """Choose the moments to cut: one dict per play with kind, team, period, anchor time, player, subtype."""
    specs: list[dict] = []
    ev = events.reset_index(drop=True)
    for _, r in ev[ev.Type == "SHOT"].iterrows():
        goal = "GOAL" in str(r.Subtype)
        specs.append(dict(kind="goal" if goal else "shot", team=r.Team, period=int(r.Period),
                          t=float(r["Start Time [s]"]), player=shirt(r["From"]),
                          subtype="" if pd.isna(r.Subtype) else str(r.Subtype)))
    last_box: dict[str, float] = {}
    for _, r in ev[ev.Type == "PASS"].iterrows():
        d = dirs.get((r.Team, int(r.Period)))
        if d is None or pd.isna(r["End X"]):
            continue
        t_end = float(r["End Time [s]"])
        if in_box(r["End X"], r["End Y"], d) and not in_box(r["Start X"], r["Start Y"], d):
            if t_end - last_box.get(r.Team, -1e9) >= BOX_GAP_S:
                specs.append(dict(kind="box", team=r.Team, period=int(r.Period), t=t_end,
                                  player=shirt(r.To) or shirt(r["From"]), subtype=""))
            last_box[r.Team] = t_end
    last_turn: dict[str, float] = {}
    for _, r in ev[ev.Type == "RECOVERY"].iterrows():
        d = dirs.get((r.Team, int(r.Period)))
        if d is None or pd.isna(r["Start X"]):
            continue
        near = (1 - r["Start X"]) if d else r["Start X"]
        t0 = float(r["Start Time [s]"])
        if near <= ATTACK_THIRD and t0 - last_turn.get(r.Team, -1e9) >= TURN_GAP_S:
            specs.append(dict(kind="turnover", team=r.Team, period=int(r.Period), t=t0,
                              player=shirt(r["From"]), subtype="" if pd.isna(r.Subtype) else str(r.Subtype)))
            last_turn[r.Team] = t0
    specs.sort(key=lambda s: s["t"])
    return specs


def ball_start(missing: np.ndarray, rel_t: np.ndarray) -> int | None:
    """First sampled frame to keep: the one after the last long ball gap before the event (0 if none).
    None if the ball is missing at the event or fewer than MIN_PRE_S seconds would remain."""
    long_run = int(np.ceil(BALL_GAP_S * 25 / STEP))
    start, run, last = 0, 0, None
    for k in range(len(rel_t)):
        if rel_t[k] > 0:
            break
        run = run + 1 if missing[k] else 0
        if run >= long_run:
            start = k + 1
        last = k
    if last is None or missing[last] or start > last or -rel_t[start] < MIN_PRE_S:
        return None
    return start


def build_play(spec: dict, time_s, home, away, events: pd.DataFrame, dirs) -> dict | None:
    t0, t1 = spec["t"] - PRE_S, spec["t"] + POST_S
    idx = np.where((time_s >= t0) & (time_s <= t1))[0][::STEP]
    if len(idx) < 10:
        return None
    ball = home["Ball"][idx]
    if np.isnan(ball[:, 0]).sum() > MAX_BALL_GAPS:
        k = ball_start(np.isnan(ball[:, 0]), time_s[idx] - spec["t"])
        if k is None or np.isnan(ball[k:, 0]).sum() > MAX_BALL_GAPS:
            return None
        idx, ball = idx[k:], ball[k:]
        t0 = float(time_s[idx[0]])
    window = events[
        (events["Start Time [s]"] >= t0) & (events["Start Time [s]"] <= t1)
        & events.Type.isin(["PASS", "SHOT", "RECOVERY", "BALL LOST", "CHALLENGE", "SET PIECE"])
    ]
    return {
        **spec,
        "flip": not dirs[(spec["team"], spec["period"])],   # the page wants the focus team to attack towards +x
        "label": LABELS[spec["kind"]],
        "clock": round(spec["t"]),
        "at": round(spec["t"] - t0, 2),
        "dur": round(t1 - t0, 2),
        "n": len(idx),
        "home": pack_players(home, idx),
        "away": pack_players(away, idx),
        "ball": [clean(ball[:, 0]), clean(ball[:, 1])],
        "events": [
            [round(float(r["Start Time [s]"] - t0), 2), r.Team, r.Type,
             "" if pd.isna(r.Subtype) else str(r.Subtype), shirt(r["From"]), shirt(r.To)]
            for _, r in window.iterrows()
        ],
    }


def features(play: dict) -> dict:
    """Facts about the seconds before the anchor, for the search box. Event times are relative to the window start."""
    team, anchor = play["team"], play.get("at", PRE_S)
    before = [e for e in play["events"] if e[0] < anchor - 0.05]
    mine = [e for e in before if e[1] == team]
    recovery = [e[0] for e in mine if e[2] == "RECOVERY"]
    return {
        "passes": sum(e[2] == "PASS" for e in mine),
        "crosses": sum(e[2] == "PASS" and "CROSS" in str(e[3]) for e in mine),
        "counter": play["kind"] != "turnover" and any(anchor - 10 <= t < anchor for t in recovery),
        "setpiece": any(e[2] == "SET PIECE" for e in mine),
    }


def build_plays(game_dir: Path) -> list[dict]:
    prefix = file_prefix(game_dir)
    time_s, home = load_tracking(Path(f"{prefix}RawTrackingData_Home_Team.csv"))
    _, away = load_tracking(Path(f"{prefix}RawTrackingData_Away_Team.csv"))
    events = pd.read_csv(f"{prefix}RawEventsData.csv")
    dirs = attack_directions(events)
    plays, counts = [], {k: 0 for k in KINDS}
    for spec in select_plays(events, dirs):
        play = build_play(spec, time_s, home, away, events, dirs)
        if play is None:
            print(f"skip {spec['kind']} by {spec['team']} at {spec['t']:.0f}s: not enough ball data", file=sys.stderr)
            continue
        counts[spec["kind"]] += 1
        play["id"] = f"{KINDS[spec['kind']]}{counts[spec['kind']]:02d}"
        play["feat"] = features(play)
        plays.append(play)
    return plays


INDEX_KEYS = ("id", "kind", "team", "period", "clock", "at", "player", "subtype", "label", "feat")


def write_json(plays: list[dict], out: Path) -> None:
    """Write the index to `out` and each play to <out dir>/plays/<id>.json."""
    out.parent.mkdir(parents=True, exist_ok=True)
    folder = out.parent / "plays"
    folder.mkdir(exist_ok=True)
    for old in folder.glob("*.json"):
        old.unlink()
    for p in plays:
        (folder / f"{p['id']}.json").write_text(json.dumps(p, separators=(",", ":")), encoding="utf-8")
    index = [{k: p[k] for k in INDEX_KEYS} for p in plays]
    body = ",\n".join(json.dumps(i, separators=(",", ":")) for i in index)
    out.write_text("[\n" + body + "\n]\n", encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    add_data_args(ap)
    ap.add_argument("--out", type=Path, default=Path("web/plays.json"))
    args = ap.parse_args()

    plays = build_plays(game_dir_from(args))
    if not plays:
        sys.exit("No plays produced.")
    write_json(plays, args.out)
    size = sum(f.stat().st_size for f in (args.out.parent / "plays").glob("*.json"))
    by = {k: sum(p["kind"] == k for p in plays) for k in KINDS}
    print(f"Wrote {len(plays)} plays {by} to {args.out.parent} ({size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
