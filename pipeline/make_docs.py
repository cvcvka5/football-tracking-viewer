"""Make the screenshots and GIFs used in the README, from the running viewer.

Needs playwright with a Chromium, ffmpeg. Run after build_all.py:  python pipeline/make_docs.py
The viewer draws every frame from its clock, so the script steps the clock and takes a screenshot per frame.
"""
from __future__ import annotations

import argparse
import functools
import http.server
import subprocess
import tempfile
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VIEW = {"width": 1000, "height": 1100}


def serve() -> tuple[http.server.ThreadingHTTPServer, str]:
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a, **k):
            pass

    h = functools.partial(Quiet, directory=str(ROOT / "web"))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}"


def gif(frames: list[bytes], out: Path, width=480, fps=6, colours=40) -> None:
    with tempfile.TemporaryDirectory() as d:
        for i, f in enumerate(frames):
            Path(d, f"f{i:04d}.png").write_bytes(f)
        vf = f"scale={width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors={colours}[p];[b][p]paletteuse=dither=none"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(fps), "-i", f"{d}/f%04d.png", "-vf", vf, "-loop", "0", str(out)], check=True)
    print(f"{out.relative_to(ROOT)}  {out.stat().st_size / 1e6:.1f} MB, {len(frames)} frames")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--chrome", default=None, help="path to a Chrome/Chromium executable")
    ap.add_argument("--only", default="", help="comma list of asset names")
    a = ap.parse_args()
    only = set(filter(None, a.only.split(",")))
    want = lambda n: not only or n in only
    from playwright.sync_api import sync_playwright
    srv, base = serve()
    img = ROOT / "docs" / "img"
    img.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=a.chrome, args=["--no-sandbox"]) if a.chrome else p.chromium.launch(args=["--no-sandbox"])

        def page(hash_="", **kw):
            pg = b.new_page(viewport=VIEW, device_scale_factor=kw.get("dsf", 1))
            pg.goto(f"{base}/index.html{hash_}")
            pg.wait_for_function("typeof P!=='undefined'&&P&&P.raw")
            pg.evaluate("setPlaying(false)")
            return pg

        def toggles(pg, **on):
            for id_, want_on in on.items():
                if (pg.get_attribute("#" + id_, "aria-pressed") == "true") != want_on:
                    pg.click("#" + id_)

        def at(pg, t):
            pg.evaluate(f"t={t};draw(true)")

        def pitch_shot(pg):
            return pg.locator("#pitch").screenshot()

        def clip_frames(pg, t0, t1, fps=6):
            n = int((t1 - t0) * fps)
            out = []
            for i in range(n):
                at(pg, t0 + i / fps)
                out.append(pitch_shot(pg))
            return out

        # 1. pitch control only, then pass options + runs, then shape + offside line, all on the same goal
        if want("control") or want("options") or want("shape"):
            pg = page("#m=m2&p=g03")
            toggles(pg, tCtrl=True, tOpt=False, tRuns=False, tShape=False, tOff=False, tBall=False)
            if want("control"):
                gif(clip_frames(pg, 5, 14), img / "control.gif")
            toggles(pg, tOpt=True, tRuns=True)
            if want("options"):
                gif(clip_frames(pg, 5, 14), img / "options.gif")
            toggles(pg, tCtrl=False, tOpt=False, tRuns=False, tShape=True, tOff=True)
            if want("shape"):
                gif(clip_frames(pg, 5, 14), img / "shape.gif")
            pg.close()

        # 2. the other match and the ball-aware variant, still images
        if want("stills"):
            pg = page("#m=m1&p=g02")   # the 60:00 goal (g01 is now the 1:32 goal, which starts late)
            at(pg, 13)
            (img / "match1.png").write_bytes(pitch_shot(pg))
            toggles(pg, tBall=True)
            at(pg, 13)
            (img / "ball-aware.png").write_bytes(pitch_shot(pg))
            pg.close()

        # 3. the whole page with the controls, a player picked
        if want("page"):
            pg = page("#m=m2&p=g03", dsf=1)
            at(pg, 13.2)
            bb = pg.locator("#pitch").bounding_box()
            pg.mouse.click(bb["x"] + bb["width"] * 0.62, bb["y"] + bb["height"] * 0.5)
            pg.screenshot(path=str(img / "page.png"), full_page=False)
            pg.close()

        # 4. match overview: timeline, passing network, pressing
        if want("overview"):
            pg = page("#m=m2&p=g03", dsf=2)
            pg.click("#matchview summary")
            pg.wait_for_function("document.getElementById('tlText').textContent.length>20")
            pg.wait_for_function("document.getElementById('netText').textContent.length>20")
            pg.locator("#tl").screenshot(path=str(img / "timeline.png"))
            pg.locator("#net").screenshot(path=str(img / "network-a.png"))
            pg.click("[data-net=Away]")
            pg.wait_for_timeout(300)
            pg.locator("#net").screenshot(path=str(img / "network-b.png"))
            pg.close()

        # 5. search and jump, as one GIF of the real page
        if want("search"):
            pg = page("#m=m2&p=g01")
            frames = []
            shot = lambda n=1: frames.extend([pg.screenshot(clip={"x": 0, "y": 0, "width": 1000, "height": 700})] * n)
            shot(6)
            for q in ["counter attack shots", "team b goals second half", "passes <= 3 goals"]:
                pg.fill("#qs", "")
                for ch in range(2, len(q) + 1, 3):
                    pg.fill("#qs", q[:ch]); shot()
                pg.fill("#qs", q); pg.press("#qs", "Enter"); pg.wait_for_timeout(400); shot(10)
            pg.close()
            gif(frames, img / "search.gif", width=640, fps=6, colours=96)

        # 6. timeline click, as one GIF
        if want("timeline-jump"):
            pg = page("#m=m2&p=g01")
            pg.click("#matchview summary")
            pg.wait_for_function("document.getElementById('tlText').textContent.length>20")
            tl = pg.locator("#tl")
            tl.scroll_into_view_if_needed()
            frames = []
            clip = lambda: pg.screenshot()
            frames += [clip()] * 5
            bb = tl.bounding_box()
            for f in (0.2, 0.55, 0.9):
                pg.mouse.click(bb["x"] + bb["width"] * f, bb["y"] + 60)
                pg.wait_for_function("typeof P!=='undefined'&&P&&P===cache[PLAYS[cur].id]")
                pg.evaluate("setPlaying(false);t=8;draw(true)")
                pg.wait_for_timeout(200)
                tl.scroll_into_view_if_needed()
                frames += [clip()] * 8
            pg.close()
            gif(frames, img / "timeline-jump.gif", width=640, fps=4, colours=96)
        # 7. loading the example game through the file picker
        if want("loader"):
            pg = page("#m=m2&p=g01")
            pg.evaluate("setPlaying(false)")
            frames = []
            shot = lambda n=1: frames.extend([pg.screenshot(clip={"x": 0, "y": 0, "width": 1000, "height": 1010})] * n)
            shot(4)
            pg.click("#own summary")
            shot(6)
            pg.set_input_files("#ownfiles", sorted(str(f) for f in (ROOT / "examples" / "synthetic-game").glob("*.csv")))
            pg.wait_for_function("document.getElementById('ownmsg').textContent.startsWith('Loaded')", timeout=60000)
            pg.wait_for_function("MATCH==='user'&&typeof P!=='undefined'&&P&&P===cache[PLAYS[cur].id]")
            pg.evaluate("setPlaying(false)")
            for t in (2, 6, 10, 13, 15.2):
                at(pg, t)
                shot(5)
            pg.close()
            gif(frames, img / "loader.gif", width=640, fps=4, colours=96)

        # 8. the 3D view: a slow orbit round a goal
        if want("view3d"):
            pg = page("#m=m2&p=g03")
            pg.click("#tView")
            pg.click("[data-cam=broadcast]")
            toggles(pg, tOff=False)
            frames = []
            for i in range(36):
                pg.evaluate(f"cam.yaw={-34 + i * 1.8};cam.el={28 + 14 * (i / 35)};cam.dist={118 - 14 * (i / 35)};t={4 + i * 0.26};draw(true)")
                frames.append(pitch_shot(pg))
            pg.close()
            gif(frames, img / "view3d.gif", width=520, fps=8, colours=48)

        b.close()
    srv.shutdown()


if __name__ == "__main__":
    main()
