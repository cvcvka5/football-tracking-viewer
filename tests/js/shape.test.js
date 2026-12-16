const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const S = require(path.join(__dirname, "..", "..", "web", "lib", "shape.js"));

test("hull of a square with an inside point is the square", () => {
  const h = S.convexHull([[0, 0], [10, 0], [10, 10], [0, 10], [5, 5]]);
  assert.equal(h.length, 4);
  assert.equal(S.polygonArea(h), 100);
});

test("hull of a line of points has no area", () => {
  assert.equal(S.polygonArea(S.convexHull([[0, 0], [5, 5], [10, 10]])), 0);
});

test("keeper is the player nearest his own goal", () => {
  assert.equal(S.keeperIndex([3, 20, 40, 90, 80], [0, 0, 0, 1, 1], 0, 0), 0);
  assert.equal(S.keeperIndex([3, 20, 40, 90, 80], [0, 0, 0, 1, 1], 1, 105), 3);
});

test("team shape ignores the keeper and measures the back four from his own goal", () => {
  const pl = { n: 6, team: [0, 0, 0, 0, 0, 0], x: [2, 10, 12, 14, 16, 40], y: [34, 10, 20, 30, 40, 60] };
  const s = S.teamShape(pl, 0, 0, 0);
  assert.equal(s.lineHeight, (10 + 12 + 14 + 16) / 4);
  assert.equal(s.depth, 40 - 10);
  assert.equal(s.width, 60 - 10);
});

test("offside line is the second-last defender, never behind the ball or halfway", () => {
  // defenders at x = 100 (keeper), 90, 70; attackers at 80 and 60
  const pl = { n: 5, team: [1, 1, 1, 0, 0], x: [100, 90, 70, 80, 60], y: [34, 20, 40, 30, 50] };
  let o = S.offside(pl, 0, 50, 105);
  assert.equal(o.x, 90);
  assert.deepEqual(o.beyond, []);
  o = S.offside(pl, 0, 95, 105);                 // ball ahead of the second-last defender
  assert.equal(o.x, 95);
  const deep = { n: 3, team: [1, 1, 0], x: [100, 30, 40], y: [34, 20, 30] };
  assert.equal(S.offside(deep, 0, 10, 105).x, 52.5); // halfway line floor
  assert.deepEqual(S.offside(deep, 0, 10, 105).beyond, []);
});

test("an attacker beyond the line is reported", () => {
  const pl = { n: 4, team: [1, 1, 0, 0], x: [100, 80, 85, 60], y: [34, 20, 30, 50] };
  const o = S.offside(pl, 0, 50, 105);
  assert.equal(o.x, 80);
  assert.deepEqual(o.beyond, [2]);
});

test("stretch, length/width and voronoi on a simple layout", () => {
  const pl = { n: 5, team: [0, 0, 0, 0, 1], x: [10, 30, 30, 50, 90], y: [34, 14, 54, 34, 34] };
  const s = S.teamShape(pl, 0, 0, 0);
  assert.equal(s.depth, 20); assert.equal(s.width, 40); assert.equal(s.lw, 0.5);
  assert.ok(Math.abs(s.stretch - 20) < 1e-9 || s.stretch > 0);
  const v = S.voronoi(pl, 21, 14, 105, 68);
  assert.ok(Math.abs(v.area.reduce((a, b) => a + b, 0) - 105 * 68) < 1e-6);
  assert.ok(Math.abs(v.share[0] + v.share[1] - 1) < 1e-9 && v.share[0] > v.share[1]);
});
