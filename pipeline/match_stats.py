"""Physical stats per player for the whole match, from the Metrica tracking data.

Distance, top speed and time spent sprinting, per team and shirt number. Also metabolic power (di Prampero and
Osgnach: energy per kg and metre as a polynomial in the equivalent slope a/g, times speed) with the distance run above
20 W/kg, and an acceleration-speed profile (the 95th percentile of acceleration in each speed band, plus a straight
line fitted to the upper part). Speeds come from positions
measured over a 0.4 s window; values above 11 m/s are treated as tracking glitches and dropped. Time only counts
while the player has data. Writes web/match-stats.json, keyed by "Home"/"Away" and shirt number.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_plays import add_data_args, file_prefix, game_dir_from, load_tracking, shirt  # noqa: E402

PW, PH, HZ = 105.0, 68.0, 25
SMOOTH = 5            # frames either side: 0.4 s window in total for the speed estimate
V_GLITCH = 11.0       # m/s (39.6 km/h), faster than any player in a match
SPRINT = 7.0          # m/s, about 25 km/h


def speeds(xy: np.ndarray) -> np.ndarray:
    """Speed in m/s per frame from an (N, 2) array in 0..1 coordinates (NaN stays NaN)."""
    pos = xy * np.array([PW, PH])
    out = np.full(len(pos), np.nan)
    w = SMOOTH
    out[w:-w] = np.hypot(*(pos[2 * w:] - pos[: -2 * w]).T) / (2 * w / HZ)
    out[out > V_GLITCH] = np.nan
    return out


def steady(v: np.ndarray) -> np.ndarray:
    """Rolling median over 0.5 s. A one-frame tracking spike can't survive it, a real sprint does."""
    return pd.Series(v).rolling(HZ // 2, center=True, min_periods=HZ // 4).median().to_numpy()


G, A_MAX, HMLD_W = 9.81, 6.0, 20.0


def accel(v: np.ndarray) -> np.ndarray:
    """Acceleration in m/s2 from the 0.5 s median speed, differenced over 0.4 s and clipped to +-6."""
    a = np.full(len(v), np.nan)
    a[SMOOTH:-SMOOTH] = (v[2 * SMOOTH:] - v[: -2 * SMOOTH]) / (2 * SMOOTH / HZ)
    return np.clip(a, -A_MAX, A_MAX)


def metabolic_power(v: np.ndarray, a: np.ndarray) -> np.ndarray:
    """W/kg. Equivalent slope es = a/g, equivalent mass em = sqrt(es^2 + 1)."""
    es = a / G
    em = np.sqrt(es ** 2 + 1)
    ec = (155.4 * es ** 5 - 30.4 * es ** 4 - 43.3 * es ** 3 + 46.3 * es ** 2 + 19.5 * es + 3.6) * em
    return ec * v


def av_profile(v: np.ndarray, a: np.ndarray) -> dict | None:
    ok = ~np.isnan(v) & ~np.isnan(a) & (a > 0)
    v, a = v[ok], a[ok]
    pts = []
    for lo in np.arange(1.0, 10.0, 1.0):
        m = (v >= lo) & (v < lo + 1)
        if m.sum() >= 25:
            pts.append((lo + 0.5, float(np.percentile(a[m], 95))))
    if len(pts) < 4:
        return None
    x, y = np.array(pts).T
    k = x >= x[np.argmax(y)]                    # fit from the peak of the profile to higher speeds
    if k.sum() < 3:
        return None
    slope, a0 = np.polyfit(x[k], y[k], 1)
    if slope >= 0:
        return None
    return {"pts": [[round(float(p), 1), round(float(q), 2)] for p, q in pts],
            "a0": round(float(a0), 2), "v0": round(float(-a0 / slope), 1)}


def half_stats(xy: np.ndarray, period: np.ndarray) -> dict:
    """Distance, top speed, sprints and metabolic load per half, from the same signals as the whole-match numbers."""
    raw = speeds(xy)
    v = steady(raw)
    pw = metabolic_power(v, accel(v))
    out = {}
    for h in (1, 2):
        m = period == h
        r = np.where(m, raw, np.nan)
        vh = np.where(m, v, np.nan)
        if np.isnan(r).all():
            continue
        out[str(h)] = {"distance_km": round(float(np.nansum(r) / HZ) / 1000, 2),
                       "top_speed_kmh": round(float(np.nanmax(vh)) * 3.6, 1) if (~np.isnan(vh)).any() else 0.0,
                       "sprints": int(((vh[1:] >= SPRINT) & (vh[:-1] < SPRINT)).sum()),
                       "kj_per_kg": round(float(np.nansum(np.where(m, pw, np.nan)) / HZ) / 1000, 2),
                       "hmld_m": int(round(float(np.nansum(np.where(m & (pw > HMLD_W), v, np.nan)) / HZ), -1))}
    return out


def player_stats(xy: np.ndarray, period: np.ndarray | None = None) -> dict | None:
    raw = speeds(xy)
    ok = ~np.isnan(raw)
    v = steady(raw)
    if ok.sum() < HZ * 60:        # under a minute of data: not a real appearance
        return None
    acc = accel(v)
    pw = metabolic_power(v, acc)
    good = ~np.isnan(pw)
    hm = good & (pw > HMLD_W)
    extra = {
        "kj_per_kg": round(float(np.nansum(pw[good]) / HZ) / 1000, 2),
        "hmld_m": int(round(float(np.nansum(v[hm]) / HZ), -1)),
        "hmld_pct": round(100 * float(hm.sum()) / max(1, int(good.sum())), 1),
    }
    prof = av_profile(v, acc)
    if prof:
        extra["av"] = prof
    if period is not None:
        extra["half"] = half_stats(xy, period)
    return {
        **extra,
        "minutes": round(float(ok.sum()) / HZ / 60, 1),
        "distance_km": round(float(np.nansum(raw) / HZ) / 1000, 2),
        "top_speed_kmh": round(float(np.nanmax(v)) * 3.6, 1),
        "sprint_s": round(float((v >= SPRINT).sum()) / HZ, 0),
        "sprints": int(((v[1:] >= SPRINT) & (v[:-1] < SPRINT)).sum()),
    }


def match_stats(game_dir: Path) -> dict:
    prefix = file_prefix(game_dir)
    out: dict = {}
    for side in ("Home", "Away"):
        csv = Path(f"{prefix}RawTrackingData_{side}_Team.csv")
        _, tracks = load_tracking(csv)
        period = pd.read_csv(csv, header=None, skiprows=3, usecols=[0]).iloc[:, 0].to_numpy()
        out[side] = {}
        for name, xy in tracks.items():
            if name == "Ball":
                continue
            s = player_stats(xy, period)
            if s:
                out[side][shirt(name)] = s
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    add_data_args(ap)
    ap.add_argument("--out", type=Path, default=Path("web/match-stats.json"))
    a = ap.parse_args()
    stats = match_stats(game_dir_from(a))
    a.out.write_text(json.dumps(stats, separators=(",", ":")) + "\n")
    print({k: len(v) for k, v in stats.items()}, "players")


if __name__ == "__main__":
    main()
