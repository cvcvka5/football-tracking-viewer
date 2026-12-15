"""End-to-end checks in a real browser. Needs web/data (python pipeline/build_all.py) and Playwright.

Set CHROME=/path/to/chrome to use an installed browser, otherwise Playwright's own Chromium is used.
"""
import functools
import http.server
import os
import threading
from pathlib import Path

import pytest

playwright = pytest.importorskip("playwright.sync_api")
ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "web"
pytestmark = pytest.mark.skipif(not (WEB / "data" / "matches.json").exists(), reason="run pipeline/build_plays.py first")


@pytest.fixture(scope="module")
def site():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(WEB))
    handler.log_message = lambda *a, **k: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


@pytest.fixture(scope="module")
def browser():
    with playwright.sync_playwright() as pw:
        try:
            b = pw.chromium.launch(executable_path=os.environ.get("CHROME") or None, args=["--no-sandbox"])
        except Exception as e:  # no browser installed
            pytest.skip(f"no browser: {e}")
        yield b
        b.close()


@pytest.fixture
def page(browser, site):
    p = browser.new_page(viewport={"width": 1000, "height": 900})
    p.errors = []
    p.on("pageerror", lambda e: p.errors.append(str(e)))
    p.on("console", lambda m: p.errors.append(m.text) if m.type == "error" else None)
    yield p
    assert p.errors == [], p.errors
    p.close()


def ready(page, url):
    page.goto(url)
    page.wait_for_function("typeof P !== 'undefined' && P && P.raw")
    page.evaluate("setPlaying(false)")


def test_loads_the_first_goal_with_four_kind_filters(page, site):
    ready(page, site + "/index.html")
    assert page.locator("#kinds button").count() == 4
    assert page.evaluate("P.raw.kind") == "goal"
    assert page.evaluate("PLAYS.length") >= 40
    assert page.evaluate("MATCHES.length") == 2


def test_switching_kind_and_play(page, site):
    ready(page, site + "/index.html")
    page.locator("#kinds button", has_text="Shots").click()
    page.wait_for_function("P.raw.kind === 'shot'")
    n = page.locator("#plays button").count()
    assert n >= 10
    page.locator("#plays button").nth(1).click()
    page.wait_for_function("P.raw.id === PLAYS.filter(p => p.kind === 'shot')[1].id")


def test_toggles_flip_aria_pressed(page, site):
    ready(page, site + "/index.html")
    for tid in ("tCtrl", "tFree", "tShape", "tOff", "tTrail", "tOpt"):
        before = page.get_attribute("#" + tid, "aria-pressed")
        page.click("#" + tid)
        assert page.get_attribute("#" + tid, "aria-pressed") != before


def test_chart_click_seeks(page, site):
    ready(page, site + "/index.html#p=g01&t=0")
    box = page.locator("#spark").bounding_box()
    page.locator("#spark").click(position={"x": box["width"] * 0.5, "y": box["height"] * 0.5})
    t = page.evaluate("t")
    assert 5 < t < 12


def test_share_link_round_trips(page, site):
    ready(page, site + "/index.html#p=g03&t=7.5")
    assert page.evaluate("P.raw.id") == "g03"
    assert abs(page.evaluate("t") - 7.5) < 0.2
    page.evaluate("t = 4; shareUrl = shareUrl")
    assert "#m=m2&p=g03&t=4.0" in page.evaluate("shareUrl()")


def test_clicking_a_player_shows_match_stats(page, site):
    ready(page, site + "/index.html#p=g03&t=1")
    xy = page.evaluate("""(() => {
      const k = Math.round(t / P.dt), p = P.ps.find(q => q.team === 0 && q.num === '6'), [x, y] = pt(p.x[k], p.y[k]);
      const r = $('pitch').getBoundingClientRect();
      return [r.left + x * r.width / CW, r.top + y * r.height / CH]; })()""")
    page.mouse.click(*xy)
    page.wait_for_function("!$('pinfo').hidden")
    assert "km" in page.inner_text("#pinfo") and "#6" in page.inner_text("#pinfo")


def test_ball_aware_model_changes_the_numbers(page, site):
    ready(page, site + "/index.html#p=g03&t=1")
    a = page.evaluate("P.share[200]")
    page.click("#tBall")
    page.wait_for_function("useBall && P && P.share", timeout=30000)
    page.wait_for_function(f"Math.abs(P.share[200] - {a}) > 1e-4", timeout=30000)


def test_embed_mode_hides_the_page_chrome(page, site):
    ready(page, site + "/index.html?embed=1#p=g02")
    assert not page.is_visible("h1")
    assert not page.is_visible("footer")
    assert page.is_visible("#pitch")


