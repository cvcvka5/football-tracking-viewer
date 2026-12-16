"""Download the seven DFL open matches (IDSSE dataset, CC BY 4.0) and convert each to the Metrica CSV layout.

    python pipeline/fetch_dfl.py                 # all seven, into .cache/dfl/<match id>/
    python pipeline/fetch_dfl.py J03WPY          # one

The raw position files are about 370 MB each, so each match is downloaded, converted and the XML removed before the
next one starts. Source: https://huggingface.co/datasets/pysport/idsse-data (a mirror of the figshare record).
Credit the Deutsche Fussball Liga and cite Bassek, Rein, Weber and Memmert (2025), Scientific Data 12, 195.
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import dfl_convert  # noqa: E402

BASE = "https://huggingface.co/datasets/pysport/idsse-data/resolve/main"
MATCHES = ["J03WMX", "J03WN1", "J03WPY", "J03WOH", "J03WOY", "J03WQQ", "J03WR9"]
COM = {"J03WMX": 1, "J03WN1": 1}   # the first two matches carry DFL-COM-000001, the rest 000002
KINDS = [("DFL_02_01_matchinformation", False), ("DFL_03_02_events_raw", False), ("DFL_04_03_positions_raw_observed", True)]


def names(xml: Path) -> tuple[str, str]:
    """Home and away club names from the match information file."""
    t = xml.read_text(encoding="utf-8")
    teams = re.findall(r'<Team [^>]*?Role="(home|guest)"[^>]*?TeamName="([^"]+)"', t) or \
        [(r, n) for n, r in re.findall(r'TeamName="([^"]+)"[^>]*?Role="(home|guest)"', t)]
    d = {role: name for role, name in teams}
    return d.get("home", "Home"), d.get("guest", "Away")


def fetch(match: str, cache: Path) -> tuple[str, str]:
    raw, out = cache / "raw", cache / match
    raw.mkdir(parents=True, exist_ok=True)
    com = f"DFL-COM-00000{COM.get(match, 2)}"
    for kind, big in KINDS:
        f = f"{kind}_{com}_DFL-MAT-{match}.xml"
        if not (raw / f).exists():
            subprocess.run(["curl", "-sS", "-L", "--fail", "-o", str(raw / f), f"{BASE}/{f}"], check=True)
    home, away = names(raw / f"DFL_02_01_matchinformation_{com}_DFL-MAT-{match}.xml")
    if not list(out.glob("*RawEventsData.csv")):
        sys.argv = ["dfl_convert", str(raw), match, "--out", str(out), "--name", match]
        dfl_convert.main()
    for p in raw.glob(f"DFL_04_03*{match}.xml"):
        p.unlink()
    return home, away


def main() -> None:
    cache = Path(".cache/dfl")
    for m in (sys.argv[1:] or MATCHES):
        print(m, *fetch(m, cache), flush=True)


if __name__ == "__main__":
    main()
