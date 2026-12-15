/* How many players are close to a point (normally the ball). Plain script, also loadable from Node. */
(function (root) {
  "use strict";
  /* pl: { n, x, y, team } arrays. Returns { count, nearest } for the players of `team` within `radius` of (bx, by). */
  function near(pl, bx, by, team, radius) {
    let count = 0, nearest = Infinity;
    for (let q = 0; q < pl.n; q++) {
      if (pl.team[q] !== team) continue;
      const d = Math.hypot(pl.x[q] - bx, pl.y[q] - by);
      if (d < nearest) nearest = d;
      if (d <= radius) count++;
    }
    return { count, nearest: nearest === Infinity ? null : nearest };
  }
  const api = { RADIUS: 8, near };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Press = api;
})(typeof window !== "undefined" ? window : globalThis);
