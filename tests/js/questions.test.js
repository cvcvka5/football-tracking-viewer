const test = require("node:test"), assert = require("node:assert");
const Q = require("../../web/lib/questions.js");
const stats = { Home: { 7: { distance_km: 10.1, top_speed_kmh: 30, sprints: 9, kj_per_kg: 40, hmld_m: 900, half: { 1: { distance_km: 4.9 }, 2: { distance_km: 5.2 } } },
                       9: { distance_km: 9.0, top_speed_kmh: 33, sprints: 12, kj_per_kg: 38, hmld_m: 1000, half: { 1: { distance_km: 4.8 }, 2: { distance_km: 4.2 } } } },
                Away: { 3: { distance_km: 9.5, top_speed_kmh: 29, sprints: 3, kj_per_kg: 35, hmld_m: 500, half: { 1: { distance_km: 5.0 }, 2: { distance_km: 4.5 } } } } };

test("who ran the most in the second half ranks per-half distance", () => {
  const a = Q.answer("Who ran the most in the second half?", { stats });
  assert.ok(a.ok); assert.equal(a.rows[0].label, "Team A #7"); assert.equal(a.rows[0].value, "5.2 km");
});
test("whole match, team filter and ascending order", () => {
  const a = Q.answer("who ran the least team a", { stats });
  assert.equal(a.rows[0].label, "Team A #9");
  assert.ok(!a.rows.some((r) => r.label.startsWith("Team B")));
});
test("fastest and sprints", () => {
  assert.equal(Q.answer("fastest player", { stats }).rows[0].label, "Team A #9");
  assert.equal(Q.answer("most sprints", { stats }).rows[0].value, "12");
});
test("missing per-half data is said, not invented", () => {
  const a = Q.answer("who ran the most in the first half", { stats: { Home: { 1: { distance_km: 5 } }, Away: {} } });
  assert.equal(a.ok, false); assert.match(a.title, /per-half/);
});
test("missed passes carry the play to open", () => {
  const a = Q.answer("biggest missed passes", { missed: { top: [{ team: "Home", period: 1, from: "6", to: "4", t: 446.4, played: 0, best: 4.7, bestq: "10", play: "t03" }] } });
  assert.equal(a.rows[0].play, "t03"); assert.match(a.rows[0].label, /7:26/);
});
test("unknown questions are refused with help", () => {
  const a = Q.answer("who is the best looking", { stats });
  assert.equal(a.ok, false); assert.match(a.note, /Try/);
});
test("question detection", () => {
  assert.ok(Q.looksLikeQuestion("who ran the most")); assert.ok(!Q.looksLikeQuestion("goals by team a"));
});
