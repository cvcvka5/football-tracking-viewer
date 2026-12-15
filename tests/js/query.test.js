const test = require("node:test"), assert = require("node:assert");
const Q = require("../../web/lib/query.js");
const P = (o) => ({ kind: "shot", team: "Home", period: 1, clock: 600, feat: { passes: 4, crosses: 0, counter: false, setpiece: false }, ...o });

test("kinds combine as OR, shots include goals", () => {
  const q = Q.parse("shots");
  assert.ok(q.ok);
  assert.ok(q.pred(P({ kind: "goal" })) && q.pred(P({ kind: "shot" })) && !q.pred(P({ kind: "box" })));
});
test("terms combine as AND", () => {
  const q = Q.parse("goals by team b second half");
  assert.ok(q.ok);
  assert.ok(q.pred(P({ kind: "goal", team: "Away", period: 2 })));
  assert.ok(!q.pred(P({ kind: "goal", team: "Home", period: 2 })));
  assert.ok(!q.pred(P({ kind: "goal", team: "Away", period: 1 })));
});
test("numbers: passes and minutes with symbols or words", () => {
  assert.ok(Q.parse("passes <= 3").pred(P({ feat: { passes: 3, crosses: 0 } })));
  assert.ok(!Q.parse("passes at most 3").pred(P({ feat: { passes: 4, crosses: 0 } })));
  assert.ok(Q.parse("shots after minute 60").pred(P({ clock: 61 * 60 })));
  assert.ok(!Q.parse("shots before minute 60").pred(P({ clock: 61 * 60 })));
});
test("counter attack, set piece and cross use the computed features", () => {
  const f = { passes: 2, crosses: 1, counter: true, setpiece: true };
  assert.ok(Q.parse("counter-attack shots with a cross").pred(P({ feat: f })));
  assert.ok(!Q.parse("set piece").pred(P()));
});
test("unknown words are reported, not guessed", () => {
  const q = Q.parse("goals from long balls");
  assert.equal(q.ok, false);
  assert.deepEqual(q.unknown, ["from", "long", "balls"]);
});
test("an empty query is not a query", () => assert.equal(Q.parse("   ").ok, false));
