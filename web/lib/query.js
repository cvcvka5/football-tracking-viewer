/* A small rule-based query language for plays. Plain script, also loadable from Node.
 *
 * Not natural-language understanding: it knows a fixed list of phrases, combines them with AND, and says
 * which words it didn't recognise. Examples: "goals by team a", "counter attack shots second half",
 * "box entries with crosses", "passes <= 3", "minute > 60 and shots".
 */
(function (root) {
  "use strict";
  const OPS = { "<=": (a, b) => a <= b, ">=": (a, b) => a >= b, "<": (a, b) => a < b, ">": (a, b) => a > b, "=": (a, b) => a === b };
  const WORDS = [["at most", "<="], ["at least", ">="], ["fewer than", "<"], ["more than", ">"], ["under", "<"], ["over", ">"],
                 ["before", "<"], ["after", ">"], ["exactly", "="], ["==", "="]];

  function normalise(q) {
    let s = " " + q.toLowerCase().replace(/[,;]/g, " ").replace(/[-_]/g, " ") + " ";
    for (const [w, op] of WORDS) s = s.split(" " + w + " ").join(" " + op + " ");
    s = s.replace(/(<=|>=|<|>|=)\s*/g, " $1 ").replace(/\s+/g, " ");
    return s.replace(/ (<=|>=|<|>|=) (minutes?) (\d+)/g, " $2 $1 $3");   // "after minute 60" -> "minute > 60"
  }

  /* play: { kind, team, period, clock, feat: { passes, crosses, counter, setpiece } } */
  function parse(q) {
    let s = normalise(q);
    const tests = [], parts = [];
    const take = (re, fn, text) => {
      const m = s.match(re);
      if (!m) return false;
      s = s.replace(re, " ");
      tests.push(fn(m)); parts.push(typeof text === "function" ? text(m) : text);
      return true;
    };
    const kinds = [];
    const kindRe = [[/ goals?(?= )/, "goal"], [/ (?:ball|balls) won(?= )| turnovers?(?= )/, "turnover"], [/ box entr(?:y|ies)(?= )/, "box"], [/ shots?(?= )/, "shot"]];
    for (const [re, k] of kindRe) if (re.test(s)) { s = s.replace(re, " "); kinds.push(k); if (k === "shot") kinds.push("goal"); }
    if (kinds.length) { tests.push((p) => kinds.includes(p.kind)); parts.push([...new Set(kinds)].join(" or ")); }
    take(/ (?:by )?team ([ab])(?= )/, (m) => { const t = m[1] === "a" ? "Home" : "Away"; return (p) => p.team === t; }, (m) => "team " + m[1].toUpperCase());
    take(/ (?:first|1st) half(?= )/, () => (p) => p.period === 1, "first half");
    take(/ (?:second|2nd) half(?= )/, () => (p) => p.period === 2, "second half");
    take(/ (?:with )?counter attacks?(?= )/, () => (p) => p.feat.counter, "after winning the ball within 10 s");
    take(/ (?:from a |after a |with a )?set pieces?(?= )/, () => (p) => p.feat.setpiece, "set piece in the build-up");
    take(/ no passes(?= )/, () => (p) => p.feat.passes === 0, "no passes");
    take(/ (?:with )?(?:a )?crosses?(?= )/, () => (p) => p.feat.crosses > 0, "a cross in the build-up");
    take(/ passes (<=|>=|<|>|=) (\d+)(?= )/, (m) => (p) => OPS[m[1]](p.feat.passes, +m[2]), (m) => `passes ${m[1]} ${m[2]}`);
    take(/ minutes? (<=|>=|<|>|=) (\d+)(?= )/, (m) => (p) => OPS[m[1]](Math.floor(p.clock / 60), +m[2]), (m) => `minute ${m[1]} ${m[2]}`);
    s = s.replace(/ (?:and|with|by|in|the|a|plays?|of) /g, " ").replace(/ (?:and|with|by|in|the|a|plays?|of) /g, " ").trim();
    const unknown = s ? s.split(" ") : [];
    return { ok: unknown.length === 0 && tests.length > 0, unknown, desc: parts.join(", "), pred: (p) => tests.every((t) => t(p)) };
  }

  const HELP = "goals, shots, box entries, balls won; team a / team b; first half / second half; counter attack; set piece; cross; no passes; passes <= 3; minute > 60";
  const api = { parse, HELP };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PlayQuery = api;
})(typeof window !== "undefined" ? window : globalThis);