def test_a_play_with_a_bad_id_does_not_crash(page, site):
    page.goto(site + "/index.html#p=nope")
    page.wait_for_function("typeof P !== 'undefined' && P && P.raw", timeout=15000)


def test_switching_match_loads_that_matchs_plays(page, site):
    ready(page, site + "/index.html")
    page.select_option("#match", "m1")
    page.wait_for_function("location.hash.includes('m=m1') && P && P.raw.team !== undefined && P === cache[PLAYS[cur].id]")
    assert page.locator("#kinds button").first.inner_text().startswith("Goals (2)")
    assert "m=m1" in page.evaluate("location.hash")


def test_old_links_without_a_match_open_sample_game_2(page, site):
    ready(page, site + "/index.html#p=g03&t=3")
    assert page.evaluate("MATCH") == "m2"


def test_search_filters_the_list_and_explains_unknown_words(page, site):
    ready(page, site + "/index.html")
    page.fill("#qs", "counter attack shots")
    page.press("#qs", "Enter")
    page.wait_for_function("qpred !== null")
    n = page.locator("#plays button").count()
    assert 0 < n < page.evaluate("PLAYS.length")
    assert "of" in page.inner_text("#qmsg")
    page.fill("#qs", "goals from long balls")
    page.press("#qs", "Enter")
    assert "don't know" in page.inner_text("#qmsg")
    page.fill("#qs", "")
    page.press("#qs", "Enter")
    assert page.evaluate("qpred") is None


def test_timeline_click_jumps_to_the_nearest_play(page, site):
    ready(page, site + "/index.html")
    page.click("#matchview summary")
    page.wait_for_function("document.getElementById('tlText').textContent.length > 20")
    box = page.locator("#tl").bounding_box()
    page.mouse.click(box["x"] + box["width"] * 0.9, box["y"] + 60)
    page.wait_for_function("typeof P !== 'undefined' && P && PLAYS[cur] && P === cache[PLAYS[cur].id]")
    clock = page.evaluate("PLAYS[cur].clock")
    assert clock > 0.6 * 5400                          # a click at ~90 % of the width lands late in the match


def test_typing_a_space_in_the_search_box_does_not_toggle_playback(page, site):
    ready(page, site + "/index.html")
    page.evaluate("setPlaying(true)")
    page.click("#qs")
    page.keyboard.type("team b")
    assert page.input_value("#qs") == "team b"
    assert page.evaluate("playing") is True


def sample_game():
    """A folder with Metrica's three CSV files for one game: METRICA_GAME, else the pipeline's cache, else None."""
    for c in (os.environ.get("METRICA_GAME"), ROOT / ".cache" / "metrica-sample-data" / "data" / "Sample_Game_2",
              Path("/home/claude/data/sample-data/data/Sample_Game_2")):
        if c and (Path(c) / "Sample_Game_2_RawEventsData.csv").exists():
            return Path(c)
    return None


def test_loading_your_own_game_in_the_browser(page, site):
    game = sample_game()
    if game is None:
        pytest.skip("no Metrica game files on disk")
    ready(page, site + "/index.html")
    page.click("#own summary")
    files = sorted(str(f) for f in game.glob("*.csv"))
    page.set_input_files("#ownfiles", files)
    page.wait_for_function("document.getElementById('ownmsg').textContent.startsWith('Loaded')", timeout=60000)
    assert "61 plays" in page.inner_text("#ownmsg")
    page.wait_for_function("MATCH === 'user' && typeof P !== 'undefined' && P && P === cache[PLAYS[cur].id]")
    assert page.evaluate("PLAYS.length") == 61
    assert page.input_value("#match") == "user"
    assert page.is_disabled("#share") and not page.is_visible("#matchview")
    # whole-match stats came along: click the ball carrier
    assert page.evaluate("MSTATS && Object.keys(MSTATS.Home).length") > 10
    # search runs over the loaded game, and the built-in matches are still there
    page.fill("#qs", "goals")
    page.press("#qs", "Enter")
    assert "4 of 61" in page.inner_text("#qmsg")
    page.select_option("#match", "m2")
    page.wait_for_function("MATCH === 'm2' && typeof P !== 'undefined' && P")
    assert not page.is_disabled("#share") and page.is_visible("#matchview")


def test_loading_the_wrong_files_explains_what_is_missing(page, site):
    game = sample_game()
    if game is None:
        pytest.skip("no Metrica game files on disk")
    ready(page, site + "/index.html")
    page.click("#own summary")
    page.set_input_files("#ownfiles", [str(game / "Sample_Game_2_RawEventsData.csv")])
    page.wait_for_function("document.getElementById('ownmsg').classList.contains('err')", timeout=20000)
    text = page.inner_text("#ownmsg")
    assert "Missing: home, away" in text and "events" in text
    assert page.evaluate("MATCH") == "m2"          # nothing changed
