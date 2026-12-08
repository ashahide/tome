// fuzzy.js: fuzzy matching and similarity scores for names in free text.
//
// Accuracy over recall: short words must match exactly, typos allowed grow
// with word length, and near-ties between different names are reported as
// ambiguous rather than guessed. Pure functions, no DOM; the sheet loads it
// as a plain script (window.Fuzzy) and the tests require() it.
(function (root) {
  "use strict";

  // Dropped from both sides before comparing: "Lay on Hands" ~ "lay hands".
  const FILLER = new Set(["a", "an", "the", "of", "on", "in", "to", "for", "and", "or", "from", "with", "at", "by"]);
  // Question words: a mention never starts or ends with one.
  const QUESTION = new Set([
    "how", "many", "much", "what", "whats", "is", "are", "was", "my", "me", "mine", "i", "im", "do", "does", "did", "have", "has", "got",
    "left", "remaining", "remain", "can", "could", "who", "where", "when", "which", "there", "your", "number", "count", "tell", "show",
    "am", "still", "currently", "now", "right", "current", "total", "it", "its", "this", "that", "be", "give", "get", "use", "uses",
    "about", "please", "know", "level", "lvl", "spent", "used", "available", "if", "work", "works", "mean", "means", "describe", "explain",
  ]);

  // Lowercase, strip accents and possessives, ordinals to digits, punctuation to spaces.
  function normalize(s) {
    return String(s ?? "")
      .normalize("NFKD").replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[‘’`]/g, "'")
      .replace(/'s\b/g, "")
      .replace(/'/g, "")
      .replace(/\b(\d+)(?:st|nd|rd|th)\b/g, "$1")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  const tokens = (s) => normalize(s).split(" ").filter(Boolean);

  // A light plural stemmer: slots → slot, abilities → ability, dice stays.
  function stem(t) {
    if (t.length <= 3) return t;
    if (t.endsWith("ies") && t.length > 4) return t.slice(0, -3) + "y";
    if (/(ss|us|is)$/.test(t)) return t;
    if (/(ches|shes|xes|zes|sses)$/.test(t)) return t.slice(0, -2);
    if (t.endsWith("s")) return t.slice(0, -1);
    return t;
  }

  // Optimal string alignment distance (Levenshtein + adjacent transpositions).
  // Stops early and returns max + 1 once the distance must exceed max.
  function editDistance(a, b, max = Infinity) {
    if (a === b) return 0;
    const n = a.length, m = b.length;
    if (Math.abs(n - m) > max) return max + 1;
    if (!n || !m) return Math.max(n, m);
    let prev2 = null;
    let prev = Array.from({ length: m + 1 }, (_, j) => j);
    for (let i = 1; i <= n; i++) {
      const cur = [i];
      let rowMin = i;
      for (let j = 1; j <= m; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
        cur[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return max + 1;
      prev2 = prev;
      prev = cur;
    }
    return prev[m];
  }

  function jaroWinkler(a, b) {
    if (a === b) return 1;
    const n = a.length, m = b.length;
    if (!n || !m) return 0;
    const range = Math.max(0, Math.floor(Math.max(n, m) / 2) - 1);
    const am = new Array(n).fill(false), bm = new Array(m).fill(false);
    let matches = 0;
    for (let i = 0; i < n; i++) {
      for (let j = Math.max(0, i - range); j < Math.min(m, i + range + 1); j++) {
        if (bm[j] || a[i] !== b[j]) continue;
        am[i] = bm[j] = true;
        matches++;
        break;
      }
    }
    if (!matches) return 0;
    let t = 0;
    for (let i = 0, k = 0; i < n; i++) {
      if (!am[i]) continue;
      while (!bm[k]) k++;
      if (a[i] !== b[k]) t++;
      k++;
    }
    const jaro = (matches / n + matches / m + (matches - t / 2) / matches) / 3;
    let prefix = 0;
    while (prefix < Math.min(4, n, m) && a[prefix] === b[prefix]) prefix++;
    return jaro + prefix * 0.1 * (1 - jaro);
  }

  // How well one typed word matches one word of a name, 0..1.
  function wordScore(q, c) {
    if (q === c) return 1;
    if (stem(q) === stem(c)) return 0.97;
    const len = Math.max(q.length, c.length);
    if (Math.min(q.length, c.length) <= 3) return 0; // short words: exact only ("ac" isn't "ab")
    if (/\d/.test(q) || /\d/.test(c)) return 0; // numbers never fuzzy-match
    // Typed part of a word: "persu" → persuasion. It counts as a mention in a
    // question only when most of the word is there ("short" isn't "shortbow").
    if (c.startsWith(q) && q.length >= 4) return 0.6 + 0.35 * (q.length / c.length);
    const allowed = len >= 9 ? 2 : len >= 5 ? 1 : 0;
    const d = editDistance(stem(q), stem(c), allowed);
    if (d <= allowed) return 1 - (0.6 * d) / len;
    const jw = jaroWinkler(q, c);
    return jw >= 0.93 && len >= 7 ? jw - 0.12 : 0;
  }

  const content = (toks) => {
    const out = toks.filter((t) => !FILLER.has(t));
    return out.length ? out : toks;
  };

  // How well a typed phrase matches a name, 0..1: words aligned one to one,
  // scored as the F1 of name coverage and phrase coverage. Run-together and
  // split words ("longstrider" ~ "long strider") count as the same.
  function similarity(query, name) {
    const qa = Array.isArray(query) ? query : tokens(query);
    const ca = Array.isArray(name) ? name : tokens(name);
    if (!qa.length || !ca.length) return 0;
    if (qa.join(" ") === ca.join(" ")) return 1;
    const q = content(qa), c = content(ca);
    if (q.join(" ") === c.join(" ")) return 0.99;
    const qj = q.join(""), cj = c.join("");
    if (qj === cj) return 0.98;
    // Greedy one-to-one alignment, best pairs first.
    const pairs = [];
    for (let i = 0; i < q.length; i++) for (let j = 0; j < c.length; j++) {
      const s = wordScore(q[i], c[j]);
      if (s > 0) pairs.push([s, i, j]);
    }
    pairs.sort((x, y) => y[0] - x[0]);
    const usedQ = new Set(), usedC = new Set();
    let sum = 0;
    for (const [s, i, j] of pairs) {
      if (usedQ.has(i) || usedC.has(j)) continue;
      usedQ.add(i); usedC.add(j);
      sum += s;
    }
    const covC = sum / c.length, covQ = sum / q.length;
    let score = covC + covQ ? (2 * covC * covQ) / (covC + covQ) : 0;
    // Whole-phrase typo when the words don't line up ("long strider" vs "longstrider" typo).
    if (q.length !== c.length && Math.min(qj.length, cj.length) >= 6) {
      const allowed = Math.max(qj.length, cj.length) >= 9 ? 2 : 1;
      const d = editDistance(qj, cj, allowed);
      if (d <= allowed) score = Math.max(score, 0.97 - (0.6 * d) / Math.max(qj.length, cj.length));
    }
    return score;
  }

  // An index of named things to search and to spot in questions.
  // entries: [{ name, aliases?: [...], type?, weight? (0..0.05 bonus), ...anything }]
  class FuzzyIndex {
    constructor(entries) {
      this.entries = entries;
      this.names = []; // { entry, text, toks, alias }
      this.byWord = new Map(); // content word → name indexes
      this.maxLen = 1;
      for (const e of entries) {
        for (const [text, alias] of [[e.name, false], ...(e.aliases || []).map((a) => [a, true])]) {
          const toks = tokens(text);
          if (!toks.length) continue;
          const k = this.names.length;
          this.names.push({ entry: e, text, toks, alias });
          this.maxLen = Math.max(this.maxLen, toks.length + 1);
          for (const w of new Set(content(toks))) {
            if (!this.byWord.has(w)) this.byWord.set(w, []);
            this.byWord.get(w).push(k);
          }
        }
      }
      this.words = [...this.byWord.keys()];
    }

    // Names sharing a word (or a near word, or a run-together word) with the phrase.
    candidates(toks) {
      const out = new Set();
      const joined = content(toks).join("");
      for (const t of content(toks)) {
        for (const w of this.words) {
          if (w === t || wordScore(t, w) > 0 || (joined.length >= 6 && joined.includes(w) && w.length >= 4)) {
            for (const k of this.byWord.get(w)) out.add(k);
          }
        }
      }
      return out;
    }

    // Score every candidate name against a phrase; one result per entry (its best name).
    score(phrase) {
      const toks = Array.isArray(phrase) ? phrase : tokens(phrase);
      const best = new Map();
      for (const k of this.candidates(toks)) {
        const n = this.names[k];
        // The weight (things on the sheet) can lift a score past 1, so it breaks ties between exact matches.
        const sim = similarity(toks, n.toks);
        const s = sim + (n.entry.weight || 0);
        const prev = best.get(n.entry);
        if (!prev || s > prev.score) best.set(n.entry, { entry: n.entry, score: s, sim, matched: n.text, exact: sim >= 0.99 });
      }
      return [...best.values()].sort((a, b) => b.score - a.score);
    }

    // The best matches for a whole phrase: [{ entry, score, sim, matched, exact }]
    // (score is sim plus the entry's weight).
    search(phrase, { min = 0.6, limit = 5 } = {}) {
      return this.score(phrase).filter((r) => r.score >= min).slice(0, limit);
    }

    // Names mentioned in free text: non-overlapping spans, best first.
    // Each: { entry, score, matched, exact, span, start, end, alternatives: [...] },
    // where alternatives are other entries scoring within `tie` of the best
    // on the same words (the caller decides, or asks).
    mentions(text, { min = 0.82, tie = 0.03 } = {}) {
      const toks = tokens(text);
      const isEdge = (t) => QUESTION.has(t) || FILLER.has(t) || /^\d+$/.test(t);
      const found = [];
      for (let i = 0; i < toks.length; i++) {
        if (isEdge(toks[i])) continue;
        for (let j = i + 1; j <= Math.min(toks.length, i + this.maxLen); j++) {
          if (isEdge(toks[j - 1])) continue;
          const span = toks.slice(i, j);
          const scored = this.score(span);
          if (!scored.length || scored[0].score < min) continue;
          const top = scored[0];
          found.push({ ...top, span: span.join(" "), start: i, end: j,
            alternatives: scored.slice(1).filter((r) => r.score >= Math.max(min, top.score - tie)) });
        }
      }
      // Highest score first; on a tie the longer span ("strength save" over "strength").
      found.sort((a, b) => b.score - a.score || (b.end - b.start) - (a.end - a.start));
      const taken = new Array(toks.length).fill(false);
      const out = [];
      for (const f of found) {
        let free = true;
        for (let k = f.start; k < f.end; k++) if (taken[k]) free = false;
        if (!free) continue;
        for (let k = f.start; k < f.end; k++) taken[k] = true;
        out.push(f);
      }
      return out.sort((a, b) => a.start - b.start);
    }
  }

  const Fuzzy = { normalize, tokens, stem, editDistance, jaroWinkler, wordScore, similarity, FuzzyIndex, FILLER, QUESTION };
  if (typeof module !== "undefined" && module.exports) module.exports = Fuzzy;
  else root.Fuzzy = Fuzzy;
})(typeof window !== "undefined" ? window : globalThis);
