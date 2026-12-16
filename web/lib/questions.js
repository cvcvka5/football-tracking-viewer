/* Plain-language match questions, answered from numbers the pipeline already computed. Plain script, also loadable
 * from Node. No language model: a question is matched against a fixed list of topics, and every answer lists the
 * numbers it came from, with a play to open where there is one. A question it can't match gets "not understood".
 *
 * data: { stats, network, missed, timeline, pressing }, each the parsed JSON of the same name for the match (or null).
 */
(function (root) {
  "use strict";
  const TEAM = { Home: "Team A", Away: "Team B" };
  const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

  const TOPICS = [
    { id: "hmld", re: /high[ -]?intensity|hmld|above 20 w/, label: "high-intensity running", unit: "m", get: (s, h) => (h ? s.half && s.half[h] && s.half[h].hmld_m : s.hmld_m), src: "stats" },
    { id: "load", re: /metabolic|energy|work(?:ed)? (?:the )?hardest|hardest|load/, label: "metabolic load", unit: "kJ/kg", get: (s, h) => (h ? s.half && s.half[h] && s.half[h].kj_per_kg : s.kj_per_kg), src: "stats" },
    { id: "speed", re: /fastest|top speed|quickest/, label: "top speed", unit: "km/h", get: (s, h) => (h ? s.half && s.half[h] && s.half[h].top_speed_kmh : s.top_speed_kmh), src: "stats" },
    { id: "sprints", re: /sprint/, label: "sprints", unit: "", get: (s, h) => (h ? s.half && s.half[h] && s.half[h].sprints : s.sprints), src: "stats" },
    { id: "distance", re: /\bran\b|\brun\b|running|distance|covered|ground|km\b/, label: "distance covered", unit: "km", get: (s, h) => (h ? s.half && s.half[h] && s.half[h].distance_km : s.distance_km), src: "stats" },
    { id: "hub", re: /hub|runs? through|central|key (?:player )?in (?:the )?(?:passing|build)|betweenness/, label: "betweenness in the passing network", unit: "", get: (n) => n.bet, src: "network" },
    { id: "touches", re: /touch|involved|most passes|passes? the ball|on the ball/, label: "touches (passes made and received)", unit: "", get: (n) => n.touches, src: "network" },
  ];

  function parse(text) {
    const s = " " + text.toLowerCase().replace(/[?!.,]/g, " ").replace(/\s+/g, " ") + " ";
    const out = { s };
    out.half = /second half|2nd half/.test(s) ? "2" : /first half|1st half/.test(s) ? "1" : null;
    out.team = /team a\b|home/.test(s) ? "Home" : /team b\b|away/.test(s) ? "Away" : null;
    out.asc = /\b(least|fewest|lowest|slowest|shortest)\b/.test(s);
    const m = s.match(/top (\d+)/);
    out.n = m ? Math.min(11, +m[1]) : 5;
    return out;
  }

  function answer(text, data) {
    const q = parse(text), s = q.s;
    const none = (why) => ({ ok: false, title: why, rows: [], note: "" });
    // team-level questions
    if (/pitch|space|control|dominat/.test(s) && /which team|who|more|most/.test(s) && !/who ran/.test(s)) {
      const t = data.timeline; if (!t) return none("Timeline data is not loaded for this match.");
      if (q.half) return none("The pitch-control timeline is not split by half. Ask without a half.");
      const rows = t.rows.filter((r) => r[1] != null);
      const a = rows.reduce((x, r) => x + r[1], 0) / rows.length;
      return { ok: true, title: "Share of the pitch controlled, whole match",
               rows: [{ label: "Team A", value: `${Math.round(a * 100)}%` }, { label: "Team B", value: `${Math.round((1 - a) * 100)}%` }],
               note: "Average of the pitch-control model sampled every 5 s. A model estimate, not possession." };
    }
    if (/press|win the ball back|regain|counter[ -]?press/.test(s)) {
      const p = data.pressing; if (!p) return none("Pressing data is not loaded for this match.");
      return { ok: true, title: `Balls lost and won back within ${p.regain_s} s`, rows: ["Home", "Away"].map((k) => ({ label: TEAM[k], value: `${p.teams[k].regain_pct}% of ${p.teams[k].losses} lost balls` })), note: "From the event log and tracking." };
    }
    if (/missed|better option|open option|left on the table|should have passed/.test(s)) {
      const m = data.missed; if (!m) return none("Missed-pass data is not loaded for this match.");
      let rows = m.top.filter((r) => (!q.team || r.team === q.team) && (!q.half || String(r.period) === q.half)).slice(0, q.n);
      return { ok: true, title: "Completed passes where a much better option was open (largest gaps)", rows: rows.map((r) => ({ label: `${TEAM[r.team]} #${r.from} to #${r.to}, ${mmss(r.t)}`, value: `played ${r.played.toFixed(1)}, best open ${r.best.toFixed(1)} (#${r.bestq})`, play: r.play })),
               note: "Threat value under a simple model; safe passes score low by design." };
    }
    const topic = TOPICS.find((t) => t.re.test(s));
    if (!topic) return { ok: false, title: "I could not match that question.", rows: [], note: HELP };
    if (topic.src === "stats") {
      const st = data.stats; if (!st) return none("Player stats are not loaded for this match.");
      if (q.half === null && /half/.test(s)) return none("Say first half or second half.");
      const rows = [];
      for (const side of ["Home", "Away"]) {
        if (q.team && side !== q.team) continue;
        for (const [num, p] of Object.entries(st[side] || {})) { const v = topic.get(p, q.half); if (v != null) rows.push({ label: `${TEAM[side]} #${num}`, v, minutes: p.minutes }); }
      }
      if (!rows.length) return none(q.half ? "This match has no per-half numbers (matches loaded in the browser only get whole-match stats)." : "No numbers for that.");
      rows.sort((a, b) => (q.asc ? a.v - b.v : b.v - a.v));
      return { ok: true, title: `${q.asc ? "Lowest" : "Highest"} ${topic.label}${q.half ? (q.half === "1" ? ", first half" : ", second half") : ", whole match"}`,
               rows: rows.slice(0, q.n).map((r) => ({ label: r.label, value: `${r.v}${topic.unit ? " " + topic.unit : ""}` })),
               note: "Players with under a minute of tracking are left out. Substitutes have fewer minutes, so totals favour full-match players." };
    }
    const net = data.network; if (!net) return none("Network data is not loaded for this match.");
    const rows = [];
    for (const side of ["Home", "Away"]) { if (q.team && side !== q.team) continue; for (const n of net[side].nodes) { const v = topic.get(n); if (v != null) rows.push({ label: `${TEAM[side]} #${n.p}`, v }); } }
    if (!rows.length) return none("No network numbers for this match.");
    rows.sort((a, b) => (q.asc ? a.v - b.v : b.v - a.v));
    return { ok: true, title: `${q.asc ? "Lowest" : "Highest"} ${topic.label}`, rows: rows.slice(0, q.n).map((r) => ({ label: r.label, value: String(r.v) })), note: "Only players with at least 5 touches are in the network." };
  }

  const HELP = "Try: who ran the most in the second half, fastest player, most sprints, who worked hardest, high-intensity running team b, who is the passing hub, most touches, which team controlled more of the pitch, pressing, biggest missed passes.";
  /* A question is anything with a question word or a superlative that the play search would not understand. */
  const looksLikeQuestion = (t) => /^\s*(who|which|what|how|where)\b|\b(most|fewest|least|fastest|highest|lowest|hardest|biggest|largest|worst|missed|pressing)\b|\?\s*$/i.test(t);

  const api = { answer, parse, looksLikeQuestion, HELP };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MatchQuestions = api;
})(typeof window !== "undefined" ? window : globalThis);
