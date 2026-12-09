#!/usr/bin/env node
"use strict";
// Checks, fixes and formats Tome rules data files (docs/data-format.md).
// The checks are Tome's own (web/static/rules.js), so a file that passes
// here loads in Tome. No dependencies.
//
//   node scripts/lint-data.js FILE...            report problems, with hints
//   node scripts/lint-data.js --fix FILE...      fix what's safe, format, and
//                                                convert format 1 to format 2
//   node scripts/lint-data.js --check FILE...    also fail if a file isn't formatted
//   node scripts/lint-data.js --to jsonl FILE... write a .jsonl copy (or --to json)
//   node scripts/lint-data.js --schema [OUT]     the editor schema (JSON Schema)
//
// Give files that are used together at once: a homebrew file that names
// classes from an SRD file is checked with it.

const fs = require("node:fs");
const path = require("node:path");
const Rules = require("../web/static/rules.js");

const { KINDS, T, ABILITIES, FEAT_CATEGORY, DICE, DAMAGE, INVISIBLE, NAMELESS, suggest, squash, abilityFor } = Rules.spec;
const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const quote = (s) => JSON.stringify(String(s));
const isJSON = (name) => name.toLowerCase().endsWith(".json");

// ---------------------------------------------------------------- format
// One record on one line, with a space after each colon and comma.
function stringify(v) {
  if (Array.isArray(v)) return `[${v.map(stringify).join(", ")}]`;
  if (isObject(v)) return `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${stringify(x)}`).join(", ")}}`;
  return JSON.stringify(v);
}
const fileText = (name, records) => (isJSON(name)
  ? `[\n${records.map((r) => "  " + r).join(",\n")}\n]\n`
  : records.join("\n") + "\n");

// ---------------------------------------------------------------- fixes
// Text without what Tome rejects or a person didn't mean: Windows line
// breaks, tabs, invisible characters, spaces at line ends and around it.
function cleanText(s) {
  return s.replace(/\r\n?/g, "\n").replace(/\t/g, " ")
    .split("").filter((c) => c === "\n" || !INVISIBLE.test(c)).join("")
    .replace(/[  ]+\n/g, "\n").trim();
}

// The value a field most likely meant, if it can be told for sure.
function fixValue(f, v) {
  if (v === null) return undefined;
  switch (f.type) {
    case T.int: case T.number:
      if (typeof v === "string" && /^\s*\d+(\.\d+)?\s*$/.test(v)) v = Number(v);
      return v;
    case T.bool:
      if (typeof v === "string" && /^\s*(true|yes)\s*$/i.test(v)) return true;
      if (typeof v === "string" && /^\s*(false|no)\s*$/i.test(v)) return false;
      return v;
    case T.strings: case T.abilities: {
      if (typeof v === "string") v = [v];
      if (!Array.isArray(v)) return v;
      const one = { ...f, type: f.type === T.abilities ? T.ability : T.string };
      return v.map((x) => fixValue(one, x)).filter((x) => x !== undefined);
    }
    case T.string: case T.ability: case T.dice: case T.roll: {
      if (typeof v === "number" && (f.type === T.string || f.type === T.dice)) v = String(v);
      if (typeof v !== "string") return v;
      v = cleanText(v);
      if (v === "") return undefined;
      if (f.type === T.ability) return abilityFor(v) || v;
      if (f.type === T.dice || f.type === T.roll) {
        const dice = v.toLowerCase().replace(/\s+/g, "");
        return (f.type === T.roll ? DICE : DAMAGE).test(dice) ? dice : v;
      }
      if (f.enum && !f.enum.includes(v)) {
        const same = f.enum.filter((e) => squash(e) === squash(v));
        if (same.length === 1) return same[0];
      }
      return v;
    }
  }
  return v;
}

// fixRecord fixes one record's object; it returns the fixed object and a
// note for each change.
function fixRecord(obj) {
  const notes = [];
  if (!("kind" in obj)) { // "Kind", "KIND", "type"…: the key that says what the record is
    const k = Object.keys(obj).find((x) => squash(x) === "kind");
    if (k) {
      notes.push(`field ${quote(k)} → "kind"`);
      obj = { kind: obj[k], ...obj };
      delete obj[k];
    }
  }
  let kind = obj.kind;
  if (typeof kind === "string" && !Object.hasOwn(KINDS, kind)) {
    const same = Object.keys(KINDS).filter((k) => squash(k) === squash(kind));
    const guess = same.length === 1 ? same : suggest(kind, Object.keys(KINDS));
    if (guess.length === 1) { notes.push(`kind ${quote(kind)} → ${quote(guess[0])}`); kind = guess[0]; }
  }
  if (!Object.hasOwn(KINDS, kind)) return { obj, notes };
  const fields = KINDS[kind];
  const named = !NAMELESS.has(kind);
  const known = [...(named ? ["name"] : []), ...fields.map((f) => f.name)];
  const out = { ...obj, kind };
  // Misspelled field names.
  for (const k of Object.keys(out)) {
    if (k === "kind" || known.includes(k)) continue;
    const free = known.filter((n) => !(n in out));
    const same = free.filter((n) => squash(n) === squash(k));
    const guess = same.length === 1 ? same : suggest(k, free);
    if (guess.length === 1) {
      notes.push(`field ${quote(k)} → ${quote(guess[0])}`);
      out[guess[0]] = out[k];
      delete out[k];
    }
  }
  // Values.
  for (const f of [...(named ? [{ name: "name", type: T.string }] : []), ...fields]) {
    if (!(f.name in out)) continue;
    const before = out[f.name], after = fixValue(f, before);
    if (after === undefined) {
      if (f.required || f.name === "name") continue; // missing either way: say so, don't hide it
      delete out[f.name];
      if (before !== null && before !== "") notes.push(`${f.name}: dropped an empty value`);
    } else if (JSON.stringify(after) !== JSON.stringify(before)) {
      out[f.name] = after;
      notes.push(`${f.name}: ${stringify(before)} → ${stringify(after)}`);
    }
  }
  // The layout: kind, name, then the fields in the format's order.
  const order = ["kind", ...known];
  const sorted = {};
  for (const k of order) if (k in out) sorted[k] = out[k];
  for (const k of Object.keys(out)) if (!(k in sorted)) sorted[k] = out[k];
  return { obj: sorted, notes };
}

// fixFile returns a file's fixed text and its notes ({where, note}), or
// null text if it can't be read as records at all (the checks say why).
function fixFile(name, bytes) {
  const notes = [];
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return { text: null, notes }; }
  if (text.charCodeAt(0) === 0xfeff) { text = text.slice(1); notes.push({ where: 1, note: "removed the byte-order mark" }); }
  if (/\r\n/.test(text)) { text = text.replace(/\r\n/g, "\n"); notes.push({ where: 1, note: "Windows line breaks → \\n" }); }
  let raws;
  if (isJSON(name)) {
    let list;
    try { list = JSON.parse(text); } catch { return { text: null, notes }; }
    if (!Array.isArray(list) || Rules.spec.structure(text, 9)) return { text: null, notes }; // a key twice: which was meant?
    raws = list.map((x, i) => ({ where: i + 1, text: JSON.stringify(x), obj: x }));
  } else {
    raws = text.split("\n").map((line, i) => ({ where: i + 1, text: line })).filter((r) => r.text.trim());
  }
  const out = [];
  for (const raw of raws) {
    let obj = raw.obj;
    if (obj === undefined) { try { obj = JSON.parse(raw.text); } catch { obj = undefined; } }
    // Leave what can't be fixed safely as it is: not JSON, not an object,
    // or a key given twice (which value was meant?).
    if (!isObject(obj) || (!isJSON(name) && Rules.spec.structure(raw.text))) { out.push(raw.text.trim()); continue; }
    const upgraded = Rules.spec.upgrade(obj);
    if (upgraded) notes.push({ where: raw.where, note: `format 1 → format 2${upgraded.length > 1 ? ` (${upgraded.length - 1} class_level records)` : ""}` });
    for (const o of upgraded || [obj]) {
      const fixed = fixRecord(o);
      for (const note of fixed.notes) notes.push({ where: raw.where, note });
      out.push(stringify(fixed.obj));
    }
  }
  return { text: fileText(name, out), notes };
}

// ---------------------------------------------------------------- checks
// Every problem in a set of files, as "file:line: message".
function problems(files) {
  try { Rules.load(files); return []; } catch (err) {
    if (!(err instanceof Rules.LoadError)) throw err;
    return err.problems.map((p) => p.replace(/^(.+?) (?:line|record) (\d+): /, "$1:$2: "));
  }
}

// ---------------------------------------------------------------- schema
// A JSON Schema for a .json file of records, from the format's own
// definitions: editors use it to complete field names and underline
// mistakes as you type.
function schema() {
  const ref = (k) => ({ $ref: `#/$defs/${k}` });
  const value = (f) => {
    const s = (() => {
      switch (f.type) {
        case T.string: return { type: "string", ...(f.enum ? { enum: f.enum } : {}) };
        case T.ability: return { enum: ABILITIES };
        case T.abilities: return { type: "array", items: { enum: ABILITIES } };
        case T.strings: return { type: "array", items: f.enum ? { enum: f.enum } : { type: "string" } };
        case T.dice: return { type: "string", pattern: DAMAGE.source };
        case T.roll: return { type: "string", pattern: DICE.source };
        case T.int: return { type: "integer", minimum: f.min ?? 0, maximum: f.max ?? 1e9 };
        case T.number: return { type: "number", minimum: 0 };
        case T.bool: return { type: "boolean" };
      }
      throw new Error(`no schema for ${f.type}`);
    })();
    return f.required ? s : { anyOf: [s, { type: "null" }] };
  };
  const $defs = {};
  for (const [kind, fields] of Object.entries(KINDS)) {
    const named = !NAMELESS.has(kind);
    $defs[kind] = {
      description: `A ${kind} record: see https://github.com/ashahide/tome/blob/main/docs/data-format.md`,
      type: "object",
      additionalProperties: false,
      required: ["kind", ...(named ? ["name"] : []), ...fields.filter((f) => f.required).map((f) => f.name)],
      properties: {
        kind: { const: kind },
        ...(named ? { name: { type: "string", minLength: 1 } } : {}),
        ...Object.fromEntries(fields.map((f) => [f.name, value(f)])),
      },
    };
  }
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "https://github.com/ashahide/tome/raw/main/docs/data-format.schema.json",
    title: `Tome rules data (format ${Rules.FORMAT_VERSION})`,
    description: "A .json file of Tome rules data: an array of records. Made by scripts/lint-data.js --schema from web/static/rules.js.",
    type: "array",
    items: {
      type: "object",
      required: ["kind"],
      properties: { kind: { enum: Object.keys(KINDS) } },
      allOf: Object.keys(KINDS).map((k) => ({ if: { properties: { kind: { const: k } } }, then: ref(k) })),
    },
    $defs,
  };
}

