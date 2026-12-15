/* Pitch-control model and "free player" check. Plain script, also loadable from Node.
 *
 * Model (a simplification of Spearman's time-to-intercept idea):
 *   - A player keeps running for `react` seconds before reacting, so his start point is
 *     his position plus velocity * react.
 *   - From there he runs straight to the point at `vmax` m/s: tti = react + distance / vmax.
 *   - Each team's arrival time at a point is its fastest player's tti.
 *   - P(team 0 controls the point) = logistic((t1 - t0) / sigma).
 * By default the ball is ignored. With mode "ball" the ball takes dist / vball seconds to reach the point and
 * each team then gains control at a rate that depends on how early it arrives (closer to Spearman 2017).
 * pipeline/pitch_control.py is a NumPy twin that the tests compare against.
 * docs/model-fit.md says how well either variant predicts real passes (not clearly better than a base rate).
 */
(function (root) {
  "use strict";
  const PARAMS = { react: 0.7, vmax: 5.0, sigma: 0.7, lam: 4.3, vball: 15.0, lane: 2.5, openAt: 0.6, carrier: 3.0, maxPass: 35 };

  const DT = 0.1, STEPS = 40;
  const sig = (v) => 1 / (1 + Math.exp(-v));

  /* P(team 0) when the ball reaches the point after tb seconds and the teams arrive at t0 and t1. */
  function ballControl(t0, t1, tb, p) {
    let p0 = 0, p1 = 0;
    for (let i = 0; i < STEPS; i++) {
      const t = tb + i * DT, rest = 1 - p0 - p1;
      p0 += rest * sig((t - t0) / p.sigma) * p.lam * DT;
      p1 += rest * sig((t - t1) / p.sigma) * p.lam * DT;
    }
    const s = p0 + p1;
    return s > 1e-12 ? p0 / s : 0.5;
  }

  /* players: { n, x, y, vx, vy, team } as arrays. Fills out[gy * gx_n + gx] with P(team 0). */
  function controlGrid(pl, GX, GY, PW, PH, out, prm, ball) {
    const p = prm || PARAMS, n = pl.n, cw = PW / GX, ch = PH / GY;
    const sx = new Float64Array(n), sy = new Float64Array(n);
    for (let q = 0; q < n; q++) {
      sx[q] = pl.x[q] + pl.vx[q] * p.react;
      sy[q] = pl.y[q] + pl.vy[q] * p.react;
    }
    const inv = 1 / p.vmax;
    for (let gy = 0; gy < GY; gy++) {
      const cy = (gy + 0.5) * ch;
      for (let gx = 0; gx < GX; gx++) {
        const cx = (gx + 0.5) * cw;
        let d0 = 1e9, d1 = 1e9;
        for (let q = 0; q < n; q++) {
          const dx = sx[q] - cx, dy = sy[q] - cy, d = dx * dx + dy * dy;
          if (pl.team[q] === 0) { if (d < d0) d0 = d; } else if (d < d1) d1 = d;
        }
        const t0 = Math.sqrt(d0) * inv, t1 = Math.sqrt(d1) * inv;
        if (ball) {
          const tb = Math.hypot(cx - ball[0], cy - ball[1]) / p.vball;
          out[gy * GX + gx] = ballControl(t0, t1, tb, p);
        } else out[gy * GX + gx] = sig((t1 - t0) / p.sigma);
      }
    }
    return out;
  }

  /* P(team 0) at a single point. */
  function controlAt(pl, x, y, prm) {
    const p = prm || PARAMS;
    let d0 = 1e9, d1 = 1e9;
    for (let q = 0; q < pl.n; q++) {
      const dx = pl.x[q] + pl.vx[q] * p.react - x, dy = pl.y[q] + pl.vy[q] * p.react - y, d = dx * dx + dy * dy;
      if (pl.team[q] === 0) { if (d < d0) d0 = d; } else if (d < d1) d1 = d;
    }
    return 1 / (1 + Math.exp(-(Math.sqrt(d1) - Math.sqrt(d0)) / p.vmax / p.sigma));
  }

  /* Mean P(team 0) over the pitch, and mean P(attacking team) inside the attacked penalty box
     (the box at x >= PW - 16.5, the scoring team attacks to the right). */
  function summarise(grid, GX, GY, PW, PH, atk) {
    const cw = PW / GX, ch = PH / GY;
    let all = 0, box = 0, nb = 0;
    for (let gy = 0; gy < GY; gy++) {
      const inY = Math.abs((gy + 0.5) * ch - PH / 2) <= 20.16;
      for (let gx = 0; gx < GX; gx++) {
        const v = grid[gy * GX + gx];
        all += v;
        if (inY && (gx + 0.5) * cw >= PW - 16.5) { box += atk === 0 ? v : 1 - v; nb++; }
      }
    }
    return { share: all / (GX * GY), box: nb ? box / nb : 0 };
  }

  function segDist(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
    let u = l2 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    return Math.hypot(px - (ax + u * vx), py - (ay + u * vy));
  }

  /* Who has the ball, and which teammates could receive a pass right now.
     The carrier is the attacking player nearest the ball, if within `carrier` metres.
     A teammate is free when his team controls the point he stands on with probability >= openAt
     no defender is within `lane` metres of the straight pass line to him, and he is within `maxPass` metres. */
  function freePlayers(pl, bx, by, atk, prm) {
    const p = prm || PARAMS;
    let car = -1, best = p.carrier;
    for (let q = 0; q < pl.n; q++) {
      if (pl.team[q] !== atk) continue;
      const d = Math.hypot(pl.x[q] - bx, pl.y[q] - by);
      if (d < best) { best = d; car = q; }
    }
    const free = [];
    if (car < 0) return { carrier: -1, free };
    for (let q = 0; q < pl.n; q++) {
      if (q === car || pl.team[q] !== atk) continue;
      if (Math.hypot(pl.x[q] - pl.x[car], pl.y[q] - pl.y[car]) > p.maxPass) continue;
      const c0 = controlAt(pl, pl.x[q], pl.y[q], p), mine = atk === 0 ? c0 : 1 - c0;
      if (mine < p.openAt) continue;
      let clear = true;
      for (let o = 0; o < pl.n; o++) {
        if (pl.team[o] === atk) continue;
        if (segDist(pl.x[o], pl.y[o], pl.x[car], pl.y[car], pl.x[q], pl.y[q]) < p.lane) { clear = false; break; }
      }
      if (clear) free.push(q);
    }
    return { carrier: car, free };
  }

  const api = { PARAMS, ballControl, controlGrid, controlAt, summarise, freePlayers, segDist };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PitchControl = api;
})(typeof window !== "undefined" ? window : globalThis);
