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

  /* Timeline: Team A's share of the pitch (pitch-control model, one sample every 5 s) over the whole match.
     Dots are the plays; click anywhere to jump to the nearest play in time. */
  let tl = null, tlPlays = [];
  const KCOL = { goal: "#ffd24a", shot: "#ff8a5c", box: "#7be0a8", turnover: "#9aa6c4" };
  function drawTimeline() {
    const cv = $("tl"), cx = cv.getContext("2d"), dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(cv.getBoundingClientRect().width * dpr) || 600, H = Math.round(150 * dpr);
    cv.width = W; cv.height = H;
    const rows = tl.rows, tMax = rows[rows.length - 1][0], pad = 6 * dpr, top = 8 * dpr, bot = H - 22 * dpr;
    const X = (t) => pad + (W - 2 * pad) * t / tMax, Y = (v) => bot - (bot - top) * v;   // share 0..1
    cx.strokeStyle = "rgba(255,255,255,.25)"; cx.lineWidth = dpr; cx.setLineDash([4 * dpr, 4 * dpr]);
    cx.beginPath(); cx.moveTo(pad, Y(.5)); cx.lineTo(W - pad, Y(.5)); cx.stroke(); cx.setLineDash([]);
    // 3-sample moving average so the line reads as a trend
    const sm = rows.map((r, i) => { const w = rows.slice(Math.max(0, i - 6), i + 7); return w.reduce((a, b) => a + b[1], 0) / w.length; });
    cx.strokeStyle = css("--a"); cx.lineWidth = 2 * dpr; cx.beginPath();
    rows.forEach((r, i) => (i ? cx.lineTo(X(r[0]), Y(sm[i])) : cx.moveTo(X(r[0]), Y(sm[i])))); cx.stroke();
    for (const p of tlPlays) { cx.fillStyle = KCOL[p.kind]; cx.beginPath(); cx.arc(X(p.clock), bot + 11 * dpr, (p.kind === "goal" ? 5 : 3) * dpr, 0, 7); cx.fill(); }
    cx.fillStyle = "rgba(255,255,255,.6)"; cx.font = `${11 * dpr}px system-ui,sans-serif`; cx.textAlign = "left";
    cx.fillText("Team A holds more space above the dashed line", pad + 2 * dpr, top + 10 * dpr);
    cv._X = X; cv._dpr = dpr; cv._tMax = tMax;
    const avg = rows.reduce((a, r) => a + r[1], 0) / rows.length;
    $("tlText").textContent = `Line: share of the pitch controlled by Team A, smoothed over about a minute (match average ${(avg * 100).toFixed(0)}%). Dots below: plays (gold goals, orange shots, green box entries, grey balls won). Click to jump to the nearest play.`;
  }
  async function render() {
    if (!mid || !$("matchview").open) return;
    if (mid === "user") {
      for (const id of ["press", "missed", "netStats"]) $(id).innerHTML = "";
      for (const id of ["missedText", "netStatsText"]) $(id).textContent = "";
      $("tlText").textContent = "";
      $("netText").textContent = "The match overview (timeline, passing network, pressing, missed passes) is built by the command-line pipeline, so it is not available for a game loaded in the browser. See the README.";
      for (const id of ["tl", "net"]) { const c = $(id); c.width = 1; c.height = 1; c.style.height = "0"; }
      return;
    }
    try {
      tl = await get("timeline"); tlPlays = (await get("plays")).filter((p) => p.clock != null); drawTimeline();
      const net = await get("network"); drawNet(net);
      const nt = net[team];
      if (nt.graph && nt.nodes[0] && nt.nodes[0].bet != null) {
        const top = nt.nodes.slice(0, 11).sort((a, b) => b.bet - a.bet);
        $("netStats").innerHTML = `<caption>Who the passing runs through (Team ${team === "Home" ? "A" : "B"})</caption>
          <thead><tr><th>Player</th><th>Touches</th><th>Betweenness</th><th>Eigenvector</th><th>Clustering</th></tr></thead><tbody>${top.map((n) => `<tr><th scope="row">#${n.p}</th><td>${n.touches}</td><td>${n.bet.toFixed(2)}</td><td>${n.eig.toFixed(2)}</td><td>${n.clu.toFixed(2)}</td></tr>`).join("")}</tbody>`;
        $("netStatsText").textContent = `Algebraic connectivity ${nt.graph.lambda2} (higher: the passing network is harder to split into two groups; 0 means it is already split), density ${nt.graph.density}. Betweenness: share of shortest passing routes that run through the player. Eigenvector: linked to well-linked players (1 is the highest). Clustering: how often his partners also pass to each other. Computed on the drawn network only.`;
      } else { $("netStats").innerHTML = ""; $("netStatsText").textContent = ""; }
      const p = await get("pressing"), rows = ["Home", "Away"].map((k) => {
        const s = p.teams[k];
        return `<tr><th scope="row">Team ${k === "Home" ? "A" : "B"}</th><td>${s.losses}</td><td>${s.regain_pct}%</td><td>${s.avg_near}</td></tr>`;
      }).join("");
      $("press").innerHTML = `<caption>Counter-pressing: what happens after each lost ball</caption>
        <thead><tr><th></th><th>Balls lost</th><th>Back within ${p.regain_s} s</th><th>Own players within ${p.radius_m} m of the ball, 1 s later</th></tr></thead><tbody>${rows}</tbody>`;
      const m = await get("missed"), nm = (k) => `Team ${k === "Home" ? "A" : "B"}`;
      const tr = m.top.slice(0, 8).map((r) => `<tr${r.play ? ` class="jump" data-play="${r.play}" tabindex="0"` : ""}><td>${nm(r.team)} #${r.from} to #${r.to}</td><td>${Math.floor(r.t / 60)}:${String(Math.floor(r.t % 60)).padStart(2, "0")}</td><td>${r.played.toFixed(1)}</td><td>#${r.bestq}: ${r.best.toFixed(1)}</td></tr>`).join("");
      $("missed").innerHTML = `<caption>Passes where a much better option was open (${m.passes} completed passes checked)</caption>
        <thead><tr><th>Pass</th><th>Time</th><th>Played</th><th>Best open option</th></tr></thead><tbody>${tr}</tbody>`;
      $("missedText").textContent = `Mean threat value of the pass played: Team A ${m.teams.Home.mean_played}, Team B ${m.teams.Away.mean_played}. Mean best open option: ${m.teams.Home.mean_best} and ${m.teams.Away.mean_best}. Safe passes score low by design, so the gap says little about any single pass. Rows with a play open it.`;
    } catch (e) { $("netText").textContent = "Could not load the match overview."; }
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("matchview").addEventListener("toggle", render);
    document.querySelectorAll("[data-net]").forEach((b) => b.addEventListener("click", () => {
      team = b.dataset.net;
      document.querySelectorAll("[data-net]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      render();
    }));
    $("missed").addEventListener("click", (e) => { const r = e.target.closest("[data-play]"); if (r && window.jumpToPlay) window.jumpToPlay(r.dataset.play); });
    $("tl").addEventListener("click", (e) => {
      const cv = $("tl"); if (!tl || !tlPlays.length) return;
      const r = cv.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * cv.width;
      let best = 0, bd = 1e9;
      tlPlays.forEach((p, i) => { const d = Math.abs(cv._X(p.clock) - px); if (d < bd) { bd = d; best = i; } });
      if (window.jumpToPlay) window.jumpToPlay(tlPlays[best].id);
    });
    window.addEventListener("resize", () => { if ($("matchview").open) render(); });
  });
  window.MatchView = { setMatch(id) { mid = id; if (id !== "user") render(); } };
})();
