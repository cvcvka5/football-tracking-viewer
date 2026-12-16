/* Read a game in Metrica's open-data CSV layout and cut it into plays, in the browser.
 *
 * This is a port of pipeline/build_plays.py and pipeline/match_stats.py. It gives the same plays as the
 * Python pipeline (tests/test_ingest.py compares the two), so a game you load here behaves like the built-in ones.
 * Plain script: loads in a page, in a Web Worker (importScripts) or from Node (module.exports).
 *
 * Input: three texts.
 *   tracking, home:  <name>_RawTrackingData_Home_Team.csv
 *   tracking, away:  <name>_RawTrackingData_Away_Team.csv
 *   events:          <name>_RawEventsData.csv
 * Coordinates are 0..1 across the pitch, 25 frames per second.
 *
 * A second input shape is accepted for tracking: one long CSV with a row per player per frame
 * (frame or time_s, team = home/away/ball, player_id, x, y), see parseLong. Units (0..1, metres, yards, centimetres)
 * are detected from the range. The events file stays in Metrica's layout, but its coordinates may be in the same units.
 */
(function (root) {
  "use strict";
  const PRE_S = 16, POST_S = 3, STEP = 2, MAX_BALL_GAPS = 100, MIN_PRE_S = 5, BALL_GAP_S = 1;
  const BOX_X = 16.5 / 105, BOX_HALF_Y = 20.16 / 68, ATTACK_THIRD = 0.4, BOX_GAP_S = 20, TURN_GAP_S = 15;
  const KINDS = { goal: "g", shot: "s", box: "b", turnover: "t" };
  const LABELS = { goal: "GOAL", shot: "SHOT", box: "BOX ENTRY", turnover: "BALL WON" };
  const INDEX_KEYS = ["id", "kind", "team", "period", "clock", "at", "player", "subtype", "label", "feat"];
  const PW = 105, PH = 68, HZ = 25;

  class IngestError extends Error {}
  const fail = (m) => { throw new IngestError(m); };

  /* ---------- text helpers ---------- */
  const NA = new Set(["", "nan", "na", "n/a", "null", "none"]);
  const isNA = (s) => NA.has(String(s).trim().toLowerCase());
  const num = (s) => (isNA(s) ? NaN : Number(s));
  const round = (v, d) => { const k = 10 ** d; return Math.round(v * k) / k; };
  const clean = (v) => (Number.isNaN(v) ? null : round(v, 3));
  const shirt = (v) => (v == null || isNA(v) ? "" : String(v).replace(/Player/g, "").trim());

  /* One CSV line to fields. Handles double quotes; tracking files never use them, events files might. */
  function splitLine(line) {
    if (line.indexOf('"') < 0) return line.split(",");
    const out = []; let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === ",") { out.push(cur); cur = ""; }
      else cur += c;
    }
    out.push(cur);
    return out;
  }

  function lines(text) {
    const out = text.split("\n");
    for (let i = 0; i < out.length; i++) if (out[i].endsWith("\r")) out[i] = out[i].slice(0, -1);
    while (out.length && out[out.length - 1].trim() === "") out.pop();
    return out;
  }

  /* ---------- tracking ---------- */
  /* -> { time: Float64Array, names: [..], tracks: { name: Float32Array [x0,y0,x1,y1,...] } } */
  function parseTracking(text, label) {
    label = label || "tracking file";
    const L = lines(text);
    if (L.length < 20) fail(`${label}: too short to be a tracking file.`);
    const names = splitLine(L[2]);
    if (names.length < 7 || !/time/i.test(names[2] || "")) {
      fail(`${label}: row 3 should read "Period,Frame,Time [s],Player…,Ball". This does not look like Metrica's CSV layout.`);
    }
    const cols = [];                                    // [name, column of x]
    for (let i = 3; i < names.length; i += 2) if (names[i].trim() !== "") cols.push([names[i].trim(), i]);
    if (!cols.some(([n]) => n === "Ball")) fail(`${label}: no Ball column.`);
    const N = L.length - 3, time = new Float64Array(N);
    const tracks = {};
    for (const [n] of cols) tracks[n] = new Float32Array(2 * N);
    for (let r = 0; r < N; r++) {
      const f = L[r + 3].split(",");
      time[r] = Number(f[2]);
      for (const [n, c] of cols) {
        const a = tracks[n], x = f[c], y = f[c + 1];
        a[2 * r] = x === "" || x === undefined ? NaN : Number(x);
        a[2 * r + 1] = y === "" || y === undefined ? NaN : Number(y);
      }
    }
    for (let r = 1; r < N; r++) if (!(time[r] >= time[r - 1])) fail(`${label}: time goes backwards at row ${r + 4}.`);
    let hi = 0;
    for (const [n] of cols) { const a = tracks[n]; for (let i = 0; i < a.length; i += 997) if (a[i] > hi) hi = a[i]; }
    if (hi > 1.5) fail(`${label}: coordinates go up to ${hi.toFixed(1)}. Expected 0 to 1 across the pitch (Metrica's normalised layout).`);
    return { time, names: cols.map((c) => c[0]), tracks };
  }


  /* ---------- units ---------- */
  /* Work out what unit a set of pitch coordinates is in, from their range alone. A 105 x 68 m pitch is assumed
     (a 120 x 80 yard pitch is accepted too). -> { name, fx(x), fy(y) } mapping to 0..1, or null if nothing fits.
     Ambiguous cases fail rather than guess: the message says what range was seen. */
  function detectUnits(xs, ys) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const v of xs) if (v === v) { if (v < x0) x0 = v; if (v > x1) x1 = v; }
    for (const v of ys) if (v === v) { if (v < y0) y0 = v; if (v > y1) y1 = v; }
    if (x1 === -Infinity || y1 === -Infinity) return null;
    const mk = (name, w, h, centred) => ({ name, fx: (v) => (centred ? v / w + 0.5 : v / w), fy: (v) => (centred ? v / h + 0.5 : v / h) });
    const centred = x0 < -1 || y0 < -1;
    if (!centred && x1 <= 1.5 && y1 <= 1.5) return { name: "0 to 1 across the pitch", fx: (v) => v, fy: (v) => v };
    if (centred && x1 <= 1.5 && x0 >= -1.5 && y1 <= 1.5 && y0 >= -1.5 && x0 >= -0.6) return { name: "0 to 1 across the pitch", fx: (v) => v, fy: (v) => v };
    if (centred && Math.max(Math.abs(x0), Math.abs(x1)) <= 0.6 * 105 && Math.max(Math.abs(y0), Math.abs(y1)) <= 0.6 * 68 && x1 >= 20)
      return mk("metres, centred on the pitch (about -52.5 to 52.5)", 105, 68, true);
    if (centred && Math.max(Math.abs(x0), Math.abs(x1)) <= 0.6 * 10500 && Math.max(Math.abs(y0), Math.abs(y1)) <= 0.6 * 6800 && x1 > 2000)
      return mk("centimetres, centred on the pitch", 10500, 6800, true);
    if (!centred && x1 <= 106 && y1 <= 69 && x1 >= 20) return mk("metres from a corner (105 x 68)", 105, 68, false);
    if (!centred && x1 <= 121 && y1 <= 81 && x1 > 106) return mk("yards from a corner (120 x 80)", 120, 80, false);
    if (!centred && x1 <= 10600 && y1 <= 6900 && x1 >= 2000) return mk("centimetres from a corner (10500 x 6800)", 10500, 6800, false);
    return { error: `Coordinates run from ${x0.toFixed(1)} to ${x1.toFixed(1)} (x) and ${y0.toFixed(1)} to ${y1.toFixed(1)} (y). I can read 0 to 1, metres (centred or from a corner), yards and centimetres on a standard pitch, and this fits none of them.` };
  }

  /* ---------- long-format tracking: one row per player per frame ---------- */
  const ALIAS = {
    frame: ["frame", "frame_id", "frameid", "frame_number"],
    time: ["time_s", "time", "t", "timestamp", "seconds", "time [s]"],
    team: ["team", "side", "team_id", "teamid"],
    player: ["player_id", "player", "playerid", "id", "shirt", "jersey", "number", "track_id"],
    x: ["x", "pos_x", "x_m", "x_pos"], y: ["y", "pos_y", "y_m", "y_pos"],
    period: ["period", "half"],
  };
  function longColumns(headLine) {
    const h = splitLine(headLine).map((c) => c.trim().toLowerCase());
    const ix = {};
    for (const [k, names] of Object.entries(ALIAS)) ix[k] = h.findIndex((c) => names.includes(c));
    return ix;
  }
  /* true when the first line looks like a long-format tracking header (so it is not a Metrica file or an events file) */
  function isLong(head) {
    const first = head.split("\n", 1)[0];
    if (/^\s*Team\s*,\s*Type\s*,/.test(first)) return false;
    const ix = longColumns(first);
    return ix.x >= 0 && ix.y >= 0 && ix.team >= 0 && (ix.frame >= 0 || ix.time >= 0);
  }
  const teamOf = (v) => {
    const t = String(v).trim().toLowerCase().replace(/[_-]/g, " ");
    if (["home", "h", "team a", "home team", "hometeam"].includes(t)) return "home";
    if (["away", "visitor", "guest", "team b", "away team", "awayteam"].includes(t)) return "away";
    if (t === "ball") return "ball";
    return null;
  };

  /* -> { home, away, units, hz, rows } where home and away have the same shape as parseTracking's result.
     The ball is copied into both. Tracking at other rates than 25 Hz is resampled to 25 Hz. */
  function parseLong(text, label) {
    label = label || "tracking file";
    const L = lines(text);
    if (L.length < 20) fail(`${label}: too short to be a tracking file.`);
    const ix = longColumns(L[0]);
    if (ix.x < 0 || ix.y < 0 || ix.team < 0 || (ix.frame < 0 && ix.time < 0)) fail(`${label}: need columns frame (or time_s), team, player_id, x, y.`);
    const rows = [], xs = [], ys = [];
    let bad = 0;
    for (let r = 1; r < L.length; r++) {
      if (!L[r].trim()) continue;
      const f = splitLine(L[r]);
      let team = teamOf(f[ix.team]);
      const pid = ix.player >= 0 ? shirt(f[ix.player]) : "";
      if (!team && pid.toLowerCase() === "ball") team = "ball";
      if (!team) { bad++; continue; }
      if (team !== "ball" && pid === "") { bad++; continue; }
      const x = num(f[ix.x]), y = num(f[ix.y]);
      const fr = ix.frame >= 0 ? num(f[ix.frame]) : NaN, t = ix.time >= 0 ? num(f[ix.time]) : NaN;
      if (Number.isNaN(fr) && Number.isNaN(t)) { bad++; continue; }
      rows.push({ fr, t, team, pid, x, y }); xs.push(x); ys.push(y);
    }
    if (!rows.length) fail(`${label}: no usable rows. Team must be home, away or ball.`);
    if (bad > rows.length * 0.2) fail(`${label}: ${bad} of ${bad + rows.length} rows have no team, player or time. Check the columns.`);
    const units = detectUnits(xs, ys);
    if (!units || units.error) fail(`${label}: ${units ? units.error : "no coordinates found."}`);
    // time axis: seconds if given, otherwise frames at 25 Hz
    const useT = rows.every((r) => !Number.isNaN(r.t));
    const secs = (r) => (useT ? r.t : r.fr / HZ);
    const uniq = [...new Set(rows.map(secs))].sort((a, b) => a - b);
    if (uniq.length < 50) fail(`${label}: only ${uniq.length} distinct times. A game needs thousands of frames.`);
    const dts = []; for (let i = 1; i < uniq.length; i += Math.max(1, Math.floor(uniq.length / 500))) dts.push(uniq[i] - uniq[i - 1]);
    dts.sort((a, b) => a - b);
    const dt = dts[dts.length >> 1] || 0.04, hz = 1 / dt;
    if (hz < 5 || hz > 60) fail(`${label}: the frame rate looks like ${hz.toFixed(1)} Hz. I can read 5 to 60 Hz.`);
    const resample = Math.abs(hz - HZ) > 0.5;
    const t0 = uniq[0], tN = uniq[uniq.length - 1];
    let N, time;
    if (resample) { N = Math.floor((tN - t0) * HZ) + 1; time = new Float64Array(N); for (let i = 0; i < N; i++) time[i] = t0 + i / HZ; }
    else { N = uniq.length; time = Float64Array.from(uniq); }
    const rowOf = new Map(); if (!resample) uniq.forEach((v, i) => rowOf.set(v, i));
    const series = { home: {}, away: {}, ball: {} };
    for (const r of rows) {
      const key = r.team === "ball" ? "Ball" : r.pid, side = series[r.team];
      const a = side[key] || (side[key] = { t: [], x: [], y: [] });
      a.t.push(secs(r)); a.x.push(units.fx(r.x)); a.y.push(units.fy(r.y));
    }
    const grid = (a) => {
      const out = new Float32Array(2 * N).fill(NaN);
      const ord = a.t.map((_, i) => i).sort((i, j) => a.t[i] - a.t[j]);
      if (!resample) { for (const i of ord) { const k = rowOf.get(a.t[i]); out[2 * k] = a.x[i]; out[2 * k + 1] = a.y[i]; } return out; }
      let j = 0;
      for (let k = 0; k < N; k++) {                     // linear interpolation, but never across a gap over 1 s
        const tk = time[k];
        while (j + 1 < ord.length && a.t[ord[j + 1]] < tk) j++;
        const i0 = ord[j], i1 = ord[Math.min(j + 1, ord.length - 1)];
        if (tk < a.t[ord[0]] - 1e-9 || tk > a.t[ord[ord.length - 1]] + 1e-9) continue;
        const d = a.t[i1] - a.t[i0];
        if (d > 1) continue;
        const w = d > 0 ? Math.min(1, Math.max(0, (tk - a.t[i0]) / d)) : 0;
        out[2 * k] = a.x[i0] + (a.x[i1] - a.x[i0]) * w; out[2 * k + 1] = a.y[i0] + (a.y[i1] - a.y[i0]) * w;
      }
      return out;
    };
    const ball = series.ball.Ball ? grid(series.ball.Ball) : fail(`${label}: no ball rows (team "ball" or player_id "ball").`);
    const make = (side) => {
      const names = Object.keys(side).sort((a, b) => (Number(a) - Number(b)) || a.localeCompare(b));
      if (!names.length) fail(`${label}: no ${side === series.home ? "home" : "away"} players.`);
      if (names.length > 30) fail(`${label}: ${names.length} different player ids on one side. Player ids should be shirt numbers that repeat from frame to frame.`);
      const tracks = {}; for (const n of names) tracks[n] = grid(side[n]);
      tracks.Ball = ball;
      return { time, names: names.concat("Ball"), tracks };
    };
    return { home: make(series.home), away: make(series.away), units: units.name, hz: round(hz, 1), resampled: resample, rows: rows.length };
  }

  /* ---------- events ---------- */
  const NEED = ["Team", "Type", "Subtype", "Period", "Start Time [s]", "End Time [s]", "From", "To", "Start X", "Start Y", "End X", "End Y"];
  function parseEvents(text, label) {  // coordinates may be 0..1, metres, yards or centimetres: they are converted like long-format tracking
    label = label || "events file";
    const L = lines(text);
    if (L.length < 2) fail(`${label}: no events.`);
    const head = splitLine(L[0]).map((h) => h.trim());
    const ix = {};
    for (const k of NEED) { ix[k] = head.indexOf(k); if (ix[k] < 0) fail(`${label}: missing column "${k}". Expected Metrica's events layout (Team,Type,Subtype,Period,…).`); }
    const out = [];
    for (let r = 1; r < L.length; r++) {
      if (!L[r].trim()) continue;
      const f = splitLine(L[r]);
      const sub = f[ix.Subtype];
      out.push({
        team: f[ix.Team].trim(), type: f[ix.Type].trim(), sub: isNA(sub) ? null : sub,
        period: Math.trunc(num(f[ix.Period])), t0: num(f[ix["Start Time [s]"]]), t1: num(f[ix["End Time [s]"]]),
        from: isNA(f[ix.From]) ? null : f[ix.From], to: isNA(f[ix.To]) ? null : f[ix.To],
        sx: num(f[ix["Start X"]]), sy: num(f[ix["Start Y"]]), ex: num(f[ix["End X"]]), ey: num(f[ix["End Y"]]),
      });
    }
    if (!out.some((e) => e.type === "SHOT" || e.type === "PASS")) fail(`${label}: no PASS or SHOT events found.`);
    const ex = [], ey = [];
    for (const e of out) { ex.push(e.sx, e.ex); ey.push(e.sy, e.ey); }
    const u = detectUnits(ex, ey);
    if (u && u.error) fail(`${label}: ${u.error}`);
    if (u && u.name !== "0 to 1 across the pitch") for (const e of out) { e.sx = u.fx(e.sx); e.ex = u.fx(e.ex); e.sy = u.fy(e.sy); e.ey = u.fy(e.ey); }
    return out;
  }

  /* ---------- selection ---------- */
  function attackDirections(events) {
    const groups = {};
    for (const e of events) if (e.type === "SHOT") (groups[e.team + "|" + e.period] = groups[e.team + "|" + e.period] || []).push(e.ex > 0.5);
    const out = {};
    for (const k in groups) out[k] = groups[k].filter(Boolean).length / groups[k].length > 0.5;
    const other = { Home: "Away", Away: "Home" };
    for (const team of ["Home", "Away"]) for (const period of [1, 2]) {
      const k = team + "|" + period;
      if (k in out) continue;
      if (other[team] + "|" + period in out) out[k] = !out[other[team] + "|" + period];
      else if (team + "|" + (3 - period) in out) out[k] = !out[team + "|" + (3 - period)];
    }
    return out;
  }
  const inBox = (x, y, right) => (Math.abs(y - 0.5) > BOX_HALF_Y ? false : right ? x >= 1 - BOX_X : x <= BOX_X);

  function selectPlays(events, dirs) {
    const specs = [];
    for (const e of events) if (e.type === "SHOT") {
      specs.push({ kind: e.sub && e.sub.includes("GOAL") ? "goal" : "shot", team: e.team, period: e.period, t: e.t0, player: shirt(e.from), subtype: e.sub || "" });
    }
    const lastBox = {};
    for (const e of events) if (e.type === "PASS") {
      const d = dirs[e.team + "|" + e.period];
      if (d === undefined || Number.isNaN(e.ex)) continue;
      if (inBox(e.ex, e.ey, d) && !inBox(e.sx, e.sy, d)) {
        if (e.t1 - (e.team in lastBox ? lastBox[e.team] : -1e9) >= BOX_GAP_S) {
          specs.push({ kind: "box", team: e.team, period: e.period, t: e.t1, player: shirt(e.to) || shirt(e.from), subtype: "" });
        }
        lastBox[e.team] = e.t1;
      }
    }
    const lastTurn = {};
    for (const e of events) if (e.type === "RECOVERY") {
      const d = dirs[e.team + "|" + e.period];
      if (d === undefined || Number.isNaN(e.sx)) continue;
      const near = d ? 1 - e.sx : e.sx;
      if (near <= ATTACK_THIRD && e.t0 - (e.team in lastTurn ? lastTurn[e.team] : -1e9) >= TURN_GAP_S) {
        specs.push({ kind: "turnover", team: e.team, period: e.period, t: e.t0, player: shirt(e.from), subtype: e.sub || "" });
        lastTurn[e.team] = e.t0;
      }
    }
    return specs.map((s, i) => [s, i]).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map((p) => p[0]);
  }

  /* ---------- one play ---------- */
  function range(time, t0, t1) {                       // first and last index with t0 <= time <= t1
    let lo = 0, hi = time.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (time[m] < t0) lo = m + 1; else hi = m; }
    const a = lo; hi = time.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (time[m] <= t1) lo = m + 1; else hi = m; }
    return [a, lo - 1];
  }
  function pack(track, idx) {
    const xs = new Array(idx.length), ys = new Array(idx.length); let any = false;
    idx.forEach((i, k) => { const x = track[2 * i], y = track[2 * i + 1]; xs[k] = clean(x); ys[k] = clean(y); if (!Number.isNaN(x) || !Number.isNaN(y)) any = true; });
    return any ? [xs, ys] : null;
  }
  const EVENT_TYPES = new Set(["PASS", "SHOT", "RECOVERY", "BALL LOST", "CHALLENGE", "SET PIECE"]);

  /* Same rule as ball_start in pipeline/build_plays.py: first sampled frame to keep, or null. */
  function ballStart(missing, rel) {
    const longRun = Math.ceil(BALL_GAP_S * 25 / STEP);
    let start = 0, run = 0, last = -1;
    for (let k = 0; k < rel.length && rel[k] <= 0; k++) {
      run = missing[k] ? run + 1 : 0;
      if (run >= longRun) start = k + 1;
      last = k;
    }
    if (last < 0 || missing[last] || start > last || -rel[start] < MIN_PRE_S) return null;
    return start;
  }

  function buildPlay(spec, home, away, events, dirs) {
    let t0 = spec.t - PRE_S;
    const t1 = spec.t + POST_S;
    const [a, b] = range(home.time, t0, t1);
    let idx = [];
    for (let i = a; i <= b; i += STEP) idx.push(i);
    if (idx.length < 10) return null;
    const ball = home.tracks.Ball;
    let gaps = 0;
    for (const i of idx) if (Number.isNaN(ball[2 * i])) gaps++;
    if (gaps > MAX_BALL_GAPS) {
      const missing = idx.map((i) => Number.isNaN(ball[2 * i]));
      const k = ballStart(missing, idx.map((i) => home.time[i] - spec.t));
      if (k === null || missing.slice(k).filter(Boolean).length > MAX_BALL_GAPS) return null;
      idx = idx.slice(k);
      t0 = home.time[idx[0]];
    }
    const side = (tr) => { const o = {}; for (const n of tr.names) if (n !== "Ball") { const p = pack(tr.tracks[n], idx); if (p) o[n.replace(/Player/g, "").trim()] = p; } return o; };
    return {
      ...spec, flip: !dirs[spec.team + "|" + spec.period], label: LABELS[spec.kind], clock: round(spec.t, 0), at: round(spec.t - t0, 2), dur: round(t1 - t0, 2), n: idx.length,
      home: side(home), away: side(away), ball: pack(ball, idx) || [[], []],
      events: events.filter((e) => e.t0 >= t0 && e.t0 <= t1 && EVENT_TYPES.has(e.type))
        .map((e) => [round(e.t0 - t0, 2), e.team, e.type, e.sub || "", shirt(e.from), shirt(e.to)]),
    };
  }

  function features(play) {
    const anchor = play.at ?? PRE_S, mine = play.events.filter((e) => e[0] < anchor - 0.05 && e[1] === play.team);
    return {
      passes: mine.filter((e) => e[2] === "PASS").length,
      crosses: mine.filter((e) => e[2] === "PASS" && String(e[3]).includes("CROSS")).length,
      counter: play.kind !== "turnover" && mine.some((e) => e[2] === "RECOVERY" && e[0] >= anchor - 10 && e[0] < anchor),
      setpiece: mine.some((e) => e[2] === "SET PIECE"),
    };
  }

  /* -> { plays, skipped } */
  function buildPlays(home, away, events, progress) {
    const dirs = attackDirections(events), specs = selectPlays(events, dirs);
    if (!specs.length) fail("No shots, box entries or won balls found in the events.");
    const counts = { goal: 0, shot: 0, box: 0, turnover: 0 }, plays = [], skipped = [];
    specs.forEach((spec, i) => {
      if (progress) progress(i / specs.length);
      if (dirs[spec.team + "|" + spec.period] === undefined) { skipped.push(spec); return; }     // e.g. extra time with no shots
      const p = buildPlay(spec, home, away, events, dirs);
      if (!p) { skipped.push(spec); return; }
      counts[spec.kind]++;
      p.id = KINDS[spec.kind] + String(counts[spec.kind]).padStart(2, "0");
      p.feat = features(p);
      plays.push(p);
    });
    if (!plays.length) fail("Every candidate play had too little ball data. Is the Ball column filled in?");
    return { plays, skipped };
  }

  const indexOf = (plays) => plays.map((p) => { const o = {}; for (const k of INDEX_KEYS) o[k] = p[k]; return o; });

  /* ---------- whole-match physical stats (pipeline/match_stats.py) ---------- */
  const SMOOTH = 5, V_GLITCH = 11, SPRINT = 7;
  function playerStats(xy) {
    const N = xy.length / 2, raw = new Float64Array(N).fill(NaN), w = SMOOTH;
    for (let i = w; i < N - w; i++) {
      const dx = (xy[2 * (i + w)] - xy[2 * (i - w)]) * PW, dy = (xy[2 * (i + w) + 1] - xy[2 * (i - w) + 1]) * PH;
      const v = Math.hypot(dx, dy) / (2 * w / HZ);
      raw[i] = v > V_GLITCH ? NaN : v;
    }
    let ok = 0, dist = 0;
    for (let i = 0; i < N; i++) if (!Number.isNaN(raw[i])) { ok++; dist += raw[i]; }
    if (ok < HZ * 60) return null;
    const win = Math.floor(HZ / 2), minp = Math.floor(HZ / 4), v = new Float64Array(N).fill(NaN), buf = [];
    for (let i = 0; i < N; i++) {                      // rolling median, window 12 centred (pandas: i-6 .. i+5), at least 6 values
      buf.length = 0;
      for (let j = Math.max(0, i - win / 2); j <= Math.min(N - 1, i + win / 2 - 1); j++) if (!Number.isNaN(raw[j])) buf.push(raw[j]);
      if (buf.length >= minp) { buf.sort((p, q) => p - q); const m = buf.length >> 1; v[i] = buf.length % 2 ? buf[m] : (buf[m - 1] + buf[m]) / 2; }
    }
    let top = -Infinity, spr = 0, n = 0;
    for (let i = 0; i < N; i++) {
      if (!Number.isNaN(v[i])) { if (v[i] > top) top = v[i]; if (v[i] >= SPRINT) spr++; }
      if (i && v[i] >= SPRINT && v[i - 1] < SPRINT) n++;
    }
    return { minutes: round(ok / HZ / 60, 1), distance_km: round(dist / HZ / 1000, 2), top_speed_kmh: round(top * 3.6, 1), sprint_s: round(spr / HZ, 0), sprints: n };
  }
  function matchStats(home, away) {
    const out = {};
    for (const [side, tr] of [["Home", home], ["Away", away]]) {
      out[side] = {};
      for (const n of tr.names) if (n !== "Ball") { const s = playerStats(tr.tracks[n]); if (s) out[side][shirt(n)] = s; }
    }
    return out;
  }

  /* ---------- which file is which ---------- */
  /* Looks at the first lines of each text, not the file name: "Home"/"Away" in the first row of a tracking file,
     "Team,Type,…" as the header of the events file. -> "home" | "away" | "events" | null */
  function sniff(head) {
    const first = head.split("\n", 1)[0];
    if (/^\s*Team\s*,\s*Type\s*,/.test(first)) return "events";
    if (/^Period\s*,\s*Frame\s*,\s*Time/.test(head.split("\n")[2] || "")) {
      if (/\bHome\b/.test(first)) return "home";
      if (/\bAway\b/.test(first)) return "away";
    }
    return null;
  }

  const api = { detectUnits, isLong, parseLong, PRE_S, POST_S, IngestError, parseTracking, parseEvents, attackDirections, selectPlays, buildPlays, indexOf, matchStats, playerStats, sniff, features };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Ingest = api;
})(typeof window !== "undefined" ? window : globalThis);
