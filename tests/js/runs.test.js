const test = require("node:test"), assert = require("node:assert");
const Runs = require("../../web/lib/runs.js");
const dt = 0.08, N = 100;
const mk = (vx, vy) => {
  const x = [], y = [], vxs = [], vys = [];
  let px = 40;
  for (let k = 0; k < N; k++) { x.push(px); y.push(30); vxs.push(vx(k)); vys.push(vy(k)); px += vx(k) * dt; }
  return { x, y, vx: vxs, vy: vys };
};
const far = { x: new Array(N).fill(0), y: new Array(N).fill(0) };   // ball far away
const line = new Array(N).fill(60);

test("a sustained forward sprint is one run, and it is a run in behind when it crosses the line", () => {
  const tr = mk((k) => (k > 10 && k < 50 ? 7 : 1), () => 0);
  const r = Runs.detect(tr, far, line, dt);
  assert.equal(r.length, 1);
  assert.ok(r[0].secs >= 1 && r[0].gain >= 8);
  assert.equal(r[0].behind, tr.x[r[0].k0] <= 60 && tr.x[r[0].k1] > 60);
});
test("a sideways sprint is not a forward run", () => {
  assert.equal(Runs.detect(mk(() => 1, () => 7), far, line, dt).length, 0);
});
test("a short burst is ignored", () => {
  assert.equal(Runs.detect(mk((k) => (k > 10 && k < 16 ? 7 : 1), () => 0), far, line, dt).length, 0);
});
test("running with the ball is a dribble, not a run", () => {
  const tr = mk((k) => (k > 10 && k < 50 ? 7 : 1), () => 0);
  assert.equal(Runs.detect(tr, { x: tr.x, y: tr.y }, line, dt).length, 0);
});
test("a one-frame dip does not split a run", () => {
  const tr = mk((k) => (k > 10 && k < 50 && k !== 30 ? 7 : 1), () => 0);
  assert.equal(Runs.detect(tr, far, line, dt).length, 1);
});
