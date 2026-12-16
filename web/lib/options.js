/* Pass options for the player on the ball. Plain script, also loadable from Node.
 *
 * A teammate is an option when he is within maxPass metres, the pass line is clear of defenders
 * (the same rule as the "free player" check) and he is further up the pitch than the ball.
 * score = P(attacking team controls his spot) * metres gained towards the goal. With an xt(x, y) function the score
 * is P(control) * the gain in expected threat (x100) instead. Either way it is a rule of thumb to compare passes,
 * and it knows nothing about what happened next. Teammates are indexed like pl.x / pl.y.
 */
(function (root) {
  "use strict";
  const PC = typeof require === "function" && typeof module !== "undefined" ? require("./pitchcontrol.js") : root.PitchControl;

  function score(pl, car, q, atk, prm, xt) {
    const p = prm || PC.PARAMS;
    const gain = pl.x[q] - pl.x[car];            // attackers always play towards +x after the flip
    const c0 = PC.controlAt(pl, pl.x[q], pl.y[q], p), mine = atk === 0 ? c0 : 1 - c0;
    let clear = true;
    for (let o = 0; o < pl.n; o++) {
      if (pl.team[o] === atk) continue;
      if (PC.segDist(pl.x[o], pl.y[o], pl.x[car], pl.y[car], pl.x[q], pl.y[q]) < p.lane) { clear = false; break; }
    }
    const dxt = xt ? xt(pl.x[q], pl.y[q]) - xt(pl.x[car], pl.y[car]) : null;
    let out = 0;                                  // opponents this pass goes past, along the direction of attack
    for (let o = 0; o < pl.n; o++) if (pl.team[o] !== atk && pl.x[o] > pl.x[car] && pl.x[o] <= pl.x[q]) out++;
    const ok = clear && (xt ? dxt > 0 : gain > 0);
    return { q, mine, gain, clear, dxt, out, score: ok ? (xt ? mine * dxt * 100 : mine * gain) : 0 };
  }

  /* carrier index, attacking team, optional played target index -> { played, best, options } */
  function compare(pl, car, atk, played, prm, xt) {
    const p = prm || PC.PARAMS, options = [];
    for (let q = 0; q < pl.n; q++) {
      if (q === car || pl.team[q] !== atk) continue;
      if (Math.hypot(pl.x[q] - pl.x[car], pl.y[q] - pl.y[car]) > p.maxPass) continue;
      options.push(score(pl, car, q, atk, p, xt));
    }
    options.sort((a, b) => b.score - a.score);
    const best = options.length && options[0].score > 0 ? options[0] : null;
    const pl_ = played == null || played < 0 ? null : (options.find(o => o.q === played) || score(pl, car, played, atk, p, xt));
    return { played: pl_, best, options };
  }

  const api = { score, compare };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PassOptions = api;
})(typeof window !== "undefined" ? window : globalThis);
