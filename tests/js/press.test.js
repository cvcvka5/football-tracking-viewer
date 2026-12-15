const test = require("node:test"), assert = require("node:assert");
const Press = require("../../web/lib/press.js");
const pl = { n: 4, team: [0, 1, 1, 1], x: [50, 53, 57, 80], y: [34, 34, 34, 34] };
test("counts only the named team inside the radius", () => {
  assert.equal(Press.near(pl, 50, 34, 1, 8).count, 2);
  assert.equal(Press.near(pl, 50, 34, 0, 8).count, 1);
});
test("radius is inclusive and nearest is reported", () => {
  assert.equal(Press.near(pl, 50, 34, 1, 7).count, 2);
  assert.equal(Press.near(pl, 50, 34, 1, 6).count, 1);
  assert.equal(Press.near(pl, 50, 34, 1, 7).nearest, 3);
});
test("no players of that team gives null nearest", () => {
  assert.equal(Press.near({ n: 1, team: [0], x: [1], y: [1] }, 0, 0, 1, 8).nearest, null);
});
