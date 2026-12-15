// Compares web/lib/pitchcontrol.js with the NumPy twin and checks the free-player rules.
// Usage: node tests/js/check_model.js fixture.json   (prints "ok" or throws)
const fs = require("fs");
const path = require("path");
const PC = require(path.join(__dirname, "..", "..", "web", "lib", "pitchcontrol.js"));

const fx = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const pl = { n: fx.x.length, x: fx.x, y: fx.y, vx: fx.vx, vy: fx.vy, team: fx.team };
const out = new Float32Array(fx.gx * fx.gy);
PC.controlGrid(pl, fx.gx, fx.gy, 105, 68, out);
let worst = 0;
for (let i = 0; i < out.length; i++) worst = Math.max(worst, Math.abs(out[i] - fx.grid[i]));
if (worst > 1e-5) throw new Error("grid differs from the Python twin by " + worst);

if (fx.ballGrid) {
  const bout = new Float32Array(fx.gx * fx.gy);
  PC.controlGrid(pl, fx.gx, fx.gy, 105, 68, bout, null, fx.ball);
  let bw = 0;
  for (let i = 0; i < bout.length; i++) bw = Math.max(bw, Math.abs(bout[i] - fx.ballGrid[i]));
  if (bw > 1e-5) throw new Error("ball-aware grid differs from the Python twin by " + bw);
}

const sum = PC.summarise(out, fx.gx, fx.gy, 105, 68, 0);
if (Math.abs(sum.box - fx.box0) > 1e-5) throw new Error("box control differs: " + sum.box + " vs " + fx.box0);

// free players: a carrier at (50,34), a teammate 20 m ahead.
const mk = (defX, defY) => ({
  n: 4, team: [0, 0, 1, 1], x: [50, 70, defX, 10], y: [34, 34, defY, 5], vx: [0, 0, 0, 0], vy: [0, 0, 0, 0],
});
let r = PC.freePlayers(mk(60, 34), 50.5, 34, 0);        // defender on the pass line: blocked
if (r.carrier !== 0 || r.free.length !== 0) throw new Error("blocked lane should not be free: " + JSON.stringify(r));
r = PC.freePlayers(mk(60, 45), 50.5, 34, 0);            // defender 11 m off the line: free
if (r.carrier !== 0 || r.free.join() !== "1") throw new Error("clear lane should be free: " + JSON.stringify(r));
r = PC.freePlayers(mk(60, 45), 80, 10, 0);              // ball far from every attacker: nobody carries it
if (r.carrier !== -1 || r.free.length) throw new Error("no carrier expected");
r = PC.freePlayers({ n: 3, team: [0, 0, 1], x: [10, 60, 30], y: [34, 34, 60], vx: [0, 0, 0], vy: [0, 0, 0] }, 10.5, 34, 0); // 50 m away
if (r.carrier !== 0 || r.free.length) throw new Error("a 50 m pass should not count as free: " + JSON.stringify(r));
if (PC.segDist(5, 5, 0, 0, 10, 0) !== 5) throw new Error("segDist broken");
console.log("ok", worst.toExponential(2));
