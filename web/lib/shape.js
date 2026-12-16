/* Team-shape numbers and the offside line. Plain script, also loadable from Node.
 * Coordinates are metres on a 105 x 68 pitch. After the page flips each play, the scoring (attacking)
 * team attacks towards x = 105 and defends x = 0. */
(function (root) {
  "use strict";

  /* Convex hull of [x, y] points (Andrew's monotone chain), counter-clockwise, no repeated end point. */
  function convexHull(pts) {
    const p = pts.map(a => [a[0], a[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (p.length < 3) return p;
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
    lo.pop(); hi.pop();
    return lo.concat(hi);
  }

  function polygonArea(h) {
    let a = 0;
    for (let i = 0; i < h.length; i++) { const j = (i + 1) % h.length; a += h[i][0] * h[j][1] - h[j][0] * h[i][1]; }
    return Math.abs(a) / 2;
  }

  /* Index of a team's keeper: the player whose average x is nearest his own goal.
     meanX[q] is player q's mean x over the play, team[q] his team, ownGoalX(team) the x of his goal line. */
  function keeperIndex(meanX, team, t, ownGoalX) {
    let best = -1, bd = Infinity;
    for (let q = 0; q < meanX.length; q++) {
      if (team[q] !== t) continue;
      const d = Math.abs(meanX[q] - ownGoalX);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }

  /* Shape of one team's ten outfield players at one moment.
     lineHeight is the mean distance from his own goal line of his four deepest outfield players. */
  function teamShape(pl, t, keeper, ownGoalX) {
    const pts = [], dist = [];
    for (let q = 0; q < pl.n; q++) {
      if (pl.team[q] !== t || q === keeper) continue;
      pts.push([pl.x[q], pl.y[q]]);
      dist.push(Math.abs(pl.x[q] - ownGoalX));
    }
    if (!pts.length) return { hull: [], area: 0, width: 0, depth: 0, lineHeight: 0, stretch: 0, lw: 0 };
    dist.sort((a, b) => a - b);
    const back = dist.slice(0, 4), xs = pts.map(a => a[0]), ys = pts.map(a => a[1]);
    const hull = convexHull(pts);
    const cx = xs.reduce((a, b) => a + b, 0) / xs.length, cy = ys.reduce((a, b) => a + b, 0) / ys.length;
    const width = Math.max(...ys) - Math.min(...ys), depth = Math.max(...xs) - Math.min(...xs);
    return {
      hull, area: polygonArea(hull),
      stretch: pts.reduce((a, q) => a + Math.hypot(q[0] - cx, q[1] - cy), 0) / pts.length,   /* mean distance of the outfield players from their centroid */
      lw: width > 0 ? depth / width : 0,                                                   /* length (towards goal) over width */
      width: Math.max(...ys) - Math.min(...ys), depth: Math.max(...xs) - Math.min(...xs),
      lineHeight: back.reduce((a, b) => a + b, 0) / back.length,
    };
  }

  /* Offside line for the attacking team (attacks towards x = pw): the second-last defender,
     but never behind the ball or the halfway line. Attackers beyond it are in an offside position.
     This is geometry on 12.5 Hz tracking, not a refereeing decision. */
  function offside(pl, atk, ballX, pw) {
    const dx = [];
    for (let q = 0; q < pl.n; q++) if (pl.team[q] !== atk) dx.push(pl.x[q]);
    dx.sort((a, b) => b - a);
    const second = dx.length > 1 ? dx[1] : (dx[0] || 0);
    const x = Math.max(second, ballX, pw / 2);
    const beyond = [];
    for (let q = 0; q < pl.n; q++) if (pl.team[q] === atk && pl.x[q] > x) beyond.push(q);
    return { x, beyond };
  }

  /* Voronoi cells on a gx x gy grid: every cell goes to the nearest player. Returns the owner index per cell,
     each player's area in square metres, and each team's share of the pitch. A grid approximation, not exact polygons. */
  function voronoi(pl, gx, gy, pw, ph) {
    const owner = new Int16Array(gx * gy), area = new Float64Array(pl.n), cell = pw * ph / (gx * gy), teams = [0, 0];
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) {
      const x = (i + .5) / gx * pw, y = (j + .5) / gy * ph;
      let b = -1, bd = Infinity;
      for (let q = 0; q < pl.n; q++) { const d = (pl.x[q] - x) ** 2 + (pl.y[q] - y) ** 2; if (d < bd) { bd = d; b = q; } }
      owner[j * gx + i] = b;
      if (b >= 0) { area[b] += cell; teams[pl.team[b]] += 1; }
    }
    const tot = teams[0] + teams[1] || 1;
    return { owner, area, share: [teams[0] / tot, teams[1] / tot] };
  }

  const api = { voronoi, convexHull, polygonArea, keeperIndex, teamShape, offside };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Shape = api;
})(typeof window !== "undefined" ? window : globalThis);
