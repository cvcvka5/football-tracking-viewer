"""Render share pages, social images and MP4 clips from the built site, using a headless browser.

For every selected play this writes, under the web folder:
  share/<match>/<id>/index.html   a tiny page with Open Graph tags for that play that forwards to the viewer
  og/<match>/<id>.png             1200x630 social image from the viewer's own canvas
  clips/<match>/<id>.mp4          the play as an H.264 video, 25 fps, with the caption bar (only with --clips)

The viewer draws every frame from its clock, so the script steps the clock instead of recording in real time.
Needs: playwright (and a Chromium it can launch), ffmpeg, Pillow. Run after build_plays.py.

Usage: python pipeline/render_assets.py [--kinds goal,shot] [--clips] [--base-url https://...]
"""
from __future__ import annotations

import argparse
import base64
import functools
import html
import http.server
import json
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path

OG_W, OG_H, BG = 1200, 630, (11, 16, 32)
FPS = 25


def serve(root: Path) -> tuple[http.server.ThreadingHTTPServer, int]:
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root))
    handler.log_message = lambda *a, **k: None          # type: ignore[attr-defined]
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


def og_image(png: bytes, out: Path) -> None:
    """Fit the pitch screenshot into 1200x630 on the page background."""
    from PIL import Image

    src = Image.open(__import__("io").BytesIO(png)).convert("RGB")
    scale = min(OG_W / src.width, OG_H / src.height)
    src = src.resize((round(src.width * scale), round(src.height * scale)), Image.LANCZOS)
    canvas = Image.new("RGB", (OG_W, OG_H), BG)
    canvas.paste(src, ((OG_W - src.width) // 2, (OG_H - src.height) // 2))
    out.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out)


def share_page(meta: dict, base: str, out: Path) -> None:
    side = "A" if meta["team"] == "Home" else "B"
    title = f"{meta['label'].title()} · Team {side} #{meta['player']} · {meta['clock_text']} · {meta['match_name']}"
    desc = f"Watch the {round(meta.get('at', 16))} seconds before it with all 22 players, pitch control and free-player markers."
    url = f"{base}/#m={meta['match']}&p={meta['id']}"
    page = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}">
<meta property="og:type" content="website">
<meta property="og:title" content="{html.escape(title)}">
<meta property="og:description" content="{html.escape(desc)}">
<meta property="og:image" content="{base}/og/{meta['match']}/{meta['id']}.png">
<meta property="og:url" content="{base}/share/{meta['match']}/{meta['id']}/">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="{url}">
<meta http-equiv="refresh" content="0; url={url}">
</head><body><p><a href="{url}">Open this play in the viewer</a></p></body></html>
"""
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(page, encoding="utf-8")


def render(web: Path, kinds: set[str], clips: bool, base: str, chrome: str | None = None) -> int:
    from playwright.sync_api import sync_playwright

    plays = []
    for m in json.loads((web / "data" / "matches.json").read_text()):
        for p in json.loads((web / "data" / m["id"] / "plays.json").read_text()):
            if p["kind"] in kinds:
                plays.append({**p, "match": m["id"], "match_name": m["name"]})
    srv, port = serve(web)
    done = 0
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=["--no-sandbox"], executable_path=chrome)
            errors: list[str] = []
            for meta in plays:
                page = browser.new_page(viewport={"width": 1000, "height": 900})   # fresh page: hash changes don't reload
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(f"http://127.0.0.1:{port}/index.html?embed=1#m={meta['match']}&p={meta['id']}")
                page.wait_for_function("typeof P !== 'undefined' && P && P.raw && MATCH === %s && P.raw.id === %s" % (json.dumps(meta["match"]), json.dumps(meta["id"])), timeout=30000)
                page.evaluate("setPlaying(false)")
                dur = page.evaluate("P.raw.dur")
                goal_at = page.evaluate("GOAL_AT")
                page.evaluate(f"t={goal_at - 0.5}; draw(true)")
                meta["clock_text"] = f"{int(meta['clock'] // 60)}'"
                og_image(page.locator("#pitch").screenshot(), web / "og" / meta["match"] / f"{meta['id']}.png")
                share_page(meta, base, web / "share" / meta["match"] / meta["id"] / "index.html")
                if clips:
                    page.evaluate("rec={mr:{stop(){}},hold:1e15}")   # makes the viewer draw its caption bar
                    with tempfile.TemporaryDirectory() as tmp:
                        n = int(dur * FPS)
                        for i in range(n + 1):
                            page.evaluate(f"t={i / FPS}; draw(true)")
                            data = page.evaluate("$('pitch').toDataURL('image/jpeg', 0.92)").split(",", 1)[1]
                            (Path(tmp) / f"f{i:05d}.jpg").write_bytes(base64.b64decode(data))
                        out = web / "clips" / meta["match"] / f"{meta['id']}.mp4"
                        out.parent.mkdir(parents=True, exist_ok=True)
                        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i",
                                        str(Path(tmp) / "f%05d.jpg"), "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
                                        "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out)], check=True)
                    page.evaluate("rec=null")
                page.close()
                done += 1
            browser.close()
            if errors:
                raise SystemExit("page errors: " + "; ".join(errors[:3]))
    finally:
        srv.shutdown()
    return done


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--web", type=Path, default=Path("web"))
    ap.add_argument("--kinds", default="goal", help="comma separated: goal,shot,box,turnover")
    ap.add_argument("--clips", action="store_true", help="also render an MP4 per play")
    ap.add_argument("--chrome", default=None, help="path to a Chrome/Chromium binary (default: Playwright's own)")
    ap.add_argument("--base-url", default="https://cvcvka5.github.io/football-tracking-viewer")
    a = ap.parse_args()
    if a.clips and shutil.which("ffmpeg") is None:
        raise SystemExit("ffmpeg is needed for --clips")
    n = render(a.web, set(a.kinds.split(",")), a.clips, a.base_url.rstrip("/"), a.chrome)
    print(f"rendered {n} plays")


if __name__ == "__main__":
    main()
