/* Off-ball forward runs. Plain script, also loadable from Node.
 *
 * A run is a stretch where one attacker moves at least `minSpeed` m/s for at least `minTime` seconds with his
 * velocity within `maxAngle` degrees of straight at goal (+x), and gains at least `minGain` metres. Short dips
 * under the speed (up to `gap` seconds) don't end it. `behind` says whether he started level with or behind
 * the offside line and finished ahead of it, so it is a run in behind. Frames where he was within `carry`
 * metres of the ball are skipped, so a dribble isn't counted as a run.
 */
(function (root) {
  "use strict";
  const OPTS = { minSpeed: 5.0, minTime: 1.0, maxAngle: 45, minGain: 8, gap: 0.3, carry: 3 };

  /* tr: { x, y, vx, vy } arrays per frame; ball: { x, y }; lineX: offside line x per frame; dt seconds per frame. */
  function detect(tr, ball, lineX, dt, prm) {
    const o = Object.assign({}, OPTS, prm), n = tr.x.length, cos = Math.cos(o.maxAngle * Math.PI / 180);
    const ok = (k) => {
      const sp = Math.hypot(tr.vx[k], tr.vy[k]);
      if (sp < o.minSpeed || tr.vx[k] / sp < cos) return false;
      return Math.hypot(tr.x[k] - ball.x[k], tr.y[k] - ball.y[k]) > o.carry;
    };
    const runs = [], gapMax = Math.round(o.gap / dt);
    let k = 0;
    while (k < n) {
      if (!ok(k)) { k++; continue; }
      let a = k, b = k, miss = 0;
      for (let j = k + 1; j < n; j++) {
        if (ok(j)) { b = j; miss = 0; } else if (++miss > gapMax) break;
      }
      const secs = (b - a) * dt, gain = tr.x[b] - tr.x[a];
      if (secs >= o.minTime && gain >= o.minGain) {
        runs.push({ k0: a, k1: b, secs, gain, behind: tr.x[a] <= lineX[a] && tr.x[b] > lineX[b] });
      }
      k = b + 1;
    }
    return runs;
  }

  const api = { OPTS, detect };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Runs = api;
})(typeof window !== "undefined" ? window : globalThis);
