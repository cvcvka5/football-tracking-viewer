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
    assert page.evaluate("MATCHES.length") >= 2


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
    assert page.locator("#kinds button").first.inner_text().startswith("Goals (3)")   # the 1:32 goal is back since plays are cut, not dropped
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


EXAMPLE = ROOT / "examples" / "synthetic-game"


def test_loading_the_example_game_in_the_browser(page, site):
    ready(page, site + "/index.html")
    page.click("#own summary")
    page.set_input_files("#ownfiles", sorted(str(f) for f in EXAMPLE.glob("*.csv")))
    page.wait_for_function("document.getElementById('ownmsg').textContent.startsWith('Loaded')", timeout=60000)
    assert "9 plays (2 goals, 2 shots, 4 box entries, 1 balls won)" in page.inner_text("#ownmsg")
    page.wait_for_function("MATCH === 'user' && typeof P !== 'undefined' && P && P === cache[PLAYS[cur].id]")
    assert page.input_value("#match") == "user"
    assert page.is_disabled("#share") and not page.is_visible("#matchview")
    assert page.evaluate("Object.keys(MSTATS.Home).length") == 11      # whole-match stats came along
    page.fill("#qs", "goals")
    page.press("#qs", "Enter")
    assert "2 of 9" in page.inner_text("#qmsg")
    page.select_option("#match", "m2")                                   # the built-in matches are still there
    page.wait_for_function("MATCH === 'm2' && typeof P !== 'undefined' && P")
    assert not page.is_disabled("#share") and page.is_visible("#matchview")


def test_loading_the_wrong_files_explains_what_is_missing(page, site):
    ready(page, site + "/index.html")
    page.click("#own summary")
    page.set_input_files("#ownfiles", [str(EXAMPLE / "Synthetic_Game_RawEventsData.csv")])
    page.wait_for_function("document.getElementById('ownmsg').classList.contains('err')", timeout=20000)
    text = page.inner_text("#ownmsg")
    assert "Missing: home, away" in text and "events" in text
    assert page.evaluate("MATCH") == "m2"          # nothing changed


def test_3d_view_draws_orbits_and_leaves_the_2d_view_alone(page, site):
    ready(page, site + "/index.html")
    page.evaluate("setPlaying(false);t=13;draw(true)")
    flat = page.evaluate("document.getElementById('pitch').toDataURL()")
    page.click("#tView")
    assert page.is_visible("#cams")
    three = page.evaluate("document.getElementById('pitch').toDataURL()")
    assert three != flat
    page.locator("#pitch").scroll_into_view_if_needed()
    page.wait_for_timeout(300)
    bb = page.locator("#pitch").bounding_box()
    x, y = bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 100, y + 30, steps=5)
    page.mouse.up()
    assert page.evaluate("cam.yaw") != 0                           # dragging turned the camera
    assert page.evaluate("playing") is False                       # and did not count as a click on the pitch
    page.click("[data-cam=follow]")
    page.click("#tView")
    assert not page.is_visible("#cams")
    page.evaluate("t=13;draw(true)")
    assert page.evaluate("view3D") is False                        # back on the flat pitch


def test_a_bundesliga_match_loads_with_22_players(page, site):
    ready(page, site + "/index.html#m=d1&p=g01&t=0")
    assert page.evaluate("MATCHES.some(m => m.id === 'd1')")
    assert page.evaluate("P.ps.length") == 22
    assert page.evaluate("P.raw.kind") == "goal"


def test_match_overview_lists_open_passes(page, site):
    ready(page, site + "/index.html")
    page.evaluate("document.getElementById('matchview').open = true")
    page.wait_for_selector("#missed tbody tr", timeout=10000)
    assert page.locator("#missed tbody tr").count() >= 5
    assert "Played" in page.inner_text("#missed")


def test_model_lab_scores_passes_and_reacts_to_sliders(page, site):
    ready(page, site + "/index.html")
    page.evaluate("document.getElementById('lab').open = true")
    page.wait_for_selector("#labTable tbody td", timeout=15000)
    first = page.inner_text("#labTable")
    assert "1517" in first and "ROC-AUC" in first
    page.evaluate("const s=document.getElementById('sReact'); s.value=0; s.dispatchEvent(new Event('input'))")
    page.wait_for_timeout(400)
    assert page.inner_text("#labTable") != first


