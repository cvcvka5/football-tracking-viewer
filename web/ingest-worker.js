/* Reads a game from three CSV files off the main thread. See lib/ingest.js for the format.
   In:  { files: File[] }   Out: { type: "progress", text } | { type: "done", plays, stats, skipped, names } | { type: "error", message } */
importScripts("lib/ingest.js");
const say = (text) => postMessage({ type: "progress", text });

onmessage = async (e) => {
  try {
    const found = {}, seen = [];
    for (const f of e.data.files) {
      const head = await f.slice(0, 4000).text();
      const kind = Ingest.sniff(head) || (Ingest.isLong(head) ? "long" : null);
      seen.push(`${f.name}: ${kind ? { home: "home tracking", away: "away tracking", events: "events", long: "long-format tracking" }[kind] : "not recognised"}`);
      if (kind) { if (found[kind]) throw new Ingest.IngestError(`Two files look like the ${kind} file (${found[kind].name} and ${f.name}). Pick one game at a time.`); found[kind] = f; }
    }
    if (found.long && (found.home || found.away)) throw new Ingest.IngestError("Mixed formats: a long-format tracking file and a Metrica tracking file. Use one or the other.");
    const missing = (found.long ? ["long", "events"] : ["home", "away", "events"]).filter((k) => !found[k]);
    if (missing.length) {
      throw new Ingest.IngestError(`Need either three Metrica files (home tracking, away tracking, events) or one long-format tracking file plus the events file. Missing: ${missing.join(", ")}. What I saw: ${seen.join("; ")}.`);
    }
    let home, away, note = "";
    if (found.long) {
      say("Reading long-format tracking…");
      const lg = Ingest.parseLong(await found.long.text(), found.long.name);
      home = lg.home; away = lg.away;
      note = `Coordinates read as ${lg.units}; ${lg.hz} Hz${lg.resampled ? ", resampled to 25 Hz" : ""}.`;
    } else {
      say("Reading home tracking…");
      home = Ingest.parseTracking(await found.home.text(), found.home.name);
      say("Reading away tracking…");
      away = Ingest.parseTracking(await found.away.text(), found.away.name);
    }
    if (home.time.length !== away.time.length) throw new Ingest.IngestError(`The two tracking files have different lengths (${home.time.length} and ${away.time.length} frames).`);
    say("Reading events…");
    const events = Ingest.parseEvents(await found.events.text(), found.events.name);
    say("Cutting plays…");
    const { plays, skipped } = Ingest.buildPlays(home, away, events);
    say("Computing player stats…");
    const stats = Ingest.matchStats(home, away);
    postMessage({ type: "done", plays, stats, note, skipped: skipped.length, minutes: Math.round(home.time[home.time.length - 1] / 60) });
  } catch (err) {
    postMessage({ type: "error", message: err instanceof Ingest.IngestError ? err.message : "Could not read these files: " + (err && err.message || err) });
  }
};
