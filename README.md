# football-tracking-viewer

[![Deploy](https://github.com/cvcvka5/football-tracking-viewer/actions/workflows/pages.yml/badge.svg)](https://github.com/cvcvka5/football-tracking-viewer/actions/workflows/pages.yml) [![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE) ![No build step](https://img.shields.io/badge/frontend-no%20build%20step-informational)

Watch the 16 seconds before a goal, a shot, a pass into the box or a won ball on a top-down pitch. All 22 players and the ball come from open tracking data. A pitch-control tint shows which team would probably win the race to each patch of grass, green rings mark teammates who were free for a pass, and at every pass the viewer compares it with the best open forward option. You can search the plays, compare two matches, and load your own game without uploading anything.

![Build-up to a goal, with pitch control, pass options and runs](docs/demo.gif)

Live demo: https://cvcvka5.github.io/football-tracking-viewer/

## Try it

- Open the live demo and pick a play. Space pauses, the arrow keys jump a second, and clicking a player shows his whole-match distance, top speed and sprints.
- Or run it yourself, which needs Python 3.10+ and git:

  ```bash
  pip install -r requirements.txt
  make serve        # builds the data, serves http://localhost:8000
  ```

  The first run clones the Metrica sample data (about 100 MB) into `.cache/`.
- Or load a game of your own. The repo has a small made-up one to start with, see [Your own game](#your-own-game).

## What it shows

| Feature | What it does |
|---|---|
| 3D view | The same play from a camera you can turn and zoom, with Tactical, Broadcast and Follow ball presets. Player positions are the tracking data. |
| Pitch control | A tint for which team would probably reach each spot first, with an optional ball-aware version. |
| Free players | Green rings on teammates who were open for a pass. |
| Pass options | At each pass, the pass played (white line) against the best open forward option (dashed amber), with an expected-threat (xT) value for each and the number of defenders bypassed. |
| Forward runs | Cyan arrows for attackers without the ball who ran hard towards goal. Solid ones started at or behind the offside line. |
| Team shape | Convex hull, width, depth, stretch index, length/width ratio and defensive line height, plus each team's nearest-player space and the cell of the player on the ball. The offside line can be drawn. |
| Charts | Penalty-box control, compactness, defensive line height, pressure, contestedness (entropy of the control model) and threat share, with event ticks. Click to jump or snap to an event. |
| Player stats | Click a player for distance, top speed, sprints, metabolic load (kJ/kg, distance above 20 W/kg) and an acceleration-speed profile with a fitted line. The load and profile come from the pipeline, so matches loaded in the browser show the basic numbers only. |
| Search | A rule-based query box: `counter attack shots`, `team b goals second half`, `passes <= 3 goals`. |
| Scoring space | A simplified off-ball scoring opportunity layer and chart: attackers' control times xT times closeness to the ball. |
| Model lab | Re-scores pitch control on 1,517 real passes in the browser (log-loss, Brier, ROC-AUC, reliability) with a reaction-time slider. It shows the model does not beat the base rate. |
| Match overview | Pitch control across the whole match, a passing network per team, a counter-pressing table, a table of completed passes where a much better option was open, and network measures (betweenness, eigenvector centrality, clustering, algebraic connectivity). |
| Nine matches | Metrica sample games 1 and 2 and seven Bundesliga matches from the DFL's open dataset, picked from a selector. |
| Your data | Drop three CSV files in the page and they become a third match. |
| Sharing | Copy link keeps the play and second in the URL. Save clip records the pitch. Each goal has a share page with its own social image and an MP4. |

## Gallery

Everything below is rendered by the viewer itself, with `pipeline/make_docs.py`.

<table>
<tr>
<td width="50%"><img src="docs/img/control.gif" alt="Pitch control tint during a build-up"><br><sub>Pitch control: blue where Team A would probably get to the ball first, orange for Team B.</sub></td>
<td width="50%"><img src="docs/img/options.gif" alt="Pass options and forward runs"><br><sub>The pass played (white), the best open forward option (dashed) and off-ball runs.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/img/shape.gif" alt="Team shape and offside line"><br><sub>Team shape and the offside line, drawn as the play unfolds.</sub></td>
<td width="50%"><img src="docs/img/search.gif" alt="Searching plays with a query"><br><sub>Search. Every term is a computed filter, and a word it doesn't know is reported.</sub></td>
</tr>
</table>

The 3D view turns the same play into something you can orbit. Drag to turn, scroll to zoom.

![Orbiting a play in the 3D view](docs/img/view3d.gif)

![The viewer with a player picked](docs/img/page.png)

The match overview plots Team A's share of the pitch every five seconds, with every play marked. A click jumps to the nearest play.

![Pitch control share across a match](docs/img/timeline.png)

![Jumping between plays from the timeline](docs/img/timeline-jump.gif)

Passing networks use players' average positions, and the line width is the number of passes between two players.

<table>
<tr>
<td width="50%"><img src="docs/img/network-a.png" alt="Passing network of Team A"></td>
<td width="50%"><img src="docs/img/network-b.png" alt="Passing network of Team B"></td>
</tr>
</table>

The same moment with instant pitch control (left) and the experimental ball-aware version (right), which lets the ball's travel time matter.

<table>
<tr>
<td width="50%"><img src="docs/img/match1.png" alt="Sample Game 1, instant pitch control"></td>
<td width="50%"><img src="docs/img/ball-aware.png" alt="Sample Game 1, ball-aware pitch control"></td>
</tr>
</table>

## Your own game

The page reads games in Metrica's open-data CSV layout, which three files describe:

| File | Content |
|---|---|
| `<name>_RawTrackingData_Home_Team.csv` | Three header rows, then one row per frame: period, frame, time in seconds, and x and y for each player and the ball, in 0 to 1 across the pitch, 25 frames per second. |
| `<name>_RawTrackingData_Away_Team.csv` | The same for the away side. |
| `<name>_RawEventsData.csv` | One row per event with `Team, Type, Subtype, Period, Start Frame, Start Time [s], End Frame, End Time [s], From, To, Start X, Start Y, End X, End Y`. |

There is a small example in `examples/synthetic-game/`. It is not real data. It is two invented minutes of 11 against 11 with a few scripted possessions: two goals, two shots, four box entries, a cross, a corner and a ball won high up the pitch. `python examples/make_synthetic_game.py` rewrites it, and a test checks that the files in the repo match the generator.

![Loading the example game in the browser](docs/img/loader.gif)

In the browser, open "Load your own game" under the match selector and choose or drop the three files. The page works out which file is which from their contents, so the names don't matter. A full match takes a couple of seconds, the reading runs in a Web Worker so the page stays responsive, and nothing leaves your browser or is stored. The game appears as "Your data" with the same plays, pitch control, pass options, runs, search and player stats. The match overview and share links are not available for it, since those come from the Python pipeline and a link cannot carry your files. A file in the wrong layout gets a message saying which one and why. Other formats (Metrica's EPTS and JSON files, StatsBomb, SkillCorner) are not read.

On the command line, the same game goes through the pipeline. `pip install -e .` adds a `football-tracking` command:

```bash
football-tracking build --game-dir examples/synthetic-game   # plays.json and one file per play
football-tracking stats --game-dir examples/synthetic-game   # whole-match physical stats
football-tracking fit   --game-dir path/to/your/game         # how well pitch control predicts passes
football-tracking render --kinds goal --clips                # share pages, social images, MP4s (needs the render extra)
football-tracking serve                                      # open the viewer on localhost:8000
```

Without `--game-dir` the commands use the cloned sample data, and `python pipeline/build_all.py` builds both sample matches with the overview data. Run them from a checkout, since the viewer lives in `web/`.

## How it works

Plays are chosen from the event log. A goal or shot is a SHOT event. A box entry is the first pass that ends inside the opponent's penalty box after starting outside it, at most one per 20 s per team. A ball won is a RECOVERY in the attacking 40% of the pitch, at most one per 15 s per team. Each play is the 16 s before the event and 3 s after it, cut from 25 Hz to 12.5 Hz and flipped so the team in focus attacks the same goal. Plays with long gaps in the ball data are skipped.

Pitch control is in `web/lib/pitchcontrol.js`. Each player keeps moving for 0.7 s, then runs straight to the point at 5 m/s, and a team's arrival time at a point is its fastest player's. The chance that a team controls the point is a logistic function of the gap between the two arrival times. The ball-aware option follows Spearman's idea more closely: the ball takes time to reach the point, and from then on each team gains control at a rate that depends on how early it arrives. `pipeline/pitch_control.py` is a NumPy version, and the tests compare it with the browser code.

A teammate counts as free when his team controls the ground he stands on with at least 60% probability, no defender is within 2.5 m of the straight line from the ball carrier to him, and the pass is under 35 m. The ball carrier is the attacker nearest the ball, if he is within 3 m of it.

A pass option's value is the attackers' control of the spot times the metres gained towards goal. It is a rule of thumb, it ignores what happened next, and it says nothing about whether the passer was wrong. A forward run is at least 5 m/s for a second within 45 degrees of straight at goal, gaining 8 m.

Search is not a language model. It understands goals, shots, box entries, balls won, team a or b, first or second half, counter attack (the team won the ball in the 10 s before), set piece, cross, no passes, `passes <= 3` and `minute > 60`, joined by AND. Each term is a filter over facts computed per play.

Physical stats use positions over a 0.4 s window. Speeds above 11 m/s are treated as tracking glitches, and top speed comes from a 0.5 s rolling median so a single bad frame cannot set it.

### Does the model predict anything?

I checked it on real passes. `pipeline/fit_model.py` takes the 1,517 passes in the two sample matches whose outcome is clear (218 were intercepted), computes the passing team's control of the spot the ball was sent to, and tests how well that predicts completion. Constants are fitted on one match and scored on the other, in both directions. The result is in `docs/model-fit.md`, and it is not impressive: no variant beats a base-rate guess with confidence, all the intervals include zero, and the best-fitting constants sit on the edge of the search grid, which means the data cannot pin them down. So the viewer keeps the round physical numbers (0.7 s, 5 m/s), and the percentages are a rough guide, not a measurement.

The pressing view is also modest. Across both matches a lost ball came back within 5 s about 20% of the time with no teammate within 8 m and about 30% with two or more nearby, on 439 losses. Read the table as context, not proof.

## Project layout

```
web/                 the site, plain HTML, CSS and JavaScript with no build step
  lib/               pitch control, pass options, runs, team shape, search, ingest (each usable from Node)
  ingest-worker.js   reads your CSV files off the main thread
pipeline/            Python: build plays, stats, networks, pressing, timeline, model fit, share pages and clips
examples/            a made-up game in Metrica's layout, and the script that writes it
tests/               pytest, Node tests, and browser tests with Playwright
docs/                model-fit.md and the README images
```

The embed mode hides everything except the pitch and the basic controls:

```html
<iframe src="https://cvcvka5.github.io/football-tracking-viewer/?embed=1#m=m2&p=g03" width="800" height="560" loading="lazy" title="Football tracking viewer"></iframe>
```

Links look like `#m=m2&p=g03&t=13.2` (match, play, second). Each goal also has a share page such as `/share/m2/g03/`, so a pasted link shows a picture of the play.

## Development

```bash
make test     # Python and Node tests, including the browser loader against the Python pipeline
make e2e      # browser tests (pip install playwright && playwright install chromium)
make docs     # regenerate the README images (needs Playwright and ffmpeg)
```

CI builds the data, runs the tests and a Lighthouse check, and deploys to GitHub Pages. `node tests/js/ingest.parity.js <game dir> <built data dir>` checks that the in-browser reader gives the same plays, events and stats as the pipeline. It does on both sample games and on the example, with coordinates agreeing to 0.001.

## Limits

The 3D view is drawn on a plain canvas with a perspective projection, not WebGL. Players are drawn larger than life so they stay readable, and the ball always sits on the ground because the tracking data has no ball height.

The model ignores player quality, fatigue and acceleration, and "free" is a geometric rule, not a prediction that the pass would have worked. A run is a speed-and-distance rule, so it also flags runs that were never an option. This is two anonymised matches, so none of it says anything general about football. It also starts from clean tracking data. Getting positions out of broadcast video is a much harder problem and this project does not touch it. Sample Game 3 of the Metrica data uses a different format and is not read.

## Data and licence

Loaders and their limits are in [docs/data-sources.md](docs/data-sources.md).

The Metrica sample matches are Metrica Sports' open data: https://github.com/metrica-sports/sample-data (Sample Games 1 and 2). The data is not in this repo. Metrica's repo does not state a licence, so check their terms before using the data, the published clips or the site commercially.

The seven Bundesliga matches (2022/23, first and second division, TRACAB tracking and official events) come from the DFL's open dataset, released under CC BY 4.0: Bassek, M., Rein, R., Weber, H. and Memmert, D. (2025), An integrated dataset of spatiotemporal and event data in elite soccer, Scientific Data 12, 195, https://doi.org/10.1038/s41597-025-04505-y. Data provided with the authorisation of the Deutsche Fußball Liga (DFL). The raw files are about 370 MB each and are not in this repo. `pip install kloppy` and then `python pipeline/fetch_dfl.py` download and converts them, and the play files derived from them (`web/data/d1` to `d7`) are committed so the site builds without the download. These are derived from the DFL data and carry the same CC BY 4.0 credit. Two limits of the conversion: crosses are not marked, because the parser does not expose them, and a handful of events per match whose timestamps fall outside their half are dropped.

Everything else in the other generated files (share pages, social images, clips) is derived from the data above and ignored by git. The example in `examples/` is made up and under the repo's licence.
