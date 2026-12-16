const test = require("node:test"), assert = require("node:assert");
const T = require("../../web/lib/threat.js");
const O = require("../../web/lib/options.js");

// 4 x 2 grid, a team attacking right: threat rises towards x = 1
const XT = { nx: 4, ny: 2, xt: [0.01, 0.02, 0.05, 0.2, 0.01, 0.02, 0.05, 0.2] };

test("weights mirror the grid for a team attacking the other way", () => {
  const W = T.weights(XT, 8, 2);
  assert.ok(W.fwd[7] > W.fwd[0]);
  assert.ok(W.back[0] > W.back[7]);
  assert.equal(W.fwd[0], W.back[7]);
});
test("xtAt reads the zone under a point", () => {
  assert.equal(T.xtAt(XT, 100, 10, 105, 68), 0.2);
  assert.equal(T.xtAt(XT, 1, 10, 105, 68), 0.01);
});
test("entropy is 0 for clear dominance and 1 for coin flips", () => {
  assert.ok(T.entropy(new Float32Array(10).fill(1)) < 1e-4);
  assert.ok(Math.abs(T.entropy(new Float32Array(10).fill(0.5)) - 1) < 1e-9);
});
test("threat share is 1 when the attackers own everything and 0 when they own nothing", () => {
  const W = T.weights(XT, 8, 2);
  assert.ok(Math.abs(T.share(new Float32Array(16).fill(1), 0, W) - 1) < 1e-6);
  assert.ok(T.share(new Float32Array(16).fill(1), 1, W) < 1e-6);
});
test("outplayed counts opponents between passer and receiver along x", () => {
  const pl = { n: 4, team: [0, 0, 1, 1], x: [40, 70, 50, 80], y: [30, 30, 30, 30] };
  assert.equal(T.outplayed(pl, 0, 1, 0), 1);
});
test("with an xT function the option score is P(control) times the xT gain", () => {
  const pl = { n: 3, team: [0, 0, 1], x: [30, 90, 60], y: [10, 10, 60], vx: [0, 0, 0], vy: [0, 0, 0] };
  const xt = (x) => (x > 80 ? 0.2 : 0.01);
  const r = O.compare(pl, 0, 0, 1, null, xt);
  assert.ok(r.played.dxt > 0.15);
  assert.ok(r.played.score > 0);
  assert.equal(r.played.out, 1);   // the opponent at x = 60 is gone past
});

test("obso is zero when attackers own nothing and falls with distance from the ball", () => {
  const GX = 4, GY = 2, W = { fwd: new Float32Array(8).fill(0.1), back: new Float32Array(8) };
  const none = T.obso(new Float32Array(8).fill(1), 0 === 0 ? 1 : 0, W, 52, 34, GX, GY, 105, 68, 20);
  assert.equal(none.sum, 0);
  const g = new Float32Array(8).fill(1);
  const near = T.obso(g, 0, W, 90, 34, GX, GY, 105, 68, 20).sum, far = T.obso(g, 0, W, 0, 34, GX, GY, 105, 68, 20).sum;
  assert.ok(near > far);
});
