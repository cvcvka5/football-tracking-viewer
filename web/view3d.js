/* 3D view: the same play seen from a camera you can move. Plain canvas with a perspective projection, no WebGL.
   Player positions are the tracking data. Heights are only for drawing: players are shown larger than life and the
   ball stays on the ground, because the data has no ball height. Loaded after app.js, which calls draw3D(). */
let view3D = false, dragged3D = false;
const CAMS = { tactical: { yaw: 0, el: 62, dist: 140, follow: false }, broadcast: { yaw: 0, el: 26, dist: 128, follow: false }, follow: { yaw: 0, el: 34, dist: 60, follow: true } };
let cam = { ...CAMS.tactical }, camName = "tactical";

function draw3D(k, ki) {
  const el = cam.el * Math.PI / 180, ya = cam.yaw * Math.PI / 180, cyw = Math.cos(ya), syw = Math.sin(ya), ce = Math.cos(el), se = Math.sin(el);
  let tx = PW / 2, ty = PH / 2;
  if (cam.follow) { tx = Math.max(10, Math.min(PW - 10, lerp(P.ball.x, k))); ty = lerp(P.ball.y, k); }
  const F = CW * cam.dist / 118;
  const proj = (X, Y, Z) => {
    const x = X - tx, y = Y - ty, rx = x * cyw - y * syw, ry = x * syw + y * cyw, dep = cam.dist + ry * ce - Z * se, sc = F / dep;
    return [CW / 2 + rx * sc, CH / 2 - (Z * ce + ry * se) * sc, sc];
  };
  cx.fillStyle = COL.bg; cx.fillRect(0, 0, CW, CH);
  const quad = (x0, y0, x1, y1, fill) => {
    const a = proj(x0, y0, 0), b = proj(x1, y0, 0), c = proj(x1, y1, 0), d = proj(x0, y1, 0);
    cx.beginPath(); cx.moveTo(a[0], a[1]); cx.lineTo(b[0], b[1]); cx.lineTo(c[0], c[1]); cx.lineTo(d[0], d[1]); cx.closePath(); cx.fillStyle = fill; cx.fill();
  };
  for (let i = 0; i < 10; i++) quad(i * PW / 10, 0, (i + 1) * PW / 10, PH, i % 2 ? COL.turf2 : COL.turf);
  if (showCtrl) {
    const off = ki * GX * GY, cw = PW / GX, ch = PH / GY;
    for (let i = 0; i < GX * GY; i++) {
      const p = P.ctrl[off + i] / 255, gx = i % GX, gy = (i / GX) | 0;
      quad(gx * cw, gy * ch, (gx + 1) * cw + .35, (gy + 1) * ch + .35, `rgba(${249 + (59 - 249) * p | 0},${115 + (130 - 115) * p | 0},${22 + (246 - 22) * p | 0},${(.04 + Math.abs(2 * p - 1) * .42).toFixed(2)})`);
    }
  }
  const sc0 = proj(tx, ty, 0)[2], lw = Math.max(1, sc0 * .18);
  const line = (pts, color, w) => { cx.beginPath(); pts.forEach(([X, Y, Z], i) => { const q = proj(X, Y, Z || 0); i ? cx.lineTo(q[0], q[1]) : cx.moveTo(q[0], q[1]); }); cx.strokeStyle = color; cx.lineWidth = w || lw; cx.stroke(); };
  const rect = (x, y, w, h) => line([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], "rgba(255,255,255,.6)");
  rect(0, 0, PW, PH); line([[PW / 2, 0], [PW / 2, PH]], "rgba(255,255,255,.6)");
  const circ = (cxm, cym, r, a0, a1) => { const pts = []; for (let i = 0; i <= 40; i++) { const a = a0 + (a1 - a0) * i / 40; pts.push([cxm + r * Math.cos(a), cym + r * Math.sin(a)]); } return pts; };
  line(circ(PW / 2, PH / 2, 9.15, 0, 7), "rgba(255,255,255,.6)");
  rect(0, PH / 2 - 20.16, 16.5, 40.32); rect(PW - 16.5, PH / 2 - 20.16, 16.5, 40.32); rect(0, PH / 2 - 9.16, 5.5, 18.32); rect(PW - 5.5, PH / 2 - 9.16, 5.5, 18.32);
  for (const gx of [0, PW]) { const s = gx ? 1 : -1; for (const y of [PH / 2 - 3.66, PH / 2 + 3.66]) line([[gx, y, 0], [gx, y, 2.44]], "#fff", lw * 1.4); line([[gx, PH / 2 - 3.66, 2.44], [gx, PH / 2 + 3.66, 2.44]], "#fff", lw * 1.4); }
  if (showOff) { const o = window.Shape.offside(frameView(ki), P.atk, P.ball.x[ki], PW); line([[o.x, 0], [o.x, PH]], "rgba(248,113,113,.95)", lw * 1.3); }
  // ball trail
  { const m0 = Math.max(0, ki - 30), pts = []; for (let m = m0; m <= ki; m++) pts.push([P.ball.x[m], P.ball.y[m]]); line(pts, "rgba(255,255,255,.45)", lw * .9); }
  // free-for-a-pass rings
  const car = P.carrier[ki], fr = P.freeAt[ki];
  if (showFree && car >= 0 && fr.length) for (const q of fr) { const o = P.ps[q]; line(circ(o.x[ki], o.y[ki], 1.8, 0, 7), "#4ade80", lw * 1.4); }
  // players, far to near
  const items = P.ps.map((p) => { const X = lerp(p.x, k), Y = lerp(p.y, k); return { p, X, Y, g: proj(X, Y, 0) }; }).sort((a, b) => a.g[2] - b.g[2]);
  const H = 2.3, Wd = .95;
  for (const { p, X, Y, g } of items) {
    const top = proj(X, Y, H), sc = g[2], hot = p.team === P.atk && p.num === P.player;
    cx.beginPath(); cx.ellipse(g[0], g[1], .9 * sc, .9 * sc * se * .9, 0, 0, 7); cx.fillStyle = "rgba(0,0,0,.28)"; cx.fill();
    cx.lineCap = "round"; cx.strokeStyle = p.team === 0 ? COL.aFill : COL.b; cx.lineWidth = Wd * sc;
    cx.beginPath(); cx.moveTo(g[0], g[1] - .45 * sc * ce); cx.lineTo(top[0], top[1] + .5 * sc * ce); cx.stroke();
    cx.beginPath(); cx.arc(top[0], top[1] - .1 * sc, .5 * sc, 0, 7); cx.fillStyle = "#f1d3b8"; cx.fill();
    if (hot || (picked && picked.team === p.team && picked.num === p.num)) { cx.strokeStyle = hot ? "#fff" : "#fbbf24"; cx.lineWidth = Math.max(2, .16 * sc); cx.beginPath(); cx.arc(top[0], top[1] - .1 * sc, .62 * sc, 0, 7); cx.stroke(); }
    cx.fillStyle = "#fff"; cx.font = `700 ${Math.max(9 * DPR, Math.round(.95 * sc))}px system-ui,sans-serif`; cx.textAlign = "center"; cx.textBaseline = "bottom";
    cx.fillText(p.num, top[0], top[1] - .75 * sc);
  }
  const b = proj(lerp(P.ball.x, k), lerp(P.ball.y, k), .15);
  cx.beginPath(); cx.arc(b[0], b[1], Math.max(3.5 * DPR, .45 * b[2]), 0, 7); cx.fillStyle = "#fff"; cx.fill(); cx.strokeStyle = "#000"; cx.lineWidth = DPR; cx.stroke();
  goalLabel(); capBar();
}

