"use strict";

/* Tome rules data: reading, checking and indexing data files.
 *
 * The format is documented in docs/data-format.md. load() checks one or more
 * files (every problem is reported, with its file and line) and returns the
 * records; build() turns records into what the sheet looks things up in:
 *   ref      a compact summary (names, numbers, lists) for menus and math
 *   offline  every rules row, keyed "kind/name" in lower case, plus the
 *            class and subclass features
 *   sources  each file's source record, for the attribution footer
 */
const Rules = (() => {
  const FORMAT_VERSION = 1;
  const MAX_FILE_BYTES = 50 << 20;
  const MAX_STRING_BYTES = 50000;

  // Field types.
  const T = {
    string: "string", int: "int", number: "number", bool: "bool", strings: "strings",
    ability: "ability", abilities: "abilities", levelInts: "levelInts", slots: "slots",
    levelCounts: "levelCounts", levelDice: "levelDice", skillChoices: "skillChoices",
    featGrants: "featGrants", dice: "dice",
  };
  const req = (name, type) => ({ name, type, required: true });
  const opt = (name, type) => ({ name, type, required: false });
  const oneOf = (f, ...values) => ({ ...f, enum: values });
  const between = (f, min, max) => ({ ...f, min, max });

  // The codes the sheet uses, by the format's values.
  const ITEM_CATEGORIES = {
    melee_weapon: ["M", "Melee Weapon"], ranged_weapon: ["R", "Ranged Weapon"], ammunition: ["A", "Ammunition"],
    light_armor: ["LA", "Light Armor"], medium_armor: ["MA", "Medium Armor"], heavy_armor: ["HA", "Heavy Armor"],
    shield: ["S", "Shield"], adventuring_gear: ["G", "Adventuring Gear"], tools: ["T", "Tools"],
    artisans_tools: ["AT", "Artisan's Tools"], gaming_set: ["GS", "Gaming Set"], instrument: ["INS", "Instrument"],
    spellcasting_focus: ["SCF", "Spellcasting Focus"], food_and_drink: ["FD", "Food and Drink"],
    mount: ["MNT", "Mount"], tack_and_harness: ["TAH", "Tack and Harness"], vehicle: ["VEH", "Vehicle"],
  };
  const ITEM_PROPERTIES = {
    ammunition: "A", finesse: "F", heavy: "H", light: "L", loading: "LD", reach: "R",
    thrown: "T", two_handed: "2H", versatile: "V",
  };
  const SIZES = { medium: "M", small: "S", "small or medium": "S/M" };
  const FEAT_CATEGORIES = { origin: "Origin", general: "General", fighting_style: "Fighting Style", epic_boon: "Epic Boon" };
  const CLASS_CASTER = { full: "full", half: "half-up", third: "1/3", pact: "pact" };
  const SUBCLASS_CASTER = { full: "full", half: "1/2", third: "1/3", pact: "pact" };
  const ATTACK_CODES = { melee: "M", ranged: "R" };
  const ABILITY_FULL = { str: "strength", dex: "dexterity", con: "constitution", int: "intelligence", wis: "wisdom", cha: "charisma" };
  const ABILITIES = Object.keys(ABILITY_FULL);

  const sortedKeys = (m) => Object.keys(m).sort();
  const CASTER = ["full", "half", "third", "pact"];
  const FEAT_CATEGORY = ["origin", "general", "fighting_style", "epic_boon"];

  // Every kind of record and its fields. "kind" and, except for source,
  // "name" are required in every record and not listed here.
  const KINDS = {
    source: [req("title", T.string), opt("version", T.string), req("license", T.string),
      opt("attribution", T.string), opt("url", T.string)],
    class: [between(req("hit_die", T.int), 4, 20), opt("saves", T.abilities), opt("spellcasting_ability", T.ability),
      oneOf(opt("caster_progression", T.string), ...CASTER), opt("subclass_title", T.string),
      oneOf(opt("armor_training", T.strings), "light", "medium", "heavy", "shield"),
      opt("weapon_proficiencies", T.strings), opt("tool_proficiencies", T.strings),
      opt("skill_choices", T.skillChoices), opt("spell_slots", T.slots), opt("prepared_spells", T.levelInts),
      opt("cantrips", T.levelInts), opt("weapon_masteries", T.levelCounts), opt("feat_grants", T.featGrants),
      opt("text", T.string)],
    subclass: [req("class", T.string), opt("short_name", T.string), oneOf(opt("caster_progression", T.string), ...CASTER),
      opt("spellcasting_ability", T.ability), opt("text", T.string)],
    class_feature: [req("class", T.string), opt("subclass", T.string), between(req("level", T.int), 1, 20), opt("text", T.string)],
    species: [oneOf(opt("size", T.string), ...sortedKeys(SIZES)), opt("speed", T.int), opt("darkvision", T.int),
      opt("creature_type", T.string), opt("text", T.string)],
    species_variant: [req("species", T.string), opt("text", T.string)],
    background: [opt("ability_scores", T.abilities), opt("feat", T.string), opt("skills", T.strings), opt("tools", T.strings),
      opt("text", T.string)],
    feat: [oneOf(opt("category", T.string), ...FEAT_CATEGORY), opt("repeatable", T.bool), opt("prerequisite", T.string),
      opt("ability_increase", T.string), opt("text", T.string)],
    optional_feature: [req("feature_type", T.string), opt("prerequisite", T.string), opt("text", T.string)],
    spell: [between(req("level", T.int), 0, 9), opt("school", T.string), opt("casting_time", T.string), opt("range", T.string),
      opt("components", T.string), opt("duration", T.string), opt("concentration", T.bool), opt("ritual", T.bool),
      opt("classes", T.strings), opt("text", T.string), oneOf(opt("attack", T.string), "melee", "ranged"),
      opt("saves", T.abilities), opt("damage_types", T.strings), opt("conditions", T.strings), opt("heals", T.bool),
      opt("cantrip_dice", T.levelDice)],
    item: [oneOf(req("category", T.string), ...sortedKeys(ITEM_CATEGORIES)), opt("weight", T.number), opt("cost_cp", T.int),
      oneOf(opt("weapon_category", T.string), "simple", "martial"), opt("damage", T.dice), opt("versatile_damage", T.dice),
      opt("damage_type", T.string), oneOf(opt("properties", T.strings), ...sortedKeys(ITEM_PROPERTIES)), opt("mastery", T.string),
      opt("range", T.string), opt("ac", T.int), opt("stealth_disadvantage", T.bool), opt("strength_requirement", T.int),
      opt("text", T.string)],
    weapon_mastery: [opt("text", T.string)],
    skill: [req("ability", T.ability), opt("text", T.string)],
    condition: [opt("text", T.string)],
    language: [oneOf(opt("type", T.string), "standard", "rare"), opt("typical_speakers", T.string), opt("script", T.string)],
  };

  const DICE = /^[1-9][0-9]?d(4|6|8|10|12|20|100)$/;
  const DAMAGE = /^([1-9][0-9]?d(4|6|8|10|12|20|100)|[0-9]{1,3})$/; // dice or a flat number
  const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}�]/u;
  const utf8Length = (s) => new TextEncoder().encode(s).length;
  const quote = (s) => JSON.stringify(String(s));
  const hex = (c) => "U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0");

  // How names match: case, spacing and punctuation don't count.
  const norm = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{Nd}]/gu, "");

  class Problem extends Error {}
  const fail = (msg) => { throw new Problem(msg); };

  // checkText allows printable text, line breaks and nothing else invisible.
  function checkText(s) {
    if (utf8Length(s) > MAX_STRING_BYTES) fail(`text longer than ${MAX_STRING_BYTES} bytes`);
    for (const c of s) {
      if (c !== "\n" && INVISIBLE.test(c)) fail(`contains an invisible or control character (${hex(c)})`);
    }
  }

  const isWhole = (x) => typeof x === "number" && Number.isInteger(x) && Math.abs(x) <= 1e9;
  const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

  // checkValue checks one field's value and returns it, or undefined if the
  // field is absent or null.
  function checkValue(f, v) {
    if (v === undefined || v === null) return undefined;
    const notOneOf = (s) => f.enum && !f.enum.includes(s);
    switch (f.type) {
      case T.string: case T.ability: case T.dice: {
        if (typeof v !== "string") fail("want a string");
        checkText(v);
        if (f.type === T.ability && !ABILITIES.includes(v)) fail(`${quote(v)} is not an ability (str, dex, con, int, wis, cha)`);
        if (f.type === T.dice && !DAMAGE.test(v)) fail(`${quote(v)} is not dice like 1d8, or a number`);
        if (notOneOf(v)) fail(`${quote(v)} is not one of ${f.enum.join(", ")}`);
        return v.trim() === "" ? undefined : v;
      }
      case T.int: {
        if (!isWhole(v)) fail("want a whole number");
        if ((f.min || f.max) && (v < f.min || v > f.max)) fail(`${v} is not between ${f.min} and ${f.max}`);
        if (!f.min && !f.max && v < 0) fail(`${v} is negative`);
        return v;
      }
      case T.number:
        if (typeof v !== "number" || v < 0) fail("want a non-negative number");
        return v;
      case T.bool:
        if (typeof v !== "boolean") fail("want true or false");
        return v;
      case T.strings: case T.abilities: {
        if (!Array.isArray(v) || v.some((s) => typeof s !== "string")) fail("want an array of strings");
        for (const s of v) {
          checkText(s);
          if (f.type === T.abilities && !ABILITIES.includes(s)) fail(`${quote(s)} is not an ability (str, dex, con, int, wis, cha)`);
          if (notOneOf(s)) fail(`${quote(s)} is not one of ${f.enum.join(", ")}`);
        }
        return [...v];
      }
      case T.levelInts: {
        if (!Array.isArray(v) || v.length !== 20) fail("want an array of 20 numbers, one per class level");
        return v.map((n, i) => (isWhole(n) && n >= 0 ? n : fail(`level ${i + 1}: want a whole number, 0 or more`)));
      }
      case T.slots: {
        if (!Array.isArray(v) || v.length !== 20 || v.some((row) => !Array.isArray(row))) fail("want 20 arrays (one per class level) of 9 numbers");
        return v.map((row, i) => {
          if (row.length !== 9) fail(`level ${i + 1}: want 9 numbers, slots for spell levels 1-9`);
          return row.map((n) => (isWhole(n) && n >= 0 ? n : fail(`level ${i + 1}: want whole numbers, 0 or more`)));
        });
      }
      case T.levelCounts: case T.levelDice: {
        if (!isObject(v)) fail('want an object like {"1": ...}');
        const out = {};
        for (const [k, x] of Object.entries(v)) {
          const lvl = Number(k);
          if (!/^[1-9][0-9]?$/.test(k) || lvl < 1 || lvl > 20) fail(`${quote(k)} is not a level from 1 to 20`);
          if (f.type === T.levelCounts) out[k] = isWhole(x) && x >= 0 ? x : fail(`level ${k}: want a whole number`);
          else out[k] = typeof x === "string" && DICE.test(x) ? x : fail(`level ${k}: want dice like 1d8`);
        }
        return out;
      }
      case T.skillChoices: {
        const bad = () => fail('want {"count": n, "from": [skill names]}, or just {"count": n} for any skill');
        if (!isObject(v) || Object.keys(v).some((k) => k !== "count" && k !== "from")) bad();
        if (!isWhole(v.count) || v.count < 1) bad();
        if (v.from != null && (!Array.isArray(v.from) || v.from.some((s) => typeof s !== "string"))) bad();
        const out = { count: v.count };
        if (v.from != null) out.from = [...v.from];
        return out;
      }
      case T.featGrants: {
        if (!Array.isArray(v) || v.some((g) => !isObject(g) || Object.keys(g).some((k) => k !== "level" && k !== "category"))) {
          fail('want [{"level": n, "category": c}]');
        }
        return v.map((g) => {
          if (!isWhole(g.level) || g.level < 1 || g.level > 20 || !FEAT_CATEGORY.includes(g.category)) {
            fail(`want a level from 1 to 20 and a category: ${FEAT_CATEGORY.join(", ")}`);
          }
          return { level: g.level, category: g.category };
        });
      }
    }
    return fail("unknown field type");
  }

  // JSON.parse keeps the last of two equal keys without a word; this scans
  // the text for them, and for nesting deeper than 8. The text has already
  // parsed, so it is well formed.
  function checkStructure(text, maxDepth = 8) {
    const stack = [];
    let i = 0;
    while (i < text.length) {
      const c = text[i];
      if (c === '"') {
        let j = i + 1;
        while (text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
        const top = stack[stack.length - 1];
        if (top && top.keys && top.expectKey) {
          const key = JSON.parse(text.slice(i, j + 1));
          if (top.keys.has(key)) fail(`key ${quote(key)} appears twice`);
          top.keys.add(key);
          top.expectKey = false;
        }
        i = j + 1;
        continue;
      }
      if (c === "{" || c === "[") {
        if (stack.length > maxDepth) fail("nested too deeply");
        stack.push(c === "{" ? { keys: new Set(), expectKey: true } : {});
      } else if (c === "}" || c === "]") stack.pop();
      else if (c === ",") { const top = stack[stack.length - 1]; if (top?.keys) top.expectKey = true; }
      i++;
    }
  }

  function parseRecord(text) {
    let obj;
    try { obj = JSON.parse(text); } catch (err) { fail(`not a JSON object: ${err.message}`); }
    if (!isObject(obj)) fail("not a JSON object");
    checkStructure(text);
    const kind = obj.kind;
    if (typeof kind !== "string" || !kind) fail('missing "kind"');
    const fields = Object.hasOwn(KINDS, kind) ? KINDS[kind] : null;
    if (!fields) fail(`unknown kind ${quote(kind)}`);
    const r = { kind, name: "", fields: {} };
    if (kind !== "source") {
      let name;
      try { name = checkValue({ name: "name", type: T.string }, obj.name); } catch { name = undefined; }
      if (name === undefined) fail(`${kind}: missing "name"`);
      r.name = name;
    }
    const known = new Set(["kind", ...(kind !== "source" ? ["name"] : []), ...fields.map((f) => f.name)]);
    for (const f of fields) {
      let v;
      try { v = checkValue(f, obj[f.name]); } catch (err) {
        if (err instanceof Problem) fail(`${kind} ${quote(r.name)}: ${f.name}: ${err.message}`);
        throw err;
      }
      if (v === undefined) {
        if (f.required) fail(`${kind} ${quote(r.name)}: missing ${quote(f.name)}`);
        continue;
      }
      r.fields[f.name] = v;
    }
    const unknown = Object.keys(obj).filter((k) => !known.has(k)).sort();
    if (unknown.length) fail(`${kind} ${quote(r.name)}: unknown field ${unknown.join(", ")}`);
    return r;
  }

  // decode turns a file's bytes (or text) into text: UTF-8, no byte-order mark.
  function decode(name, data) {
    if (typeof data === "string") {
      if (data.charCodeAt(0) === 0xfeff) fail(`${name}: starts with a byte-order mark`);
      return data;
    }
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (bytes.length > MAX_FILE_BYTES) fail(`${name}: larger than ${MAX_FILE_BYTES >> 20} MiB`);
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) fail(`${name}: starts with a byte-order mark`);
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch { return fail(`${name}: not valid UTF-8`); }
  }

  // parse reads the records of one file: a JSON array (.json) or one object
  // per line (.jsonl). Every problem found is returned, with its line.
  function parse(name, data) {
    let text;
    try { text = decode(name, data); } catch (err) { if (err instanceof Problem) return { records: [], problems: [err.message] }; throw err; }
    if (utf8Length(text) > MAX_FILE_BYTES) return { records: [], problems: [`${name}: larger than ${MAX_FILE_BYTES >> 20} MiB`] };
    const isArray = name.toLowerCase().endsWith(".json");
    let raws = [];
    if (isArray) {
      let list;
      try { list = JSON.parse(text); } catch (err) { return { records: [], problems: [`${name}: not a JSON array of records: ${err.message}`] }; }
      if (!Array.isArray(list)) return { records: [], problems: [`${name}: not a JSON array of records`] };
      raws = list.map((x, i) => ({ text: JSON.stringify(x), line: i + 1 }));
      // Duplicate keys vanish in JSON.parse above: check the file's own text.
      try { checkStructure(text, 9); } catch (err) {
        if (err instanceof Problem) return { records: [], problems: [`${name}: ${err.message}`] };
        throw err;
      }
    } else {
      text.split("\n").forEach((line, i) => { if (line.trim()) raws.push({ text: line, line: i + 1 }); });
    }
    const records = [], problems = [];
    for (const raw of raws) {
      try {
        const r = parseRecord(raw.text);
        r.line = raw.line;
        records.push(r);
      } catch (err) {
        if (!(err instanceof Problem)) throw err;
        problems.push(`${name} ${isArray ? "record" : "line"} ${raw.line}: ${err.message}`);
      }
    }
    return { records, problems };
  }

  // key identifies a record within its kind, for duplicates.
  function key(r) {
    const f = r.fields;
    switch (r.kind) {
      case "subclass": return norm(f.class) + "/" + norm(f.short_name || r.name);
      case "class_feature": return `${norm(f.class)}/${norm(f.subclass)}/${norm(r.name)}/${f.level}`;
      case "species_variant": return norm(f.species) + "/" + norm(r.name);
      case "optional_feature": return norm(f.feature_type) + "/" + norm(r.name);
    }
    return norm(r.name);
  }

  // featRef finds the feat a background's feat refers to: the longest feat
  // name the printed text starts with ("Magic Initiate (Cleric)").
  function featRef(printed, feats) {
    let best = "";
    const p = norm(printed);
    for (const f of feats) {
      const n = norm(f);
      if (n && p.startsWith(n) && f.length > best.length) best = f;
    }
    return best;
  }

  const where = (r) => `${r.file} line ${r.line}`;

  // crossCheck finds duplicates and references to records that don't exist.
  function crossCheck(all) {
    const problems = [], seen = new Map(), names = {}, subclasses = new Set(), feats = [];
    for (const r of all) {
      const k = r.kind + ":" + key(r);
      if (seen.has(k)) {
        problems.push(`${where(r)}: ${r.kind} ${quote(r.name)} is already defined at ${where(seen.get(k))}`);
        continue;
      }
      seen.set(k, r);
      (names[r.kind] ||= new Set()).add(norm(r.name));
      if (r.kind === "subclass") {
        subclasses.add(key(r));
        subclasses.add(norm(r.fields.class) + "/" + norm(r.name));
      } else if (r.kind === "feat") feats.push(r.name);
    }
    const has = (kind, name) => !!names[kind]?.has(norm(name));
    const missing = (r, what, name) => problems.push(`${where(r)}: ${r.kind} ${quote(r.name)} refers to ${what} ${quote(name)}, which isn't defined`);
    for (const r of all) {
      const f = r.fields;
      switch (r.kind) {
        case "subclass": if (!has("class", f.class)) missing(r, "class", f.class); break;
        case "class_feature":
          if (!has("class", f.class)) missing(r, "class", f.class);
          else if (f.subclass && !subclasses.has(norm(f.class) + "/" + norm(f.subclass))) missing(r, "subclass", f.subclass);
          break;
        case "species_variant": if (!has("species", f.species)) missing(r, "species", f.species); break;
        case "spell": for (const c of f.classes || []) if (!has("class", c)) missing(r, "class", c); break;
        case "item": if (f.mastery && !has("weapon_mastery", f.mastery)) missing(r, "weapon mastery", f.mastery); break;
        case "background": if (f.feat && !featRef(f.feat, feats)) missing(r, "feat", f.feat); break;
        case "class": for (const s of f.skill_choices?.from || []) if (!has("skill", s)) missing(r, "skill", s); break;
      }
    }
    return problems;
  }

  // load checks files ([{name, data}], data as bytes or text). It returns
  // {records, sources} or throws a LoadError listing every problem.
  class LoadError extends Error {
    constructor(problems) {
      const show = 50;
      const lines = problems.slice(0, show).map((p) => "\n  " + p);
      if (problems.length > show) lines.push(`\n  ... and ${problems.length - show} more`);
      super(`${problems.length} problem(s) in the data, nothing loaded:` + lines.join(""));
      this.problems = problems;
    }
  }

  function load(files) {
    if (!files.length) throw new LoadError(["no data files given"]);
    const problems = [], records = [], sources = [];
    for (const file of files) {
      const { records: recs, problems: errs } = parse(file.name, file.data);
      problems.push(...errs);
      const srcs = recs.filter((r) => r.kind === "source");
      for (const extra of srcs.slice(1)) problems.push(`${file.name} line ${extra.line}: a second source record (one per file)`);
      const src = srcs[srcs.length - 1];
      if (!src) {
        if (!errs.length) problems.push(`${file.name}: no source record ({"kind": "source", "title": ..., "license": ...})`);
        continue;
      }
      const s = src.fields;
      const rest = recs.filter((r) => r.kind !== "source");
      sources.push({ title: s.title, version: s.version ?? null, license: s.license, attribution: s.attribution ?? null,
        url: s.url ?? null, file: file.name.split(/[\\/]/).pop(), records: rest.length });
      for (const r of rest) records.push({ ...r, file: file.name, source: s.title });
    }
    problems.push(...crossCheck(records));
    if (problems.length) throw new LoadError(problems);
    return { format: FORMAT_VERSION, sources, records };
  }

  // check re-checks the rules data a sheet file keeps (what load returned when
  // the files were chosen). A sheet file can come from anyone, so it gets
  // every check load makes: the records are written back out as the files
  // they came from and loaded again. Returns the data as load gives it, or
  // null for none; throws LoadError.
  function check(data) {
    if (data == null) return null;
    const bad = (why) => new LoadError([`the sheet's rules data ${why}`]);
    if (!isObject(data) || data.format !== FORMAT_VERSION) throw bad(`isn't in data format ${FORMAT_VERSION}`);
    if (!Array.isArray(data.sources) || !Array.isArray(data.records)) throw bad("is incomplete");
    const base = (name) => String(name ?? "").split(/[\\/]/).pop();
    const files = data.sources.map((s, i) => {
      if (!isObject(s)) throw bad(`has a damaged source (${i + 1})`);
      const head = { kind: "source" };
      for (const k of ["title", "version", "license", "attribution", "url"]) if (s[k] != null) head[k] = s[k];
      return { name: base(s.file) || `rules-${i + 1}.jsonl`, title: s.title, out: [head] };
    });
    for (const r of data.records) {
      if (!isObject(r) || !isObject(r.fields) || r.kind === "source") throw bad("has a damaged record");
      const f = files.find((x) => x.title === r.source && x.name === base(r.file));
      if (!f) throw bad(`has a record (${r.kind} ${quote(String(r.name))}) from no source it keeps`);
      f.out.push({ ...r.fields, kind: r.kind, name: r.name });
    }
    return load(files.map((f) => ({ name: f.name,
      data: f.name.toLowerCase().endsWith(".json") ? JSON.stringify(f.out) : f.out.map((x) => JSON.stringify(x)).join("\n") })));
  }

  // ---------------------------------------------------------------- rows
  // Each record becomes a row with the columns the sheet reads (the same
  // for every row of a kind; absent values are null).
  const COLUMNS = {
    skills: ["name", "ability", "text", "source"],
    conditions: ["name", "text", "source"],
    languages: ["name", "type", "typical_speakers", "script", "source"],
    species: ["name", "size", "speed", "darkvision", "creature_type", "text", "source"],
    species_variants: ["species", "name", "text", "source"],
    backgrounds: ["name", "abilities", "feat", "feat_ref", "skills", "tools", "text", "source"],
    feats: ["name", "category", "repeatable", "prerequisite", "ability_text", "text", "source"],
    optional_features: ["name", "kind", "prerequisite", "text", "source"],
    classes: ["name", "hit_die", "saves", "spellcasting_ability", "caster_progression", "subclass_title", "armor", "weapons",
      "tools", "skill_choices", "spell_slots", "prepared_spells", "cantrips", "weapon_masteries", "feat_grants", "text", "source"],
    subclasses: ["class", "name", "short_name", "caster_progression", "spellcasting_ability", "text", "source"],
    class_features: ["class", "subclass", "name", "level", "text", "source"],
    spells: ["name", "level", "school", "casting_time", "range", "components", "duration", "concentration", "ritual", "classes",
      "text", "attack", "saves", "damage_types", "conditions", "heals", "scaling", "source"],
    items: ["name", "type", "type_name", "weight", "value_cp", "weapon_category", "damage", "damage_versatile", "damage_type",
      "properties", "mastery", "range", "ac", "stealth_disadvantage", "strength_req", "text", "source"],
    weapon_masteries: ["name", "text", "source"],
  };
  const TABLE = {
    skill: "skills", condition: "conditions", language: "languages", species: "species", species_variant: "species_variants",
    background: "backgrounds", feat: "feats", optional_feature: "optional_features", class: "classes", subclass: "subclasses",
    class_feature: "class_features", spell: "spells", item: "items", weapon_mastery: "weapon_masteries",
  };

  // trimSlots drops the spell levels no class level reaches, as the sheet
  // expects (a half caster's rows have 5 entries).
  function trimSlots(slots) {
    let width = 0;
    for (const row of slots) row.forEach((n, j) => { if (n > 0 && j + 1 > width) width = j + 1; });
    return slots.map((row) => row.slice(0, width));
  }

  function row(r, feats, skills) {
    const f = r.fields;
    const s = (k) => f[k] ?? null;
    const list = (k) => (f[k] ? [...f[k]] : []);
    const code = (m, k) => (f[k] ? m[f[k]] : null);
    const lower = (l) => (l || []).map((x) => x.toLowerCase());
    const table = TABLE[r.kind];
    const out = Object.fromEntries(COLUMNS[table].map((c) => [c, null]));
    out.name = r.name;
    out.source = r.source;
    if ("text" in out) out.text = s("text");
    switch (r.kind) {
      case "skill": out.ability = f.ability; break;
      case "language": Object.assign(out, { type: s("type"), typical_speakers: s("typical_speakers"), script: s("script") }); break;
      case "species": Object.assign(out, { size: code(SIZES, "size"), speed: s("speed"), darkvision: s("darkvision"), creature_type: s("creature_type") }); break;
      case "species_variant": out.species = f.species; break;
      case "background":
        Object.assign(out, { abilities: list("ability_scores"), feat: s("feat"), feat_ref: featRef(f.feat || "", feats) || null,
          skills: list("skills"), tools: list("tools") });
        break;
      case "feat":
        Object.assign(out, { category: code(FEAT_CATEGORIES, "category"), repeatable: f.repeatable === true,
          prerequisite: s("prerequisite"), ability_text: s("ability_increase") });
        break;
      case "optional_feature": Object.assign(out, { kind: f.feature_type, prerequisite: s("prerequisite") }); break;
      case "class":
        Object.assign(out, {
          hit_die: f.hit_die, saves: list("saves"), spellcasting_ability: s("spellcasting_ability"),
          caster_progression: code(CLASS_CASTER, "caster_progression"), subclass_title: s("subclass_title"),
          armor: list("armor_training"), weapons: list("weapon_proficiencies"), tools: list("tool_proficiencies"),
          skill_choices: f.skill_choices ? { choose: { count: f.skill_choices.count, from: f.skill_choices.from ?? skills } } : null,
          spell_slots: f.spell_slots ? trimSlots(f.spell_slots) : null,
          prepared_spells: s("prepared_spells"), cantrips: s("cantrips"), weapon_masteries: s("weapon_masteries"),
          feat_grants: s("feat_grants"),
        });
        break;
      case "subclass":
        Object.assign(out, { class: f.class, short_name: f.short_name || r.name,
          caster_progression: code(SUBCLASS_CASTER, "caster_progression"), spellcasting_ability: s("spellcasting_ability") });
        break;
      case "class_feature": Object.assign(out, { class: f.class, subclass: s("subclass"), level: f.level }); break;
      case "spell":
        Object.assign(out, {
          level: f.level, school: s("school"), casting_time: s("casting_time"), range: s("range"), components: s("components"),
          duration: s("duration"), concentration: f.concentration === true, ritual: f.ritual === true, classes: list("classes"),
          attack: code(ATTACK_CODES, "attack"), saves: (f.saves || []).map((a) => ABILITY_FULL[a]),
          damage_types: lower(f.damage_types), conditions: lower(f.conditions), heals: f.heals === true, scaling: s("cantrip_dice"),
        });
        break;
      case "item": {
        const [type, typeName] = ITEM_CATEGORIES[f.category];
        Object.assign(out, {
          type, type_name: typeName, weight: s("weight"), value_cp: s("cost_cp"), weapon_category: s("weapon_category"),
          damage: s("damage"), damage_versatile: s("versatile_damage"), damage_type: s("damage_type"),
          properties: (f.properties || []).map((p) => ITEM_PROPERTIES[p]), mastery: s("mastery"), range: s("range"),
          ac: s("ac"), stealth_disadvantage: f.stealth_disadvantage === true, strength_req: s("strength_requirement"),
        });
        break;
      }
    }
    return { table, row: out };
  }

  // ---------------------------------------------------------------- build

  const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  // Orders rows by keys; null sorts last unless the key says nullsFirst.
  const orderBy = (...keys) => (a, b) => {
    for (const k of keys) {
      const [name, nullsFirst] = Array.isArray(k) ? k : [k, false];
      const x = a[name], y = b[name];
      if (x === y) continue;
      if (x == null) return nullsFirst ? -1 : 1;
      if (y == null) return nullsFirst ? 1 : -1;
      return typeof x === "number" ? x - y : byText(String(x), String(y));
    }
    return 0;
  };
  const pick = (r, ...keys) => Object.fromEntries(keys.map((k) => [k, r[k] ?? null]));

  // The kinds a sheet looks up by name, and the tables they live in.
  const REF_KINDS = ["backgrounds", "classes", "conditions", "feats", "items", "languages", "optional_features",
    "skills", "species", "spells", "weapon_masteries"];

  // build turns loaded data ({records, sources}) into what the sheet uses.
  function build(data) {
    const records = data?.records || [];
    const feats = records.filter((r) => r.kind === "feat").map((r) => r.name);
    const skills = records.filter((r) => r.kind === "skill").map((r) => r.name.toLowerCase()).sort(byText);
    const tables = Object.fromEntries(Object.keys(COLUMNS).map((t) => [t, []]));
    for (const r of records) {
      const { table, row: x } = row(r, feats, skills);
      tables[table].push(x);
    }
    const sorted = (t, ...keys) => [...tables[t]].sort(orderBy(...keys));
    const firstLine = (text) => {
      if (text == null) return null;
      const m = /^[^\n]*?[.!?]/.exec(text);
      return m ? [...m[0]].slice(0, 200).join("") : "";
    };
    const ref = !records.length ? { empty: true } : {
      skills: sorted("skills", "name").map((r) => pick(r, "name", "ability")),
      species: sorted("species", "name").map((s) => ({
        ...pick(s, "name", "size", "speed", "darkvision"),
        variants: sorted("species_variants", "name").filter((v) => v.species === s.name).map((v) => v.name),
      })),
      classes: sorted("classes", "name").map((c) => ({
        ...pick(c, "name", "hit_die", "saves", "spellcasting_ability", "caster_progression", "subclass_title", "armor",
          "weapons", "tools", "skill_choices", "spell_slots", "prepared_spells", "cantrips", "weapon_masteries"),
        subclasses: sorted("subclasses", "name").filter((s) => s.class === c.name)
          .map((s) => pick(s, "name", "short_name", "caster_progression", "spellcasting_ability")),
      })),
      backgrounds: sorted("backgrounds", "name").map((r) => pick(r, "name", "abilities", "feat", "feat_ref", "skills", "tools")),
      feats: sorted("feats", "category", "name").map((r) => pick(r, "name", "category", "repeatable", "prerequisite", "ability_text")),
      optional_features: sorted("optional_features", "kind", "name").map((r) => pick(r, "name", "kind", "prerequisite")),
      // Roll metadata for the Combat page's actions; the dice are the first "NdM" in the text.
      spells: sorted("spells", "level", "name").map((r) => ({
        ...pick(r, "name", "level", "school", "casting_time", "range", "components", "duration", "concentration", "ritual",
          "classes", "attack", "saves", "damage_types", "conditions", "heals", "scaling"),
        dice: r.text == null ? null : (/\d+d\d+/.exec(r.text)?.[0] ?? null),
        summary: firstLine(r.text),
      })),
      items: sorted("items", "name").map((r) => pick(r, "name", "type", "type_name", "weight", "value_cp", "weapon_category",
        "damage", "damage_versatile", "damage_type", "properties", "mastery", "range", "ac", "stealth_disadvantage", "strength_req")),
      weapon_masteries: sorted("weapon_masteries", "name").map((r) => pick(r, "name")),
      languages: sorted("languages", "name").map((r) => pick(r, "name", "type")),
      conditions: sorted("conditions", "name").map((r) => pick(r, "name")),
    };

    // Every row the sheet can look up, keyed as it asks ("kind/name?query",
    // lower case; the first by name wins).
    const refs = {};
    const put = (k, v, overwrite = false) => { k = k.toLowerCase(); if (overwrite || !(k in refs)) refs[k] = v; };
    for (const kind of REF_KINDS) for (const r of sorted(kind, "name")) put(`${kind}/${r.name}`, r);
    for (const v of sorted("species_variants", "name")) put(`species_variants/${v.name}?${new URLSearchParams({ species: v.species })}`, v);
    for (const s of tables.subclasses) put(`subclasses/${s.short_name}?${new URLSearchParams({ class: s.class })}`, s, true);
    const classFeatures = sorted("class_features", "class", "level", ["subclass", true], "name")
      .map((r) => pick(r, "class", "subclass", "name", "level", "text"));
    const sources = [...(data?.sources || [])].sort(orderBy("title"));
    return { ref, offline: { class_features: classFeatures, refs }, sources };
  }

  // missing lists what a character refers to that the data doesn't have,
  // by what it is ("spell", "item", ...).
  function missing(data, c) {
    const have = {};
    for (const r of data?.records || []) {
      const k = r.kind === "class_feature" || r.kind === "optional_feature" ? "feat" : r.kind;
      (have[k] ||= new Set()).add(norm(r.name));
    }
    const out = {};
    const check = (what, kind, names) => {
      const gone = [...new Set(names.filter((n) => n && !have[kind]?.has(norm(n))))].sort(byText);
      if (gone.length) out[what] = gone;
    };
    check("class", "class", (c?.classes || []).map((x) => x.class));
    check("species", "species", [c?.species]);
    check("lineage", "species_variant", [c?.lineage]);
    check("background", "background", [c?.background]);
    check("spell", "spell", (c?.spells || []).map((x) => x.name));
    check("item", "item", (c?.items || []).map((x) => x.name));
    return out;
  }

  return { FORMAT_VERSION, MAX_FILE_BYTES, parse, load, check, build, missing, norm, LoadError };
})();

if (typeof module !== "undefined" && module.exports) module.exports = Rules;
