"""football-tracking: one command for the data pipeline.

  football-tracking build   [--game-dir DIR]   plays.json and one file per play, for the viewer
  football-tracking stats   [--game-dir DIR]   whole-match distance, top speed and sprints
  football-tracking fit     [--game-dir DIR]   check how well pitch control predicts passes in that match
  football-tracking all                        every match: plays, stats, overview, xT, missed passes, model lab data
  football-tracking dfl                        download the DFL open matches and convert them (needs kloppy)
  football-tracking xt                         refit the expected-threat grid
  football-tracking render  [--kinds goal]     share pages, social images and (with --clips) MP4s
  football-tracking serve                      open the viewer on http://localhost:8000

Run it from a checkout of the repository (the viewer is in web/). Your own game must be in Metrica's
open-data CSV layout. Each subcommand takes the options of the script behind it, see `--help`.
"""
from __future__ import annotations

import http.server
import functools
import sys
from pathlib import Path


def serve(argv: list[str]) -> None:
    import argparse

    ap = argparse.ArgumentParser(prog="football-tracking serve")
    ap.add_argument("--web", type=Path, default=Path("web"))
    ap.add_argument("--port", type=int, default=8000)
    a = ap.parse_args(argv)
    if not (a.web / "index.html").exists():
        raise SystemExit(f"No index.html in {a.web}. Run this from a checkout of the repository.")
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(a.web))
    print(f"Viewer on http://localhost:{a.port} (Ctrl+C to stop)")
    http.server.ThreadingHTTPServer(("127.0.0.1", a.port), handler).serve_forever()


def main(argv: list[str] | None = None) -> None:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return
    cmd, rest = argv[0], argv[1:]
    if cmd == "serve":
        return serve(rest)
    names = {"build": "build_plays", "stats": "match_stats", "fit": "fit_model", "render": "render_assets", "all": "build_all", "dfl": "fetch_dfl", "xt": "xt"}
    if cmd not in names:
        raise SystemExit(f"Unknown command '{cmd}'. Try: build, stats, fit, all, dfl, xt, render, serve.")
    import importlib

    sys.argv = [f"football-tracking {cmd}"] + rest
    importlib.import_module(names[cmd]).main()


if __name__ == "__main__":
    main()
