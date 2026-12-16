"""Convert one DFL / Sportec open-data match (the IDSSE dataset) into the Metrica CSV layout the viewer reads.

The dataset is published by the Deutsche Fussball Liga under CC BY 4.0 (Bassek, Rein, Weber and Memmert, 2025,
Scientific Data 12, 195, https://doi.org/10.1038/s41597-025-04505-y). Parsing is done by kloppy.

    python pipeline/dfl_convert.py raw/ J03WPY --out .cache/dfl/Duesseldorf_Nuernberg

`raw/` holds the three XML files of the match (match information, raw events, raw positions). The output is three
CSV files named <folder>_RawTrackingData_Home_Team.csv, ..._Away_Team.csv and ..._RawEventsData.csv.

What changes on the way:
- Positions go to 0..1 across the pitch (kloppy's Metrica system). The viewer draws every pitch as 105 x 68 m, so a
  pitch of another size is stretched a little. The match's pitch size is printed.
- Tracking frames from both halves are put one after the other at 25 per second with no gap.
- Shirt numbers repeat between the teams, so the away side's columns are named Player<number> too. Home and away
  are always read from separate files, so this does not clash.
- A shot's end point is set to the goal line the team attacks (found from the goalkeeper's position), because the
  viewer reads attack direction from shot ends.
- Events are mapped to Metrica types: PASS (crosses are not marked, kloppy does not expose them), SHOT (goal marked), RECOVERY, BALL LOST
  for an incomplete pass, and SET PIECE for kick-offs, corners, free kicks, goal kicks and throw-ins.
"""
from __future__ import annotations

import argparse
import math
from pathlib import Path

import numpy as np
import pandas as pd

HZ = 25


def _find(raw: Path, kind: str, match: str) -> Path:
    hits = sorted(raw.glob(f"{kind}*{match}.xml"))
    if not hits:
        raise SystemExit(f"No {kind}*{match}.xml in {raw}")
    return hits[0]


def _num(player) -> str:
    return str(player.jersey_no)


def tracking_tables(raw: Path, match: str):
    from kloppy import sportec

    ds = sportec.load_tracking(
        raw_data=str(_find(raw, "DFL_04_03_positions_raw_observed", match)),
        meta_data=str(_find(raw, "DFL_02_01_matchinformation", match)),
        coordinates="metrica", only_alive=False)
    teams = {"Home": ds.metadata.teams[0], "Away": ds.metadata.teams[1]}
    periods = {p.id: p for p in ds.metadata.periods}
    # frames of period 1, then period 2, back to back
    offset, base = {}, 0
    for pid in sorted(periods):
        offset[pid] = base
        base += sum(1 for f in ds.frames if f.period.id == pid)
    n = base
    out = {}
    for side, team in teams.items():
        nums = sorted({_num(p) for p in team.players})
        col = {k: i for i, k in enumerate(nums)}
        arr = np.full((n, len(nums), 2), np.nan)
        out[side] = (nums, col, arr)
    ball = np.full((n, 2), np.nan)
    period = np.zeros(n, dtype=int)
    k = {pid: 0 for pid in periods}
    for f in ds.frames:
        i = offset[f.period.id] + k[f.period.id]
        k[f.period.id] += 1
        period[i] = f.period.id
        if f.ball_coordinates is not None:
            ball[i] = (f.ball_coordinates.x, f.ball_coordinates.y)
        for side, team in teams.items():
            nums, col, arr = out[side]
            for p, d in f.players_data.items():
                if p.team is team and d.coordinates is not None:
                    arr[i, col[_num(p)]] = (d.coordinates.x, d.coordinates.y)
    return ds, offset, period, ball, out


def write_tracking(path: Path, side: str, period, ball, tables) -> None:
    nums, _, arr = tables[side]
    n = len(period)
    r0 = ["", "", ""] + sum(([side, ""] for _ in nums), []) + ["", ""]
    r1 = ["", "", ""] + sum(([num, ""] for num in nums), []) + ["", ""]
    r2 = ["Period", "Frame", "Time [s]"] + sum(([f"Player{num}", ""] for num in nums), []) + ["Ball", ""]
    body = np.empty((n, 3 + 2 * len(nums) + 2), dtype=object)
    body[:, 0] = period
    body[:, 1] = np.arange(1, n + 1)
    body[:, 2] = np.round(np.arange(1, n + 1) / HZ, 2)
    body[:, 3:3 + 2 * len(nums)] = arr.reshape(n, -1)
    body[:, -2:] = ball
    df = pd.DataFrame(body)
    with open(path, "w", newline="") as fh:
        for row in (r0, r1, r2):
            fh.write(",".join(row) + "\n")
        df.to_csv(fh, header=False, index=False, float_format="%.5f", na_rep="NaN")


SET_PIECES = {"KICK_OFF": "KICK OFF", "CORNER_KICK": "CORNER KICK", "FREE_KICK": "FREE KICK",
              "GOAL_KICK": "GOAL KICK", "THROW_IN": "THROW IN", "PENALTY": "PENALTY"}


