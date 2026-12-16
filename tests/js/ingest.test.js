const test = require("node:test"), assert = require("node:assert");
const I = require("../../web/lib/ingest.js");

/* A tiny game in Metrica's layout: 3 players per team + ball, 25 Hz, 40 s. Home attacks +x in period 1. */
function tracking(team, frames = 1000, ballFrom = 0, holesUntil = 0) {   // ball empty before ballFrom s, and 2 of every 3 sampled frames before holesUntil s
  const names = ["Player1", "Player2", "Player3"];
  const l0 = ",,," + (team + ",,").repeat(3) + ",";
  const l1 = ",,,1,,2,,3,,,";
  const l2 = "Period,Frame,Time [s]," + names.join(",,") + ",,Ball,";
  const rows = [];
  for (let f = 0; f < frames; f++) {
    const t = ((f + 1) / 25).toFixed(2), x = (0.2 + 0.6 * f / frames).toFixed(4);
    const ball = (f + 1) / 25 < ballFrom || ((f >> 1) % 3 !== 0 && (f + 1) / 25 < holesUntil) ? "," : `${x},0.5`;
    rows.push(`1,${f + 1},${t},${x},0.5,${x},0.4,${x},0.6,${ball},`);
  }
  return [l0, l1, l2, ...rows].join("\n");
}
const EV = [
  "Team,Type,Subtype,Period,Start Frame,Start Time [s],End Frame,End Time [s],From,To,Start X,Start Y,End X,End Y",
  "Home,PASS,,1,100,18,110,19,Player1,Player2,0.5,0.5,0.8,0.5",
  "Home,PASS,CROSS,1,200,25,210,26,Player2,Player3,0.8,0.5,0.95,0.5",
  "Home,SHOT,ON TARGET-GOAL,1,300,30,320,30.8,Player3,,0.95,0.5,1.0,0.5",
  "Home,SHOT,OFF TARGET-OUT,1,350,34,360,34.4,Player1,,0.9,0.4,1.0,0.9",
].join("\n");

test("sniff tells the three files apart by content", () => {
  assert.equal(I.sniff(tracking("Home")), "home");
  assert.equal(I.sniff(tracking("Away")), "away");
  assert.equal(I.sniff(EV), "events");
  assert.equal(I.sniff("a,b,c\n1,2,3"), null);
});

test("a small game becomes goal and shot plays with features", () => {
  const h = I.parseTracking(tracking("Home")), a = I.parseTracking(tracking("Away"));
  const { plays } = I.buildPlays(h, a, I.parseEvents(EV));
  assert.deepEqual(plays.map((p) => p.id), ["b01", "g01", "s01"]);   // in match order: box entry at 26 s, goal at 30 s, shot at 34 s
  const g = plays.find((p) => p.id === "g01");
  assert.equal(g.kind, "goal"); assert.equal(g.player, "3"); assert.equal(g.flip, false);
  assert.deepEqual(Object.keys(g.home), ["1", "2", "3"]);
  assert.equal(g.feat.crosses, 1); assert.equal(g.feat.passes, 2);
  assert.equal(g.ball[0].length, g.n); assert.equal(g.at, 16);
  assert.deepEqual(Object.keys(I.indexOf(plays)[0]), ["id", "kind", "team", "period", "clock", "at", "player", "subtype", "label", "feat"]);
});

test("a play whose ball data starts late is cut, not dropped", () => {
  const h = I.parseTracking(tracking("Home", 1000, 24)), a = I.parseTracking(tracking("Away", 1000, 24));
  const { plays, skipped } = I.buildPlays(h, a, I.parseEvents(EV));
  assert.deepEqual(plays.map((p) => p.id), ["g01", "s01"]);   // the box entry at 26 s would keep only 2 s
  const g = plays[0];
  assert.ok(g.at >= 5.9 && g.at <= 6.05, `goal at ${g.at}`);
  assert.ok(Math.abs(g.dur - (g.at + 3)) <= 0.01);
  assert.notEqual(g.ball[0][0], null);
  assert.equal(plays[1].at, 16);   // the shot misses only 6 s of ball, under MAX_BALL_GAPS: not cut
  assert.deepEqual(skipped.map((s) => s.kind), ["box"]);
});

test("clear errors for the wrong layout", () => {
  assert.throws(() => I.parseTracking("a,b\n".repeat(30)), /Metrica/);
  assert.throws(() => I.parseEvents("Team,Type\nHome,PASS"), /missing column/);
  const bad = tracking("Home").replace(/0\.2000/g, "52.5");
  assert.throws(() => I.parseTracking(bad), /Expected 0 to 1/);
  assert.throws(() => I.parseEvents(EV.split("\n").slice(0, 1).concat("Home,RECOVERY,,1,1,1,1,1,Player1,,0.5,0.5,NaN,NaN").join("\n")), /no PASS or SHOT/);
});

test("quoted subtypes with commas still parse", () => {
  const ev = I.parseEvents(EV + '\nHome,SHOT,"OFF, TARGET",1,360,35,365,35.2,Player1,,0.9,0.5,1,0.5');
  assert.equal(ev[ev.length - 1].sub, "OFF, TARGET");
});

test("a play whose ball flickers without one long gap is still skipped", () => {
  const h = I.parseTracking(tracking("Home", 1000, 0, 29)), a = I.parseTracking(tracking("Away", 1000, 0, 29));
  const { plays, skipped } = I.buildPlays(h, a, I.parseEvents(EV));
  assert.deepEqual(plays.map((p) => p.id), ["s01"]);
  assert.deepEqual(skipped.map((s) => s.kind), ["box", "goal"]);
});
