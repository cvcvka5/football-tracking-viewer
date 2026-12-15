/* Match overview: passing network and pressing table. Loaded after app.js; app.js calls MatchView.setMatch(id). */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  let mid = null, data = {}, team = "Home";

  async function get(name) {
    const key = mid + "/" + name;
    if (data[key]) return data[key];
    const r = await fetch(`data/${mid}/${name}.json`);
    if (!r.ok) throw new Error(r.status);
    return (data[key] = await r.json());
  }

  function drawNet(net) {
    const cv = $("net"), cx = cv.getContext("2d"), dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(cv.getBoundingClientRect().width * dpr) || 600, H = Math.round(W * 68 / 105);
    cv.width = W; cv.height = H; cv.style.height = H / dpr + "px";
    cx.fillStyle = css("--turf"); cx.fillRect(0, 0, W, H);
    cx.strokeStyle = "rgba(255,255,255,.45)"; cx.lineWidth = dpr;
    cx.strokeRect(dpr, dpr, W - 2 * dpr, H - 2 * dpr);
    cx.beginPath(); cx.moveTo(W / 2, 0); cx.lineTo(W / 2, H); cx.stroke();
    cx.beginPath(); cx.arc(W / 2, H / 2, H * 0.135, 0, 7); cx.stroke();
    const box = (x0, x1) => { cx.strokeRect(x0, H * (1 - 40.32 / 68) / 2, x1 - x0, H * 40.32 / 68); };
    box(0, W * 16.5 / 105); box(W * (1 - 16.5 / 105), W);
    const t = net[team], A = team === "Home", col = A ? css("--a") : css("--b");
    const pos = {};
    for (const n of t.nodes) pos[n.p] = [n.x * W, n.y * H];
    const maxE = Math.max(1, ...t.edges.map((e) => e.n)), maxT = Math.max(1, ...t.nodes.map((n) => n.touches));
    cx.strokeStyle = A ? "rgba(122,162,255,.8)" : "rgba(255,160,70,.8)";
    for (const e of t.edges) {
      cx.lineWidth = dpr * (1 + 6 * e.n / maxE);
      cx.beginPath(); cx.moveTo(...pos[e.a]); cx.lineTo(...pos[e.b]); cx.stroke();
    }
    cx.font = `700 ${Math.round(11 * dpr)}px system-ui,sans-serif`; cx.textAlign = "center"; cx.textBaseline = "middle";
    for (const n of t.nodes) {
      const r = dpr * (8 + 8 * n.touches / maxT), [x, y] = pos[n.p];
      cx.beginPath();
      if (A) cx.arc(x, y, r, 0, 7); else cx.roundRect(x - r, y - r, 2 * r, 2 * r, r * 0.3);
      cx.fillStyle = col; cx.fill(); cx.lineWidth = 1.5 * dpr; cx.strokeStyle = css("--bg"); cx.stroke();
      cx.fillStyle = A ? "#fff" : css("--on-b"); cx.fillText(n.p, x, y + 0.5 * dpr);
    }
    const top = t.edges[0];
    $("netText").textContent = `Team ${A ? "A" : "B"}: ${t.passes} passes with a named receiver. Line width is the number of passes between two players (at least 3 shown), circle size is touches, positions are averages with the team attacking to the right.`
      + (top ? ` Busiest pair: #${top.a} and #${top.b}, ${top.n} passes.` : "");
  }

  async function render() {
    if (!mid || !$("matchview").open) return;
    try {
      drawNet(await get("network"));
      const p = await get("pressing"), rows = ["Home", "Away"].map((k) => {
        const s = p.teams[k];
        return `<tr><th scope="row">Team ${k === "Home" ? "A" : "B"}</th><td>${s.losses}</td><td>${s.regain_pct}%</td><td>${s.avg_near}</td></tr>`;
      }).join("");
      $("press").innerHTML = `<caption>Counter-pressing: what happens after each lost ball</caption>
        <thead><tr><th></th><th>Balls lost</th><th>Back within ${p.regain_s} s</th><th>Own players within ${p.radius_m} m of the ball, 1 s later</th></tr></thead><tbody>${rows}</tbody>`;
    } catch (e) { $("netText").textContent = "Could not load the match overview."; }
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("matchview").addEventListener("toggle", render);
    document.querySelectorAll("[data-net]").forEach((b) => b.addEventListener("click", () => {
      team = b.dataset.net;
      document.querySelectorAll("[data-net]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      render();
    }));
    window.addEventListener("resize", () => { if ($("matchview").open) render(); });
  });
  window.MatchView = { setMatch(id) { mid = id; render(); } };
})();
