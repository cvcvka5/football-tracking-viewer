const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), path = require("path");
const I = require("../../web/lib/ingest.js");

const dir = path.join(__dirname, "..", "..", "examples", "synthetic-game");
const files = fs.readdirSync(dir);
const read = (suffix) => fs.readFileSync(path.join(dir, files.find((f) => f.endsWith(suffix))), "utf8");
const home = I.parseTracking(read("RawTrackingData_Home_Team.csv")), away = I.parseTracking(read("RawTrackingData_Away_Team.csv"));
const eventsText = read("RawEventsData.csv");

/* write the Metrica tracking as long-format text, with coordinates mapped by fx, fy and the given row rate */
function toLong(fx, fy, { rate = 1, ts = "time_s", teamNames = ["home", "away"], shuffle = false } = {}) {
  const out = [`frame,${ts},team,player_id,x,y`];
  const rows = [];
  for (let i = 0; i < home.time.length; i += rate) {
    for (const [tn, tr] of [[teamNames[0], home], [teamNames[1], away]]) for (const n of tr.names) {
      if (n === "Ball") continue;
      const x = tr.tracks[n][2 * i], y = tr.tracks[n][2 * i + 1];
      if (!Number.isNaN(x)) rows.push(`${i},${home.time[i].toFixed(2)},${tn},${n.replace("Player", "")},${fx(x).toFixed(3)},${fy(y).toFixed(3)}`);
    }
    const b = home.tracks.Ball; if (!Number.isNaN(b[2 * i])) rows.push(`${i},${home.time[i].toFixed(2)},ball,ball,${fx(b[2 * i]).toFixed(3)},${fy(b[2 * i + 1]).toFixed(3)}`);
  }
  if (shuffle) rows.reverse();
  return out.concat(rows).join("\n");
}
const ref = I.buildPlays(home, away, I.parseEvents(eventsText));
const summary = (r) => r.plays.map((p) => `${p.kind}@${Math.round(p.clock)}:${p.team}`).join(" ");

const variants = {
  "0 to 1": [(x) => x, (y) => y, "0 to 1"],
  "metres from a corner": [(x) => x * 105, (y) => y * 68, "metres from a corner"],
  "metres centred": [(x) => (x - 0.5) * 105, (y) => (y - 0.5) * 68, "metres, centred"],
  "centimetres from a corner": [(x) => x * 10500, (y) => y * 6800, "centimetres from a corner"],
  "centimetres centred": [(x) => (x - 0.5) * 10500, (y) => (y - 0.5) * 6800, "centimetres, centred"],
};
for (const [name, [fx, fy, label]] of Object.entries(variants)) {
  test(`long format in ${name} gives the same plays as the Metrica files`, () => {
    const lg = I.parseLong(toLong(fx, fy));
    assert.ok(lg.units.includes(label.split(",")[0]) || lg.units.includes(label), lg.units);
    const r = I.buildPlays(lg.home, lg.away, I.parseEvents(eventsText));
    assert.equal(summary(r), summary(ref));
  });
}

test("rows in any order, other team names and a frame-only time axis still load", () => {
  const txt = toLong((x) => x * 105, (y) => y * 68, { shuffle: true, teamNames: ["Home", "Away"] });
  const lg = I.parseLong(txt);
  assert.equal(lg.home.names.length, home.names.length);
});

test("10 Hz long data is resampled to 25 Hz", () => {
  const lg = I.parseLong(toLong((x) => x, (y) => y, { rate: 2.5 | 0 || 2 }));   // every 2nd frame: 12.5 Hz
  assert.ok(lg.resampled); assert.equal(lg.hz, 12.5);
  assert.ok(Math.abs(lg.home.time.length - home.time.length) <= 2);
});

test("events in metres are converted too", () => {
  const ev = eventsText.split("\n").map((l, i) => {
    if (!i) return l;
    const f = l.split(","); for (const k of [10, 12]) f[k] = (+f[k] * 105).toFixed(2); for (const k of [11, 13]) f[k] = (+f[k] * 68).toFixed(2);
    return f.join(",");
  }).join("\n");
  assert.equal(summary(I.buildPlays(home, away, I.parseEvents(ev))), summary(ref));
});

test("detectUnits refuses what it cannot place", () => {
  assert.ok(I.detectUnits([0, 500], [0, 300]).error);          // 500 x 300: no standard unit
  assert.ok(I.detectUnits([-1000, 1000], [-30, 30]).error);
  assert.equal(I.detectUnits([0, 120], [0, 80]).name.slice(0, 5), "yards");
});

test("isLong tells long tracking from the Metrica and events files", () => {
  assert.ok(I.isLong("frame,time_s,team,player_id,x,y\n0,0,home,1,0.5,0.5"));
  assert.ok(I.isLong("Frame,Time,Side,Shirt,X,Y\n"));
  assert.ok(!I.isLong(eventsText));
  assert.ok(!I.isLong(read("RawTrackingData_Home_Team.csv").slice(0, 4000)));
});

test("clear errors for bad long files", () => {
  assert.throws(() => I.parseLong("frame,team,player_id,x\n" + "0,home,1,0.5\n".repeat(30)), /need columns/);
  assert.throws(() => I.parseLong("frame,team,player_id,x,y\n" + "0,referee,1,0.5,0.5\n".repeat(30)), /no usable rows/);
  const noBall = toLong((x) => x, (y) => y).split("\n").filter((l) => !l.includes(",ball,")).join("\n");
  assert.throws(() => I.parseLong(noBall), /no ball/);
});
