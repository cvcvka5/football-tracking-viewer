/* Pass options for the player on the ball. Plain script, also loadable from Node.
 *
 * A teammate is an option when he is within maxPass metres, the pass line is clear of defenders
 * (the same rule as the "free player" check) and he is further up the pitch than the ball.
 * score = P(attacking team controls his spot) * metres gained towards the goal.
 * This is a simple rule of thumb to compare passes, not an expected-threat model, and it knows
 * nothing about what happened next. Teammates are indexed like pl.x / pl.y.
 */
(function (root) {
  "use strict";
  const PC = typeof require === "function" && typeof module !== "undefined" ? require("./pitchcontrol.js") : root.PitchControl;

  function score(pl, car, q, atk, prm) {
    const p = prm || PC.PARAMS;
    const gain = pl.x[q] - pl.x[car];            // attackers always play towards +x after the flip
    const c0 = PC.controlAt(pl, pl.x[q], pl.y[q], p), mine = atk === 0 ? c0 : 1 - c0;
    let clear = true;
    for (let o = 0; o < pl.n; o++) {
      if (pl.team[o] === atk) continue;
      if (PC.segDist(pl.x[o], pl.y[o], pl.x[car], pl.y[car], pl.x[q], pl.y[q]) < p.lane) { clear = false; break; }
    }
    return { q, mine, gain, clear, score: clear && gain > 0 ? mine * gain : 0 };
  }

  /* carrier index, attacking team, optional played target index -> { played, best, options } */
  function compare(pl, car, atk, played, prm) {
    const p = prm || PC.PARAMS, options = [];
    for (let q = 0; q < pl.n; q++) {
      if (q === car || pl.team[q] !== atk) continue;
      if (Math.hypot(pl.x[q] - pl.x[car], pl.y[q] - pl.y[car]) > p.maxPass) continue;
      options.push(score(pl, car, q, atk, p));
    }
    options.sort((a, b) => b.score - a.score);
    const best = options.length && options[0].score > 0 ? options[0] : null;
    const pl_ = played == null || played < 0 ? null : (options.find(o => o.q === played) || score(pl, car, played, atk, p));
    return { played: pl_, best, options };
  }

  const api = { score, compare };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PassOptions = api;
})(typeof window !== "undefined" ? window : globalThis);
