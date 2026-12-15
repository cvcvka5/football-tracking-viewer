# football-tracking-viewer

[![Deploy](https://github.com/cvcvka5/football-tracking-viewer/actions/workflows/pages.yml/badge.svg)](https://github.com/cvcvka5/football-tracking-viewer/actions/workflows/pages.yml) [![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

Watch the 16 seconds before a goal, a shot, a pass into the box or a won ball on a top-down pitch. All 22 players and the ball come from open tracking data. A pitch-control tint shows which team would probably win the race to each patch of grass, green rings mark teammates who were free for a pass, and at each pass the viewer compares it with the best open forward option.

![Demo of a build-up to a goal](docs/demo.gif)

Live demo: https://cvcvka5.github.io/football-tracking-viewer/

## Gallery

Everything below is rendered by the viewer itself from open tracking data, using `pipeline/make_docs.py`.

<table>
<tr>
<td width="50%"><img src="docs/img/control.gif" alt="Pitch control tint during a build-up"><br><sub>Pitch control: blue where Team A would probably get to the ball first, orange for Team B.</sub></td>
<td width="50%"><img src="docs/img/options.gif" alt="Pass options and forward runs"><br><sub>Pass options and runs: the pass played (white), the best open forward option (dashed), and off-ball runs.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/img/shape.gif" alt="Team shape and offside line"><br><sub>Team shape and the offside line, drawn as the play unfolds.</sub></td>
<td width="50%"><img src="docs/img/search.gif" alt="Searching plays with a query"><br><sub>Search: "counter attack shots", "team b goals second half", "passes &lt;= 3 goals". Each term is a computed filter.</sub></td>
</tr>
</table>

![The viewer with a player picked](docs/img/page.png)

### Whole-match view

The match overview plots Team A's share of the pitch every five seconds, with every play marked. Clicking it jumps to the nearest play.

![Pitch control share across a match](docs/img/timeline.png)

![Jumping between plays from the timeline](docs/img/timeline-jump.gif)

Passing networks use players' average positions, with the line width showing passes between two players.

<table>
<tr>
<td width="50%"><img src="docs/img/network-a.png" alt="Passing network of Team A"></td>
<td width="50%"><img src="docs/img/network-b.png" alt="Passing network of Team B"></td>
</tr>
</table>

The ball-aware variant of the model (right) lets the ball's travel time matter. It is experimental, see the model section.

<table>
<tr>
<td width="50%"><img src="docs/img/match1.png" alt="Sample Game 1, instant pitch control"></td>
<td width="50%"><img src="docs/img/ball-aware.png" alt="Sample Game 1, ball-aware pitch control"></td>
</tr>
</table>

## Running it

You need Python 3.10+ and git.

```bash
pip install -r requirements.txt
make serve
```

That builds the play data and serves the page on http://localhost:8000. The first run clones the Metrica sample data (about 100 MB) into `.cache/`. `make test` runs the Python and Node tests, and `make docs` regenerates the README images (it needs Playwright and ffmpeg). The browser tests in `tests/e2e` need Playwright (`pip install playwright && playwright install chromium`) and run with `pytest tests/e2e`.

## What the page does

There are two matches (Metrica sample games 1 and 2), picked from a selector. Game 2 has 61 plays: 4 goals, 14 shots, 12 box entries and 31 balls won high up the pitch. Game 1 has 55. Game 3 comes in a different format (EPTS tracking and JSON events) and is not read. Each one is its own small JSON file that loads when you pick it. Every play is flipped so the team in focus attacks the same goal.

- Pitch control tint, with an optional ball-aware version.
- Free players: green rings for teammates who were open for a pass.
- Pass options: at each pass, a white line for the pass played and a dashed amber line to the best open forward option, with their values. The value is the attackers' control of the spot times the metres gained towards goal. It is a rule of thumb, it ignores what happened next, and it says nothing about whether the passer was wrong.
- Team shape: convex hull, width, depth and defensive line height, with charts for compactness and line height. The offside line can be drawn too.
- Event ticks on the chart. Click the chart to jump to a moment or snap to an event.
- Click a player for his whole-match distance, top speed and sprints.
- Forward runs: cyan arrows for attackers without the ball who ran at least 5 m/s for a second and gained 8 m. Solid arrows started at or behind the offside line and ended ahead of it. Each run notes how open the attackers' side was where the run ended.
- Pressure chart: how many defenders were within 8 m of the ball over the 16 seconds.
- Search: a rule-based query box (not a language model) over facts computed per play. It understands goals, shots, box entries, balls won, team a or b, first or second half, counter attack (the team won the ball in the 10 s before), set piece, cross, no passes, `passes <= 3` and `minute > 60`, joined by AND. A word it doesn't know is reported, never guessed.
- Match overview: a timeline of pitch control across the match, a passing network for each team, and a counter-pressing table (what share of lost balls came back within 5 s, by how many teammates were near).
- Copy link stores the play and the second in the URL, for example `#m=m2&p=g03&t=13.2`. Save clip records the pitch in the browser (MP4 in Chrome, WebM elsewhere).

To embed it, use an iframe with `?embed=1`, which hides everything except the pitch and the basic controls:

```html
<iframe src="https://cvcvka5.github.io/football-tracking-viewer/?embed=1#m=m2&p=g03" width="800" height="560" loading="lazy" title="Football tracking viewer"></iframe>
```

Each goal also has a share page with its own social image, for example `/share/m2/g03/`, so a link to it shows a picture of the play. The same build writes an MP4 of every goal into `/clips/`.

## The model

Pitch control is in `web/lib/pitchcontrol.js`. Each player keeps moving for 0.7 s, then runs straight to the point at 5 m/s, and a team's arrival time at a point is its fastest player's. The chance that a team controls the point is a logistic function of the gap between the two arrival times. The ball-aware option follows Spearman's idea more closely: the ball takes time to reach the point, and from then on each team gains control at a rate that depends on how early it arrives.

I checked both on real passes. `pipeline/fit_model.py` takes the 1,517 passes in the two matches whose outcome is clear (218 were intercepted), computes the passing team's control of the spot the ball was sent to, and tests how well that predicts completion. Constants are fitted on one match and scored on the other, in both directions. The result is in `docs/model-fit.md`, and it is not impressive: no variant beats a base-rate guess with confidence, all the intervals include zero, and the best-fitting constants sit on the edge of the search grid, which means the data cannot pin them down. So the viewer keeps the round physical numbers (0.7 s, 5 m/s), and the percentages are a rough guide, not a measurement.

A teammate counts as free when his team controls the ground he stands on with at least 60% probability, no defender is within 2.5 m of the straight line from the ball carrier to him, and the pass is under 35 m. The ball carrier is the attacker nearest the ball, if he is within 3 m of it.

`pipeline/pitch_control.py` is a NumPy version of the same model, and the tests compare it with the browser code.

## Your own game, in the browser

Open "Load your own game" under the match selector, then choose or drop the three CSV files of one game: the home tracking file, the away tracking file and the events file. The page works out which is which from their contents, so the file names don't matter. Reading takes a couple of seconds for a full match, runs in a Web Worker so the page stays responsive, and nothing leaves your browser or is stored. The game appears as "Your data" next to the sample matches, with the same plays, pitch control, pass options, runs, search and whole-match player stats.

`web/lib/ingest.js` is a port of the Python play builder, and `node tests/js/ingest.parity.js <game dir> <built data dir>` checks that it produces the same plays, events and stats as `pipeline/build_all.py` on both sample games (coordinates agree to 0.001). The match overview (timeline, networks, pressing table) and share links are not available for loaded games, since those come from the Python pipeline and a link cannot carry your files. If a file is not in the expected layout, the page says which one and why. Games in other formats, such as Metrica's EPTS and JSON files or StatsBomb data, are not read.

## Pipeline and command line

`pip install -e .` adds a `football-tracking` command:

```bash
football-tracking build --game-dir path/to/your/game   # plays.json and one file per play (without --game-dir: python pipeline/build_all.py builds both sample matches)
football-tracking stats --game-dir path/to/your/game   # whole-match physical stats
football-tracking fit   --game-dir path/to/your/game   # how well pitch control predicts passes
football-tracking render --kinds goal --clips          # share pages, social images and MP4s (needs the render extra)
football-tracking serve                                # open the viewer on localhost:8000
```

Your own game must be in Metrica's open-data CSV layout: `<name>_RawTrackingData_Home_Team.csv`, `..._Away_Team.csv` and `<name>_RawEventsData.csv`. Without `--game-dir` the commands use the cloned sample data. Run them from a checkout, since the viewer lives in `web/`. The page can read the same layout directly, see below.

Plays are chosen from the event log. A goal or shot is a SHOT event. A box entry is the first pass that ends inside the opponent's penalty box after starting outside it, at most one per 20 s per team. A ball won is a RECOVERY in the attacking 40% of the pitch, at most one per 15 s per team. Plays with long gaps in the ball data are skipped, which drops 16 candidates here, including one goal.

Physical stats use positions over a 0.4 s window. Speeds above 11 m/s are treated as tracking glitches, and top speed is taken from a 0.5 s rolling median so a single bad frame cannot set it.

## Limits

The pressing, run and timeline views are descriptive. Across both matches, a lost ball came back within 5 s about 20% of the time with no teammate within 8 m and about 30% with two or more nearby, a real but modest gap on 439 losses, so read the pressing table as context, not proof. A run is a speed-and-distance rule, so it also flags runs that were never an option for a pass.

The model ignores player quality, fatigue and acceleration, and "free" is a geometric rule, not a prediction that the pass would have worked. This is two anonymised matches, so none of it says anything general about football. It also starts from clean tracking data. Getting positions out of broadcast video is a much harder problem and this project does not touch it.

## Data

Metrica Sports open sample data: https://github.com/metrica-sports/sample-data (Sample Game 2). The data is not in this repo. The play files, share pages, social images and clips are derived from it, so they are generated on build and ignored by git. Metrica's repo does not state a licence, so check their terms before using the data, the published clips or the site commercially.

## Licence

The code is MIT, see `LICENSE`. The data stays under its publisher's terms.
