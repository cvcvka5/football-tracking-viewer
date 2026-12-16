/* Expected-threat (xT) helpers and pitch-control entropy. Plain script, also loadable from Node.
 *
 * XT is the grid fitted by pipeline/xt.py: { nx, ny, xt[], g[] } in row-major order, for a team attacking towards
 * x = 1. In the viewer the attacking team of a play always attacks towards x = PW, and the other team towards x = 0.
 */
(function (root) {
  "use strict";

  /* xT sampled on the pitch-control grid, once for a team attacking right (fwd) and once for one attacking left (back) */
  function weights(XT, GX, GY) {
    const fwd = new Float32Array(GX * GY), back = new Float32Array(GX * GY);
    for (let r = 0; r < GY; r++) {
      for (let c = 0; c < GX; c++) {
        const zc = Math.min(XT.nx - 1, Math.floor(((c + 0.5) / GX) * XT.nx));
        const zr = Math.min(XT.ny - 1, Math.floor(((r + 0.5) / GY) * XT.ny));
        fwd[r * GX + c] = XT.xt[zr * XT.nx + zc];
        back[r * GX + c] = XT.xt[zr * XT.nx + (XT.nx - 1 - zc)];
      }
    }
    return { fwd, back };
  }

  /* xT of a spot for a team attacking towards x = PW */
  function xtAt(XT, x, y, PW, PH) {
    const c = Math.max(0, Math.min(XT.nx - 1, Math.floor((x / PW) * XT.nx)));
    const r = Math.max(0, Math.min(XT.ny - 1, Math.floor((y / PH) * XT.ny)));
    return XT.xt[r * XT.nx + c];
  }

  /* Mean binary entropy of the control probabilities, in bits: 0 when every spot clearly belongs to one team,
     1 when every spot is a coin flip. g is the grid of team 0's control probability. */
  function entropy(g) {
    let h = 0;
    for (let i = 0; i < g.length; i++) {
      const p = Math.min(1 - 1e-6, Math.max(1e-6, g[i]));
      h -= p * Math.log2(p) + (1 - p) * Math.log2(1 - p);
    }
    return h / g.length;
  }

  /* The attacking team's share of all the threat on the pitch: sum of control x xT for it, over the same sum for both. */
  function share(g, atk, W) {
    let a = 0, d = 0;
    for (let i = 0; i < g.length; i++) {
      const pa = atk === 0 ? g[i] : 1 - g[i];
      a += pa * W.fwd[i];
      d += (1 - pa) * W.back[i];
    }
    return a / (a + d || 1);
  }

  /* Opponents a pass from car to q goes past, measured along the direction of attack (+x): those standing
     further up the pitch than the passer and not further than the receiver. */
  function outplayed(pl, car, q, atk) {
    let n = 0;
    for (let o = 0; o < pl.n; o++) {
      if (pl.team[o] === atk) continue;
      if (pl.x[o] > pl.x[car] && pl.x[o] <= pl.x[q]) n++;
    }
    return n;
  }

  /* Off-ball scoring opportunity, simplified: for each cell, the attackers' control times the cell's xT times how
     reachable it is from the ball, exp(-distance / tau). Returns the cell values and their sum. Not the published
     OBSO (which uses a fitted transition model and a score model with ball-to-goal terms). */
  function obso(g, atk, W, bx, by, GX, GY, PW, PH, tau) {
    const v = new Float32Array(g.length);
    let sum = 0;
    for (let r = 0; r < GY; r++) {
      const y = (r + 0.5) / GY * PH;
      for (let c = 0; c < GX; c++) {
        const i = r * GX + c, x = (c + 0.5) / GX * PW, pa = atk === 0 ? g[i] : 1 - g[i];
        const o = pa * W.fwd[i] * Math.exp(-Math.hypot(x - bx, y - by) / tau);
        v[i] = o; sum += o;
      }
    }
    return { v, sum };
  }

  const api = { obso, weights, xtAt, entropy, share, outplayed };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Threat = api;
})(typeof window !== "undefined" ? window : globalThis);
