/* Model lab drawer: re-scores the pitch-control model on 1,517 real passes (data/model-lab.json, loaded on first open). */
(function () {
  const $ = (id) => document.getElementById(id);
  let passes = null, timer = 0;
  const DEF = { react: 0.7, vmax: 5, sigma: 0.7 };
  function prm() { return Object.assign({}, window.PitchControl.PARAMS, { react: +$("sReact").value }); }
  function rel(r) {
    const cv = $("labRel"), dpr = Math.min(window.devicePixelRatio || 1, 2), w = cv.clientWidth || 360, h = 220;
    cv.width = w * dpr; cv.height = h * dpr; const g = cv.getContext("2d"); g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
    const L = 36, B = 24, T = 10, R = 10, X = (v) => L + v * (w - L - R), Y = (v) => h - B - v * (h - B - T), st = getComputedStyle(document.documentElement);
    g.strokeStyle = "rgba(255,255,255,.4)"; g.fillStyle = "rgba(255,255,255,.6)"; g.font = "11px system-ui,sans-serif";
    g.beginPath(); g.moveTo(L, T); g.lineTo(L, h - B); g.lineTo(w - R, h - B); g.stroke();
    g.setLineDash([4, 3]); g.beginPath(); g.moveTo(X(0), Y(0)); g.lineTo(X(1), Y(1)); g.stroke(); g.setLineDash([]);
    for (const v of [0, .5, 1]) { g.fillText(v, X(v) - 4, h - B + 13); g.fillText(v, 8, Y(v) + 4); }
    g.fillText("predicted", w - R - 52, h - 6); g.fillText("observed", 2, T);
    g.fillStyle = st.getPropertyValue("--a").trim() || "#6aa0ff";
    for (const b of r.reliability) { g.beginPath(); g.arc(X(b.pred), Y(b.obs), 3 + Math.sqrt(b.n) / 5, 0, 7); g.fill(); }
  }
  function run() {
    if (!passes) return;
    const p = prm(); $("oReact").textContent = p.react;
    const r = window.ModelLab.evaluate(window.PitchControl, passes, p), gain = r.baseLogloss - r.logloss;
    $("labTable").innerHTML = `<thead><tr><th>Passes</th><th>Log-loss</th><th>Base rate</th><th>Gain</th><th>Brier</th><th>ROC-AUC</th></tr></thead>
      <tbody><tr><td>${r.n} (${r.intercepted} intercepted)</td><td>${r.logloss.toFixed(4)}</td><td>${r.baseLogloss.toFixed(4)}</td><td>${gain >= 0 ? "+" : ""}${gain.toFixed(4)}</td><td>${r.brier.toFixed(4)}</td><td>${r.auc.toFixed(3)}</td></tr></tbody>`;
    $("labText").textContent = `Log-loss: lower is better; the base rate always predicts the training match's completion rate. Gain above 0 means the model helps. ROC-AUC: 0.5 is a coin flip. The dots should sit on the dashed line if the predictions are calibrated; bigger dots hold more passes. About 14% of passes are intercepted, so a few passes move these numbers a lot, and no setting has been shown to beat the base rate with confidence (docs/model-fit.md).`;
    rel(r);
  }
  async function open() {
    if (!$("lab").open || passes) { run(); return; }
    try { passes = (await (await fetch("data/model-lab.json")).json()).passes; run(); }
    catch (e) { $("labText").textContent = "Could not load the pass data."; }
  }
  document.addEventListener("DOMContentLoaded", () => {
    $("lab").addEventListener("toggle", open);
    for (const id of ["sReact"]) $(id).addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 60); });
    $("labReset").addEventListener("click", () => { $("sReact").value = DEF.react; run(); });
  });
})();