def event_rows(raw: Path, match: str, ds_meta_path: Path, offset: dict, total: int):
    from kloppy import sportec
    from kloppy.domain import EventType, SetPieceQualifier

    ev = sportec.load_event(
        event_data=str(_find(raw, "DFL_03_02_events_raw", match)), meta_data=str(ds_meta_path), coordinates="metrica")
    home = ev.metadata.teams[0]
    rows = []

    def frame(e):
        return offset[e.period.id] + int(round(e.timestamp.total_seconds() * HZ)) + 1

    def side(e):
        return "Home" if e.team is home else "Away"

    def xy(c):
        return (c.x, c.y) if c is not None else (math.nan, math.nan)

    def row(e, typ, sub, to=None, end=None):
        f = frame(e)
        sx, sy = xy(e.coordinates)
        ex, ey = xy(end) if end is not None else (math.nan, math.nan)
        rows.append([side(e), typ, sub, e.period.id, f, round(f / HZ, 2), f, round(f / HZ, 2),
                     f"Player{_num(e.player)}" if e.player else "", f"Player{_num(to)}" if to else "",
                     sx, sy, ex, ey])

    for e in ev.events:
        if e.player is None or e.period.id not in offset:
            continue
        t = e.event_type
        sp = [q.value for q in (e.qualifiers or []) if isinstance(q, SetPieceQualifier)]
        if sp:
            name = SET_PIECES.get(sp[0].name)
            if name:
                row(e, "SET PIECE", name)
        if t == EventType.PASS:
            row(e, "PASS", "", to=e.receiver_player, end=e.receiver_coordinates)
            if e.result is not None and e.result.name != "COMPLETE":
                row(e, "BALL LOST", "", end=getattr(e, "receiver_coordinates", None))
        elif t == EventType.SHOT:
            goal = e.result is not None and e.result.name == "GOAL"
            res = e.result.name if e.result is not None else ""
            row(e, "SHOT", "ON TARGET-GOAL" if goal else ("ON TARGET" if res == "SAVED" else "OFF TARGET"))
        elif t in (EventType.RECOVERY, EventType.INTERCEPTION):
            row(e, "RECOVERY", "INTERCEPTION" if t == EventType.INTERCEPTION else "")
    cols = ["Team", "Type", "Subtype", "Period", "Start Frame", "Start Time [s]", "End Frame", "End Time [s]",
            "From", "To", "Start X", "Start Y", "End X", "End Y"]
    df = pd.DataFrame(rows, columns=cols)
    ends = sorted(offset.values()) + [total]
    hi = {pid: ends[k + 1] for k, pid in enumerate(sorted(offset))}
    ok = np.array([offset[p] < f <= hi[p] for p, f in zip(df.Period, df["Start Frame"])], dtype=bool)
    if (~ok).any():
        print(f"dropped {int((~ok).sum())} events whose timestamp falls outside their period")
    return df[ok].sort_values(["Start Frame"], kind="stable")


def patch_shot_ends(folder: Path, name: str) -> dict:
    """Give every SHOT an end point on the goal line the shooting team attacks, found from the tracking.

    The viewer decides which way a team attacks from where its shots end, and kloppy gives no end point for shots.
    The goalkeeper is the player whose average x is furthest from the halfway line, so a team whose keeper stays on
    the left attacks right. The four side-and-half estimates are combined by a weighted vote. Returns {(side, period): attacks_right}.
    """
    votes: dict[tuple[str, int], float] = {}
    for side in ("Home", "Away"):
        path = folder / f"{name}_RawTrackingData_{side}_Team.csv"
        hdr = pd.read_csv(path, header=None, skiprows=2, nrows=1).iloc[0].tolist()
        cols = [i for i in range(3, len(hdr) - 2, 2)]
        df = pd.read_csv(path, header=None, skiprows=3, usecols=[0] + cols)
        for period, g in df.groupby(0):
            means = g.iloc[:, 1:].mean(skipna=True).to_numpy()
            keeper = means[np.nanargmax(np.abs(means - 0.5))]
            votes[(side, int(period))] = 0.5 - keeper      # > 0: this team attacks right in this half
    # The teams swap ends at half time, so all four estimates describe one fact: does Home attack right in half 1?
    # Let each vote, weighted by how far its goalkeeper was from the halfway line.
    flip = {("Home", 1): 1, ("Away", 1): -1, ("Home", 2): -1, ("Away", 2): 1}
    home_right_p1 = sum(flip[k] * v for k, v in votes.items() if k in flip) > 0
    right = {k: (home_right_p1 == (flip[k] > 0)) for k in flip}
    ev_path = folder / f"{name}_RawEventsData.csv"
    ev = pd.read_csv(ev_path)
    for i, r in ev[ev.Type == "SHOT"].iterrows():
        goal_x = 1.0 if right.get((r.Team, int(r.Period)), True) else 0.0
        ev.loc[i, ["End Frame", "End Time [s]", "End X", "End Y"]] = [r["Start Frame"], r["Start Time [s]"], goal_x, 0.5]
    ev.to_csv(ev_path, index=False, float_format="%.5f", na_rep="NaN")
    return right


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("raw", type=Path, help="folder with the three XML files")
    ap.add_argument("match", help="match id, e.g. J03WPY")
    ap.add_argument("--out", type=Path, required=True, help="output folder")
    ap.add_argument("--name", default=None, help="file prefix (default: the match id)")
    a = ap.parse_args()
    name = a.name or a.match
    a.out.mkdir(parents=True, exist_ok=True)
    ds, offset, period, ball, tables = tracking_tables(a.raw, a.match)
    print("pitch (m):", ds.metadata.pitch_dimensions.pitch_length, "x", ds.metadata.pitch_dimensions.pitch_width)
    for side in ("Home", "Away"):
        write_tracking(a.out / f"{name}_RawTrackingData_{side}_Team.csv", side, period, ball, tables)
    meta = _find(a.raw, "DFL_02_01_matchinformation", a.match)
    event_rows(a.raw, a.match, meta, offset, len(period)).to_csv(a.out / f"{name}_RawEventsData.csv", index=False,
                                                   float_format="%.5f", na_rep="NaN")
    print("attack directions:", patch_shot_ends(a.out, name))
    print("wrote", a.out)


if __name__ == "__main__":
    main()