def test_scoring_space_toggle_and_chart(page, site):
    ready(page, site + "/index.html")
    page.click("#tObso")
    assert page.get_attribute("#tObso", "aria-pressed") == "true"
    page.click("[data-chart=obso]")
    assert page.get_attribute("[data-chart=obso]", "aria-pressed") == "true"


def test_a_plain_language_question_gets_a_numbered_answer(page, site):
    ready(page, site + "/index.html")
    page.fill("#qs", "who ran the most in the second half?")
    page.press("#qs", "Enter")
    page.wait_for_selector("#qans li", timeout=10000)
    assert page.locator("#qans li").count() == 5
    assert "km" in page.inner_text("#qans")
    page.fill("#qs", "biggest missed passes")
    page.press("#qs", "Enter")
    page.wait_for_function("document.querySelector('#qans h3') && document.querySelector('#qans h3').textContent.includes('better option')", timeout=10000)
    assert page.locator("#qans li").count() == 5


def test_a_long_format_file_plus_events_loads_like_the_example(page, site):
    ready(page, site + "/index.html")
    root = EXAMPLE.parent
    page.evaluate("document.querySelector('details:has(#ownfiles)').open = true")
    page.set_input_files("#ownfiles", [str(root / "long-format" / "synthetic_long_tracking.csv"), str(EXAMPLE / "Synthetic_Game_RawEventsData.csv")])
    page.wait_for_function("document.getElementById('ownmsg').textContent.includes('Loaded')", timeout=30000)
    msg = page.inner_text("#ownmsg")
    assert "metres from a corner" in msg and "resampled to 25 Hz" in msg, msg


def test_no_sideways_scroll_on_a_phone_with_every_panel_open(browser, site):
    p = browser.new_page(viewport={"width": 390, "height": 800})
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    ready(p, site + "/index.html")
    p.evaluate("document.getElementById('matchview').open = true; document.getElementById('lab').open = true")
    p.click("#tShape")
    p.wait_for_timeout(800)
    assert p.evaluate("document.documentElement.scrollWidth") <= 391
    assert errors == []
    p.close()


def test_a_loaded_game_survives_the_overview_and_questions(page, site):
    ready(page, site + "/index.html")
    page.evaluate("document.querySelector('details:has(#ownfiles)').open = true")
    page.set_input_files("#ownfiles", sorted(str(f) for f in EXAMPLE.glob("*.csv")))
    page.wait_for_function("document.getElementById('ownmsg').textContent.includes('Loaded')", timeout=30000)
    page.evaluate("document.getElementById('matchview').open = true; document.getElementById('lab').open = true")
    page.fill("#qs", "who ran the most?")
    page.press("#qs", "Enter")
    page.wait_for_selector("#qans h3", timeout=10000)
    page.wait_for_timeout(500)


def test_a_cut_play_puts_the_event_at_its_own_time(page, site):
    ready(page, site + "/index.html#m=m1&p=g01")
    at = page.evaluate("P.raw.at")
    assert 5 <= at < 16                                   # the 1:32 goal, whose ball data starts late
    assert page.evaluate("GOAL_AT") == at
    assert page.evaluate("P.raw.dur") == round(at + 3, 2)


def test_plays_without_an_event_time_keep_it_at_16_seconds(page, site):
    ready(page, site + "/index.html#m=d1&p=g01")          # committed DFL data, built before "at" existed
    assert page.evaluate("P.raw.at") is None
    assert page.evaluate("GOAL_AT") == 16


def test_moving_from_a_cut_play_to_a_full_one_resets_the_event_time(page, site):
    ready(page, site + "/index.html#m=m1&p=g01")
    page.evaluate("load(PLAYS.findIndex(p => p.id === 'g02'))")
    page.wait_for_function("P.raw.id === 'g02'")
    assert page.evaluate("GOAL_AT") == page.evaluate("P.raw.at") == 16


def test_pass_count_uses_each_plays_own_event_time(page, site):
    count = "P.raw.events.filter(e => e[2] === 'PASS' && e[1] === P.raw.team && e[0] < (P.raw.at ?? 16)).length"
    ready(page, site + "/index.html#m=m1&p=g01")          # cut play first
    assert page.evaluate("P.passes") == page.evaluate(count)
    page.evaluate("load(PLAYS.findIndex(p => p.id === 'g02'))")
    page.wait_for_function("P.raw.id === 'g02'")
    assert page.evaluate("P.passes") == page.evaluate(count)