// ---------------------------------------------------------------- main
const USAGE = `usage: node scripts/lint-data.js [--fix] [--check] [--to json|jsonl] FILE...
       node scripts/lint-data.js --schema [OUT]`;

function main(argv) {
  const args = [], opts = { fix: false, check: false, to: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--fix") opts.fix = true;
    else if (a === "--check") opts.check = true;
    else if (a === "--to") opts.to = argv[++i];
    else if (a === "--schema") {
      const text = JSON.stringify(schema(), null, 2) + "\n";
      if (argv[i + 1]) { fs.writeFileSync(argv[i + 1], text); console.log(`wrote ${argv[i + 1]}`); } else process.stdout.write(text);
      return 0;
    } else if (a === "-h" || a === "--help") { console.log(USAGE); return 0; }
    else if (a.startsWith("-")) { console.error(`unknown option ${a}\n${USAGE}`); return 2; }
    else args.push(a);
  }
  if (!args.length || (opts.to && !["json", "jsonl"].includes(opts.to))) { console.error(USAGE); return 2; }

  const files = args.map((p) => ({ path: p, name: path.basename(p), data: fs.readFileSync(p) }));
  const fixed = files.map((f) => fixFile(f.name, f.data));
  // Tome stops at a byte-order mark; here the records are checked as well,
  // so every problem is listed at once.
  const unmarked = files.map((f) => ({ name: f.name, data: f.data[0] === 0xef && f.data[1] === 0xbb && f.data[2] === 0xbf ? f.data.subarray(3) : f.data }));
  const before = [...new Set([...problems(files), ...problems(unmarked)])];

  // What fixing would give, for --fix and --to, and for saying what --fix can do.
  const after = files.map((f, i) => {
    const target = opts.to ? f.path.replace(/\.jsonl?$/i, "") + "." + opts.to : f.path;
    const name = path.basename(target);
    // Converting to another kind of file: write the records in that layout.
    let text = fixed[i].text;
    if (text !== null && opts.to && isJSON(name) !== isJSON(f.name)) {
      const records = isJSON(f.name) ? JSON.parse(text).map(stringify) : text.split("\n").filter(Boolean);
      text = fileText(name, records);
    }
    return { ...f, target, name, text };
  });
  const fixable = after.map((f) => ({ name: f.name, data: f.text ?? f.data }));
  const left = problems(fixable);

  let status = 0;
  if (opts.fix || opts.to) {
    for (const [i, f] of after.entries()) {
      for (const n of fixed[i].notes) console.log(`${f.path}:${n.where}: fixed: ${n.note}`);
      if (f.text === null) { console.log(`${f.path}: not changed: it can't be read as records (see below)`); continue; }
      if (opts.to && f.target !== f.path && fs.existsSync(f.target)) {
        console.error(`${f.target}: already exists; not overwritten`);
        status = 1;
        continue;
      }
      if (f.target !== f.path || f.text !== f.data.toString("utf8")) {
        fs.writeFileSync(f.target, f.text);
        console.log(`wrote ${f.target}`);
      }
    }
    for (const p of left) console.log(p);
    console.log(left.length ? `${left.length} problem${left.length > 1 ? "s" : ""} left to fix by hand.` : "No problems.");
    return left.length || status ? 1 : 0;
  }

  for (const p of before) console.log(p);
  const unformatted = after.filter((f) => f.text !== null && f.text !== f.data.toString("utf8"));
  const canFix = before.length - left.length;
  const summary = [before.length ? `${before.length} problem${before.length > 1 ? "s" : ""}.` : "No problems."];
  if (canFix > 0) summary.push(`--fix fixes ${canFix === before.length ? "them all" : canFix}.`);
  if (unformatted.length) {
    summary.push(`${unformatted.map((f) => f.path).join(", ")} ${unformatted.length > 1 ? "aren't" : "isn't"} in the standard layout${canFix > 0 ? "" : " (--fix formats it)"}.`);
  }
  console.log(summary.join(" "));
  return before.length || (opts.check && unformatted.length) ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { fixFile, fixRecord, schema, problems, stringify, main };
