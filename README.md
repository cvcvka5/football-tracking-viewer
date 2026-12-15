# football-tracking-viewer

[![Deploy](https://github.com/cvcvka5/football-tracking-viewer/actions/workflows/pages.yml/badge.svg)](https://github.com/cvcvka5/football-tracking-viewer/actions/workflows/pages.yml) [![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

Watch the 16 seconds before a goal on a top-down pitch. All 22 players and the ball come from open tracking data. A pitch-control tint shows which team would probably win the race to each patch of grass, and green rings mark teammates who were free for a pass while the ball carrier looked for one.

![Demo of a build-up to a goal](docs/demo.gif)

Live demo: https://cvcvka5.github.io/football-tracking-viewer/

## Running it

You need Python 3.10+ and git.

```bash
pip install -r requirements.txt
make serve
```

That builds `web/plays.json` and serves the page on http://localhost:8000. The first run clones the Metrica sample data (about 100 MB) into `.cache/`. If you already have a checkout, point the script at it:

```bash
python pipeline/build_plays.py --data-dir path/to/sample-data --out web/plays.json
```

`make test` runs the tests. They need Python and, for the check that the browser model matches the NumPy one, Node 18 or newer (that test is skipped without it).

The page also does three things for sharing. Copy link stores the goal and the second you paused on in the URL, for example `#g=3&t=13.2`. Save clip records the pitch as a video, with a caption, in the browser: MP4 where the browser can encode it (Chrome does), WebM otherwise. The free-player markers can be switched off.

## What's in here

`pipeline/build_plays.py` reads Metrica's tracking files and event log for Sample Game 2, finds every goal and cuts a window from 16 seconds before the shot to 3 seconds after. It halves the frame rate from 25 Hz to 12.5 Hz and writes one JSON line per play. One goal in this match is a free kick where the ball is missing from the data for most of the window, so the script skips it and the page shows four goals, not five.

`web/index.html` is the viewer: a single file with no build step and no dependencies. It flips every play so the scoring team attacks the same goal, fills short gaps in the tracking by linear interpolation, and draws on a canvas. On a phone the pitch turns vertical so the shirt numbers stay readable.

The tint is a simplified pitch-control model, in `web/pitchcontrol.js`. Each player keeps moving for 0.7 s, then runs straight to the point at 5 m/s, and a team's arrival time at a point is its fastest player's. The chance that a team controls the point is a logistic function of the gap between the two arrival times, so a strong colour means a clear advantage and no colour means it's contested. The chart under the pitch follows how much of the penalty box the scoring team holds.

A teammate counts as free when his team controls the ground he stands on with at least 60% probability, no defender is within 2.5 m of the straight line from the ball carrier to him, and the pass is under 35 m. The ball carrier is the attacker nearest the ball, if he is within 3 m of it.

`pipeline/pitch_control.py` is a NumPy version of the same model. It isn't used to build the page. The tests compare the two, so a change to the browser maths that breaks the model fails CI.

On a phone the pitch turns vertical:

<img src="docs/mobile.png" alt="The viewer on a phone" width="280">

## Limits

The model ignores the ball, player quality, fatigue and acceleration, and its constants (0.7 s, 5 m/s, a 0.7 s logistic scale) are round numbers I picked, not values fitted to data. Spearman's model integrates control over time and is fitted properly, so don't read much into the percentages. "Free" is a geometric rule, not a prediction that the pass would have worked. The data is one anonymised match and four goals, which says nothing general about football. It also starts from clean tracking data. Getting positions out of broadcast video is a much harder problem, and this project doesn't touch it.

## Data

Metrica Sports open sample data: https://github.com/metrica-sports/sample-data (Sample Game 2). The data isn't in this repo, and `plays.json` is a derived excerpt, so it's generated on build and ignored by git. Metrica's repo doesn't state a licence, so check their terms before using the data or the published site commercially.

## Licence

The code is MIT, see `LICENSE`. The data stays under its publisher's terms.
