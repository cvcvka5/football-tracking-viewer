# Data sources and loaders

The viewer reads one layout: three Metrica-style CSV files per match (home tracking, away tracking, events). Everything else is converted to it first.

## Metrica sample data

Read directly. Two games, 25 Hz, positions between 0 and 1 across the pitch. The licence is not stated in the repository the files come from, which matters for the clips and GIFs published here.

## Sportec / DFL open data (IDSSE)

Converted on the command line, not in the browser. The raw position files are about 370 MB of XML per match, which a browser tab cannot parse, so the browser loader does not accept them.

```
pip install kloppy
python pipeline/fetch_dfl.py          # downloads, converts and deletes the raw positions
python pipeline/build_all.py          # builds the viewer data for every match found
```

What the conversion keeps and what it loses:

- Passes, shots, recoveries, lost balls and set pieces come from the event file. Crosses are not marked, because the converter library does not expose them, so the cross filter finds nothing in these matches.
- Lost balls are derived from unsuccessful passes. Events whose frame lies outside its period are dropped (6 to 26 per match).
- Shot end points are set to the attacked goal line, with the direction taken from the goalkeeper's average position in each half, because the source gives no end point.
- Goal counts come from shot results and have not been checked against real scorelines.

Licence: CC BY 4.0, credit the Deutsche Fußball Liga and cite Bassek, Rein, Weber and Memmert (2025), Scientific Data 12(1):195.

## SkillCorner open data

Not supported. Two reasons, both about the data:

1. The open files hold tracking from broadcast video. Only the players visible in the frame are tracked, so any frame has some of the 22 players missing. Pitch control, free players and every figure built on them would be wrong in a way that is hard to see.
2. The open release has no event file in the Metrica layout, and plays are built from events.

A converter could write only the visible players and skip the plays, but then most of the viewer would have nothing to show, so it was left out rather than half done.

## Your own data

Drop the three CSV files on the page. They are read in the browser and never uploaded. Matches loaded this way get plays and the basic player stats. The pipeline-only numbers (metabolic load, acceleration-speed profile, match overview, missed passes, per-half stats) need the command-line build.
