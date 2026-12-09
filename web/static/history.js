"use strict";

/* Tome character history: the saved versions a sheet file carries.
 *
 * In memory, versions are newest first, each with the whole character
 * (`data`: no portrait, id or timestamps). In the file, the newest keeps
 * `data` and each older one only the top-level fields that differ from the
 * version after it (`delta`), so replaying the deltas from the newest down
 * rebuilds any of them.
 */
const History = (() => {
  // Saves closer together than WINDOW_MS fold into one version; a file keeps
  // its newest MAX_VERSIONS.
  const WINDOW_MS = 3 * 60 * 1000;
  const MAX_VERSIONS = 50;
  const BASELINE = "Before history began";

  const pad = (n) => String(n).padStart(2, "0");
  // "2026-12-06 15:04:05" in local time.
  const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const parseStamp = (s) => {
    const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(s || "");
    return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
  };

  // The character as history keeps it: no portrait, id or timestamps.
  function versionData(c) {
    const out = JSON.parse(JSON.stringify(c ?? {}));
    delete out.portrait;
    delete out.id;
    delete out.updated_at;
    return out;
  }

  const same = (x, y) => JSON.stringify(canonical(x)) === JSON.stringify(canonical(y));
  // Key order doesn't matter when comparing.
  function canonical(v) {
    if (Array.isArray(v)) return v.map(canonical);
    if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
    return v;
  }
  const isEmpty = (v) => v == null || v === "" || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);
  const isList = (v) => v == null || Array.isArray(v);
  const isMap = (v) => v == null || (typeof v === "object" && !Array.isArray(v));
  const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  // keyed indexes a list by each element's name (or class, or skill). Lists of
  // plain strings are keyed by the strings; anything else isn't named.
  function keyed(list) {
    const m = new Map();
    for (const [i, e] of (list || []).entries()) {
      if (typeof e === "string") { m.set(e, true); continue; }
      if (!e || typeof e !== "object" || Array.isArray(e)) return null;
      let k = ["name", "class", "skill"].map((f) => e[f]).find((s) => typeof s === "string" && s !== "") || "";
      if (!k) return null;
      if (m.has(k)) k = `${k} (${i + 1})`;
      m.set(k, e);
    }
    return m;
  }

  function short(v) {
    if (v == null) return "";
    const s = String(v).split(/\s+/).filter(Boolean).join(" ");
    const chars = [...s];
    return chars.length > 40 ? chars.slice(0, 39).join("") + "…" : s;
  }

  function diffField(field, x, y) {
    const ch = { field };
    if (isList(x) && isList(y)) {
      const xk = keyed(x), yk = keyed(y);
      if (xk && yk) {
        const added = [], removed = [], changed = [];
        for (const [k, v] of yk) {
          if (!xk.has(k)) added.push(k);
          else if (!same(xk.get(k), v)) changed.push(k);
        }
        for (const k of xk.keys()) if (!yk.has(k)) removed.push(k);
        if (added.length) ch.added = added.sort(byText);
        if (removed.length) ch.removed = removed.sort(byText);
        if (changed.length) ch.changed = changed.sort(byText);
        return ch;
      }
      ch.from = String((x || []).length); // a count, e.g. casts
      ch.to = String((y || []).length);
      return ch;
    }
    if (isMap(x) && isMap(y)) {
      const keys = new Set([...Object.keys(y || {}), ...Object.keys(x || {})]);
      const changed = [...keys].filter((k) => !same((x || {})[k], (y || {})[k])).sort(byText);
      if (changed.length) ch.changed = changed;
      return ch;
    }
    const from = short(x), to = short(y);
    if (from) ch.from = from;
    if (to) ch.to = to;
    return ch;
  }

  // diff lists the top-level fields that differ between two versions' data.
  // No earlier version gives no changes.
  function diff(a, b) {
    if (a == null) return [];
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b || {})])].sort(byText);
    return keys.filter((k) => !same(a[k], b?.[k]) && !(isEmpty(a[k]) && isEmpty(b?.[k]))).map((k) => diffField(k, a[k], b?.[k]));
  }

  // record adds a save to the history (newest first) and returns the new
  // list. The first save also records `before`, the character as it was
  // before history began.
  function record(versions, character, label = "", now = new Date(), before = null) {
    let list = versions.map((v) => ({ ...v }));
    if (!list.length && before) list = record([], before, BASELINE, now, null).map((v) => ({ ...v, baseline: true }));
    const cur = versionData(character);
    const at = stamp(now);
    const last = list[0];
    // Fold into the newest version: an unlabelled edit within the window.
    if (last && !label && !last.label && !last.baseline) {
      const started = parseStamp(last.started_at);
      if (started && now - started < WINDOW_MS) {
        const prev = list[1]?.data ?? null;
        const changes = diff(prev, cur);
        if (list.length > 1 && !changes.length) return list.slice(1); // edited back to the version before
        list[0] = { ...last, saved_at: at, changes, data: cur };
        return list;
      }
    }
    let changes = [];
    if (last) {
      changes = diff(last.data, cur);
      if (!changes.length && !label) return list; // nothing changed
    }
    list.unshift({ version: last ? last.version + 1 : 1, started_at: at, saved_at: at, label, changes, data: cur });
    return list.slice(0, MAX_VERSIONS);
  }

  // fromFile reads a file's history ({versions: [...]} with data and deltas)
  // into whole versions.
  function fromFile(fh) {
    const out = [];
    let data = null;
    // A file can come from anyone: skip anything that isn't a version, and
    // keep only the shape diff gives each change.
    const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
    const cleanChange = (c) => {
      const out = { field: c.field };
      for (const k of ["from", "to"]) if (k in c) out[k] = c[k] == null ? "" : String(c[k]);
      for (const k of ["added", "removed", "changed"]) if (k in c) out[k] = Array.isArray(c[k]) ? c[k].map(String) : [];
      return out;
    };
    for (const v of Array.isArray(fh?.versions) ? fh.versions : []) {
      if (!isObject(v)) break;
      if (isObject(v.data)) data = JSON.parse(JSON.stringify(v.data));
      else if (data && isObject(v.delta)) {
        data = { ...data };
        for (const [k, x] of Object.entries(v.delta)) {
          if (x === null) delete data[k];
          else data[k] = x;
        }
      } else break; // a delta with nothing to apply it to: stop there
      const { delta: _d, data: _x, ...meta } = v;
      out.push({ ...meta, label: typeof meta.label === "string" ? meta.label : "",
        changes: Array.isArray(meta.changes) ? meta.changes.filter((c) => isObject(c) && typeof c.field === "string").map(cleanChange) : [], data });
    }
    return out;
  }

  // toFile writes whole versions as the file keeps them.
  function toFile(versions) {
    let newer = null;
    return {
      versions: versions.map((v) => {
        const { data, baseline, ...meta } = v;
        let out;
        if (!newer) out = { ...meta, data };
        else {
          const delta = {};
          for (const [k, x] of Object.entries(data)) if (!same(newer[k], x)) delta[k] = x;
          for (const k of Object.keys(newer)) if (!(k in data)) delta[k] = null;
          out = { ...meta, delta };
        }
        if (baseline) out.baseline = true;
        newer = data;
        return out;
      }),
    };
  }

  return { WINDOW_MS, MAX_VERSIONS, BASELINE, stamp, versionData, diff, record, fromFile, toFile };
})();

if (typeof module !== "undefined" && module.exports) module.exports = History;
