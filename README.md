# football-tracking-viewer

[![Deploy](https://github.com/cvcvka5/football-tracking-viewer/actions/workflows/pages.yml/badge.svg)](https://github.com/cvcvka5/football-tracking-viewer/actions/workflows/pages.yml) [![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

Watch the 16 seconds before a goal on a top-down pitch. All 22 players and the ball come from open tracking data, drawn with fading trails and a tint that shows which team could get to each patch of grass first.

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

`make test` runs the tests.

## What's in here

`pipeline/build_plays.py` reads Metrica's tracking files and event log for Sample Game 2, finds every goal and cuts a window from 16 seconds before the shot to 3 seconds after. It halves the frame rate from 25 Hz to 12.5 Hz and writes one JSON line per play. One goal in this match is a free kick where the ball is missing from the data for most of the window, so the script skips it and the page shows four goals, not five.

`web/index.html` is the viewer: a single file with no build step and no dependencies. It flips every play so the scoring team attacks the same goal, fills short gaps in the tracking by linear interpolation, and draws on a canvas. On a phone the pitch turns vertical so the shirt numbers stay readable.

The tint is a crude space-control model. Each player is projected half a second ahead along their current velocity, and a patch of pitch goes to whichever team has the nearest projected player. The chart under the pitch follows how much of the penalty box the scoring team holds.

On a phone the pitch turns vertical:

<img src="docs/mobile.png" alt="The viewer on a phone" width="280">

## Limits

The model ignores the ball, player quality and fatigue, so don't read much into the percentages. A proper pitch-control model such as Spearman's would do better. The data is one anonymised match and four goals, which says nothing general about football. It also starts from clean tracking data. Getting positions out of broadcast video is a much harder problem, and this project doesn't touch it.

## Deploying to GitHub Pages

Push the repo to GitHub, set Settings > Pages > Source to "GitHub Actions", then push to `main`. The workflow runs the tests, builds the data and publishes `web/`.

## Data

Metrica Sports open sample data: https://github.com/metrica-sports/sample-data (Sample Game 2). The data isn't in this repo, and `plays.json` is a derived excerpt, so it's generated on build and ignored by git. Metrica's repo doesn't state a licence, so check their terms before using the data or the published site commercially.

## Licence

The code is MIT, see `LICENSE`. The data stays under its publisher's terms.
