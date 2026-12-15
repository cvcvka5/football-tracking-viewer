const test = require("node:test"), assert = require("node:assert");
const O = require("../../web/lib/options.js");

// carrier (team 0) at x=50; A is far ahead and open; B is ahead but a defender stands on the line; C is behind him.
const pl = {
  n: 6, team: [0, 0, 0, 0, 1, 1],
  x: [50, 70, 65, 40, 57.5, 100], y: [34, 20, 50, 34, 42, 34],
  vx: [0, 0, 0, 0, 0, 0], vy: [0, 0, 0, 0, 0, 0],
};
test("the open player further up the pitch is the best option", () => {
  const r = O.compare(pl, 0, 0, 2);
  assert.equal(r.best.q, 1);
  assert.ok(r.best.score > 0);
});
test("a blocked lane scores zero", () => {
  const r = O.compare(pl, 0, 0, 2);
  assert.equal(r.played.clear, false);
  assert.equal(r.played.score, 0);
});
test("a backward pass scores zero", () => {
  const r = O.compare(pl, 0, 0, 3);
  assert.ok(r.played.gain < 0);
  assert.equal(r.played.score, 0);
});
test("no option when nobody is ahead and open", () => {
  const p2 = { ...pl, x: [50, 40, 30, 20, 57.5, 100] };
  assert.equal(O.compare(p2, 0, 0, 1).best, null);
});
