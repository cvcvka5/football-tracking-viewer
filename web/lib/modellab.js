/* Model Lab maths: score the pitch-control model against real passes. Plain script, also loadable from Node.
 * passes: the rows of web/data/model-lab.json. For each pass the passing team's control at the target is turned
 * into P(completed) with a two-parameter logistic fit, trained on one match and tested on the other (two folds). */
(function (root) {
  "use strict";
  const clip = (c, e) => Math.min(1 - e, Math.max(e, c));
  const logit = (c) => { c = clip(c, 1e-3); return Math.log(c / (1 - c)); };

  function control(PC, pass, prm) {
    const n = pass.x.length, pl = { n, x: new Float64Array(n), y: new Float64Array(n), vx: new Float64Array(n), vy: new Float64Array(n), team: pass.tm };
    for (let i = 0; i < n; i++) { pl.x[i] = pass.x[i] / 10; pl.y[i] = pass.yy[i] / 10; pl.vx[i] = pass.vx[i] / 10; pl.vy[i] = pass.vy[i] / 10; }
    const c0 = PC.controlAt(pl, pass.t[0], pass.t[1], prm);
    return pass.tp === 0 ? c0 : 1 - c0;
  }

  /* P(y = 1) = sigmoid(a + b x), Newton's method with a small ridge, as in pipeline/fit_model.py */
  function fitLogistic(x, y, iters = 30) {
    let a = 0, b = 0;
    for (let it = 0; it < iters; it++) {
      let g0 = 0, g1 = 0, h00 = 1e-3 + 1e-9, h01 = 0, h11 = 1e-3 + 1e-9;
      for (let i = 0; i < x.length; i++) {
        const p = 1 / (1 + Math.exp(-(a + b * x[i]))), w = p * (1 - p), r = y[i] - p;
        g0 += r; g1 += r * x[i]; h00 += w; h01 += w * x[i]; h11 += w * x[i] * x[i];
      }
      g1 -= 1e-3 * b;
      const det = h00 * h11 - h01 * h01;
      a += (h11 * g0 - h01 * g1) / det; b += (-h01 * g0 + h00 * g1) / det;
    }
    return [a, b];
  }

  function auc(p, y) {
    const idx = p.map((_, i) => i).sort((i, j) => p[i] - p[j]);
    let rank = 0, pos = 0, sum = 0, i = 0;
    while (i < idx.length) {
      let j = i; while (j + 1 < idx.length && p[idx[j + 1]] === p[idx[i]]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) if (y[idx[k]] === 1) { sum += avg; pos++; }
      i = j + 1;
    }
    const neg = idx.length - pos; rank = sum;
    return pos && neg ? (rank - pos * (pos + 1) / 2) / (pos * neg) : NaN;
  }

  function evaluate(PC, passes, prm) {
    const c = passes.map((p) => control(PC, p, prm)), x = c.map(logit), y = passes.map((p) => p.y), m = passes.map((p) => p.m);
    const folds = [...new Set(m)], pr = new Array(passes.length), base = new Array(passes.length);
    for (const f of folds) {
      const tr = [], te = [];
      m.forEach((v, i) => (v === f ? te : tr).push(i));
      const [a, b] = fitLogistic(tr.map((i) => x[i]), tr.map((i) => y[i]));
      const br = tr.reduce((s, i) => s + y[i], 0) / tr.length;
      for (const i of te) { pr[i] = 1 / (1 + Math.exp(-(a + b * x[i]))); base[i] = br; }
    }
    const ll = (p) => passes.reduce((s, _, i) => { const q = clip(p[i], 1e-6); return s - (y[i] ? Math.log(q) : Math.log(1 - q)); }, 0) / passes.length;
    const brier = pr.reduce((s, p, i) => s + (p - y[i]) ** 2, 0) / pr.length;
    const bins = Array.from({ length: 5 }, () => ({ n: 0, p: 0, y: 0 }));
    const lo = Math.min(...pr), hi = Math.max(...pr);
    pr.forEach((p, i) => { const b = bins[Math.min(4, Math.floor((p - lo) / (hi - lo + 1e-9) * 5))]; b.n++; b.p += p; b.y += y[i]; });
    return { n: passes.length, logloss: ll(pr), baseLogloss: ll(base), brier, auc: auc(pr, y),
             reliability: bins.filter((b) => b.n).map((b) => ({ n: b.n, pred: b.p / b.n, obs: b.y / b.n })),
             intercepted: y.filter((v) => !v).length };
  }

  const api = { control, fitLogistic, auc, evaluate };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ModelLab = api;
})(typeof window !== "undefined" ? window : globalThis);