(function () {
  const btn = $("tView"), cams = $("cams");
  if (!btn) return;
  function setView(on) {
    view3D = on; btn.setAttribute("aria-pressed", String(on)); cams.hidden = !on;
    cv.style.touchAction = on ? "none" : ""; cv.style.cursor = on ? "grab" : "";
    cv.setAttribute("aria-label", on ? "Animated 3D view of the pitch. Drag to turn the camera, scroll to zoom." : "Animated top-down pitch with player positions");
    if (P) draw(true);
  }
  btn.onclick = () => setView(!view3D);
  cams.querySelectorAll("[data-cam]").forEach((b) => b.addEventListener("click", () => {
    camName = b.dataset.cam; cam = { ...CAMS[camName] };
    cams.querySelectorAll("[data-cam]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); if (P) draw(true);
  }));
  let down = null;
  cv.addEventListener("pointerdown", (e) => { if (!view3D) return; down = { x: e.clientX, y: e.clientY, yaw: cam.yaw, el: cam.el }; dragged3D = false; cv.setPointerCapture(e.pointerId); cv.style.cursor = "grabbing"; });
  cv.addEventListener("pointermove", (e) => {
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (Math.abs(dx) + Math.abs(dy) > 5) dragged3D = true;
    if (dragged3D) { cam.yaw = down.yaw - dx * .4; cam.el = Math.max(12, Math.min(88, down.el + dy * .3)); draw(true); }
  });
  const up = () => { down = null; cv.style.cursor = view3D ? "grab" : ""; setTimeout(() => { dragged3D = false; }, 0); };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  cv.addEventListener("wheel", (e) => { if (!view3D) return; e.preventDefault(); cam.dist = Math.max(35, Math.min(200, cam.dist * Math.exp(e.deltaY * .001))); draw(true); }, { passive: false });
  cv.addEventListener("keydown", (e) => { if (!view3D) return; const s = { ArrowLeft: ["yaw", -8], ArrowRight: ["yaw", 8], ArrowUp: ["el", 5], ArrowDown: ["el", -5] }[e.key]; if (s && e.shiftKey) { e.preventDefault(); cam[s[0]] = s[0] === "el" ? Math.max(12, Math.min(88, cam.el + s[1])) : cam.yaw + s[1]; draw(true); } });
})();
