/* Compares the browser ingest with the Python pipeline output on a real game. Usage: node ingest.parity.js <game dir> <built data dir>
   Exits 0 with a message when the data isn't there (CI's unit-test job has none). */
const fs = require("fs"), path = require("path"), assert = require("assert");
const I = require("../../web/lib/ingest.js");
const [dir, built] = process.argv.slice(2);
if (!dir || !fs.existsSync(dir) || !fs.existsSync(built)) { console.log("skipped: no game data"); process.exit(0); }
const pre = fs.readdirSync(dir).find((f) => f.endsWith("RawTrackingData_Home_Team.csv")).replace("RawTrackingData_Home_Team.csv", "");
const rd = (n) => fs.readFileSync(path.join(dir, pre + n), "utf8");
let t = Date.now();
const home = I.parseTracking(rd("RawTrackingData_Home_Team.csv")), away = I.parseTracking(rd("RawTrackingData_Away_Team.csv"));
const events = I.parseEvents(rd("RawEventsData.csv"));
console.log("parsed in", Date.now() - t, "ms");
t = Date.now();
const { plays, skipped } = I.buildPlays(home, away, events);
console.log("built", plays.length, "plays,", skipped.length, "skipped in", Date.now() - t, "ms");
const idx = JSON.parse(fs.readFileSync(path.join(built, "plays.json"), "utf8"));
assert.deepStrictEqual(plays.map((p) => p.id), idx.map((p) => p.id), "same plays in the same order");
const close = (a, b, tol, what) => { if (a === null || b === null) assert.strictEqual(a, b, what); else assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`); };
let worst = 0;
for (const p of plays) {
  const q = JSON.parse(fs.readFileSync(path.join(built, "plays", p.id + ".json"), "utf8"));
  for (const k of ["kind", "team", "period", "player", "subtype", "label", "flip", "clock", "at", "n"]) assert.strictEqual(p[k], q[k], `${p.id}.${k}`);
  assert.ok(Math.abs(p.dur - q.dur) < 1e-9);
  assert.deepStrictEqual(p.feat, q.feat, p.id + ".feat");
  assert.deepStrictEqual(p.events, q.events, p.id + ".events");
  for (const side of ["home", "away"]) {
    assert.deepStrictEqual(Object.keys(p[side]), Object.keys(q[side]), `${p.id}.${side} players`);
    for (const k in q[side]) for (const ax of [0, 1]) q[side][k][ax].forEach((v, i) => { close(p[side][k][ax][i], v, 0.0011, `${p.id}.${side}.${k}`); if (v !== null) worst = Math.max(worst, Math.abs(p[side][k][ax][i] - v)); });
  }
  for (const ax of [0, 1]) q.ball[ax].forEach((v, i) => close(p.ball[ax][i], v, 0.0011, p.id + ".ball"));
}
console.log("plays match; worst coordinate difference", worst.toFixed(4));
const sp = path.join(built, "match-stats.json");
if (fs.existsSync(sp)) {
  t = Date.now();
  const mine = I.matchStats(home, away), ref = JSON.parse(fs.readFileSync(sp, "utf8"));
  console.log("stats in", Date.now() - t, "ms");
  for (const side of ["Home", "Away"]) {
    assert.deepStrictEqual(Object.keys(mine[side]), Object.keys(ref[side]), side + " players");
    for (const n in ref[side]) for (const k in ref[side][n]) if (k in mine[side][n]) close(mine[side][n][k], ref[side][n][k], k === "distance_km" ? 0.02 : k === "top_speed_kmh" ? 0.15 : 1, `${side} #${n} ${k}`);
  }
  console.log("stats match");
}
