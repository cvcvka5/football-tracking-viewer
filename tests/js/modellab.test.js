const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), path = require("path");
const PC = require("../../web/lib/pitchcontrol.js"), ML = require("../../web/lib/modellab.js");

test("auc of a perfect and a reversed ranking", () => {
  assert.equal(ML.auc([0.1, 0.2, 0.8, 0.9], [0, 0, 1, 1]), 1);
  assert.equal(ML.auc([0.9, 0.8, 0.2, 0.1], [0, 0, 1, 1]), 0);
  assert.equal(ML.auc([0.5, 0.5, 0.5, 0.5], [0, 1, 0, 1]), 0.5);
});

test("logistic fit recovers the direction of a clean signal", () => {
  const x = [], y = [];
  for (let i = 0; i < 200; i++) { const v = (i - 100) / 25; x.push(v); y.push(v + Math.sin(i * 7) > 0 ? 1 : 0); }
  const [, b] = ML.fitLogistic(x, y);
  assert.ok(b > 1);
});

const f = path.join(__dirname, "..", "..", "web", "data", "model-lab.json");
test("default parameters on the real passes beat nothing worse than the base rate by a wide margin", { skip: !fs.existsSync(f) }, () => {
  const d = JSON.parse(fs.readFileSync(f, "utf8"));
  assert.equal(d.n, 1517);
  const r = ML.evaluate(PC, d.passes, PC.PARAMS);
  assert.equal(r.intercepted, 218);
  assert.ok(Math.abs(r.logloss - r.baseLogloss) < 0.02, `${r.logloss} vs ${r.baseLogloss}`);
  assert.ok(r.auc > 0.45 && r.auc < 0.75);
});
