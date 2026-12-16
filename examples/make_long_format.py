"""Write the synthetic example game as one long-format tracking CSV: examples/long-format/synthetic_long_tracking.csv.

One row per player per frame: frame, time_s, team (home, away or ball), player_id, x, y. Coordinates are metres from a
corner of a 105 x 68 pitch, and only every second frame is kept (12.5 Hz), so loading it also shows the unit
detection and the resampling. Load it together with examples/synthetic-game/Synthetic_Game_RawEventsData.csv.
"""
import csv
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE / "synthetic-game"
OUT = HERE / "long-format" / "synthetic_long_tracking.csv"


def rows(path, team):
    with open(path, newline="") as f:
        r = list(csv.reader(f))
    names = r[2]
    cols = [(names[i].replace("Player", ""), i) for i in range(3, len(names), 2) if names[i].strip()]
    for k, line in enumerate(r[3:]):
        if k % 2:
            continue
        for n, c in cols:
            if line[c] == "" or line[c + 1] == "":
                continue
            who, t = ("ball", "ball") if n == "Ball" else (team, n)
            yield k, float(line[2]), who, t, float(line[c]) * 105, float(line[c + 1]) * 68


def main() -> None:
    OUT.parent.mkdir(exist_ok=True)
    seen_ball = set()
    with open(OUT, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["frame", "time_s", "team", "player_id", "x", "y"])
        for team in ("home", "away"):
            for k, t, who, pid, x, y in rows(SRC / f"Synthetic_Game_RawTrackingData_{team.capitalize()}_Team.csv", team):
                if who == "ball":
                    if k in seen_ball:
                        continue
                    seen_ball.add(k)
                w.writerow([k, f"{t:.2f}", who, pid, f"{x:.2f}", f"{y:.2f}"])


if __name__ == "__main__":
    main()
