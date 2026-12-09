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
  // Version 2 writes everything as flat key-value records (class tables as
  // class_level records). Files and sheets from version 1 still load: each
  // old record is upgraded as it's read (upgrade below).
  const FORMAT_VERSION = 2;
  const MAX_FILE_BYTES = 50 << 20;
  const MAX_STRING_BYTES = 50000;

  // Field types.
  const T = {
    string: "string", int: "int", number: "number", bool: "bool", strings: "strings",
    ability: "ability", abilities: "abilities", levelInts: "levelInts", slots: "slots",
    levelCounts: "levelCounts", levelDice: "levelDice", skillChoices: "skillChoices",
    featGrants: "featGrants", dice: "dice", roll: "roll",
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
      between(opt("skill_count", T.int), 1, 18), opt("skill_options", T.strings), opt("text", T.string)],
    // One row of a class's table. Each value holds from this level until a
    // later level changes it; feat is granted at this level only.
    class_level: [req("class", T.string), between(req("level", T.int), 1, 20),
      between(opt("cantrips", T.int), 0, 99), between(opt("prepared_spells", T.int), 0, 99),
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => between(opt(`slots_${n}`, T.int), 0, 99)),
      between(opt("weapon_masteries", T.int), 0, 99), oneOf(opt("feat", T.string), ...FEAT_CATEGORY)],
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
      // A cantrip's damage at level 1, which adds a die at 5, 11 and 17
      // unless those levels are given.
      opt("cantrip_damage", T.roll), opt("cantrip_damage_5", T.roll), opt("cantrip_damage_11", T.roll),
      opt("cantrip_damage_17", T.roll)],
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
  // Kinds without a "name": a source, and a class table row (its class and level).
  const NAMELESS = new Set(["source", "class_level"]);
  const labelOf = (kind, obj) => (kind === "class_level" ? `${obj.class} level ${obj.level}` : "");

  const DICE = /^[1-9][0-9]?d(4|6|8|10|12|20|100)$/;
  const DAMAGE = /^([1-9][0-9]?d(4|6|8|10|12|20|100)|[0-9]{1,3})$/; // dice or a flat number
  const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}�]/u;
  const utf8Length = (s) => new TextEncoder().encode(s).length;
  const quote = (s) => JSON.stringify(String(s));
  const hex = (c) => "U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0");

  // How names match: case, spacing and punctuation don't count.
  const norm = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{Nd}]/gu, "");

  // suggest finds what a misspelled word most likely meant, for "did you
  // mean" hints (and scripts/lint-data.js's fixes): a match ignoring case
  // and punctuation, then the fewest typos (more allowed in longer words),
  // then an abbreviation ("lvl" for "level"). It returns the best options:
  // none if nothing is close, several if they tie.
  const squash = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{Nd}]/gu, "");
  function typos(a, b) { // edits, counting a swap of neighbours as one
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[a.length][b.length];
  }
  const abbreviates = (short, long) => {
    if (short.length < 2 || short[0] !== long[0] || long.length > short.length * 3) return false;
    let i = 0;
    for (const c of long) if (c === short[i]) i++;
    return i === short.length;
  };
  function suggest(word, options) {
    const w = squash(word);
    if (!w) return [];
    const allowed = w.length <= 4 ? 1 : w.length <= 8 ? 2 : 3;
    let best = [], bestScore = Infinity;
    for (const o of new Set(options)) {
      const s = squash(o);
      if (!s || o === word) continue;
      let score = s === w ? 0 : typos(w, s);
      if (score > allowed) score = abbreviates(w, s) ? allowed + 0.5 : Infinity;
      if (score < bestScore) { best = [o]; bestScore = score; } else if (score === bestScore && score !== Infinity) best.push(o);
    }
    return best.slice(0, 3);
  }
  const meant = (word, options) => {
    const s = suggest(word, options);
    return s.length ? ` (did you mean ${s.map(quote).join(" or ")}?)` : "";
  };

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

  // An ability is its abbreviation; "Strength" or "STR" get a hint.
  const abilityFor = (s) => {
    const w = squash(s);
    return ABILITIES.find((a) => a === w || ABILITY_FULL[a] === w) || null;
  };
  const notAbility = (s) => {
    const a = abilityFor(s);
    return `${quote(s)} is not an ability (${ABILITIES.join(", ")})${a ? ` (did you mean ${quote(a)}?)` : ""}`;
  };

  // checkValue checks one field's value and returns it, or undefined if the
  // field is absent or null.
  function checkValue(f, v) {
    if (v === undefined || v === null) return undefined;
    const notOneOf = (s) => f.enum && !f.enum.includes(s);
    switch (f.type) {
      case T.string: case T.ability: case T.dice: case T.roll: {
        if (typeof v !== "string") fail("want a string");
        checkText(v);
        if (f.type === T.roll && !DICE.test(v)) fail(`${quote(v)} is not dice like 1d8`);
        if (f.type === T.ability && !ABILITIES.includes(v)) fail(notAbility(v));
        if (f.type === T.dice && !DAMAGE.test(v)) fail(`${quote(v)} is not dice like 1d8, or a number`);
        if (notOneOf(v)) fail(`${quote(v)} is not one of ${f.enum.join(", ")}${meant(v, f.enum)}`);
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
          if (f.type === T.abilities && !ABILITIES.includes(s)) fail(notAbility(s));
          if (notOneOf(s)) fail(`${quote(s)} is not one of ${f.enum.join(", ")}${meant(s, f.enum)}`);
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

  // parseRecords reads one record's text: a format-1 record can become several.
  function parseRecords(text) {
    let obj;
    try { obj = JSON.parse(text); } catch (err) { fail(`not a JSON object: ${err.message}`); }
    if (!isObject(obj)) fail("not a JSON object");
    checkStructure(text);
    return upgrade(obj).map(checkRecord);
  }

  // ---------------------------------------------------------------- format 1
  // Format 1 kept class tables in the class record (arrays of 20 levels, and
  // objects keyed by level) and a cantrip's damage keyed by level. upgrade
  // turns such a record into format-2 records; any other record is returned
  // as it is. The old values are checked first, so mistakes in them are
  // reported as before.
  const V1_CLASS = [opt("skill_choices", T.skillChoices), opt("spell_slots", T.slots), opt("prepared_spells", T.levelInts),
    opt("cantrips", T.levelInts), opt("weapon_masteries", T.levelCounts), opt("feat_grants", T.featGrants)];
  const V1_SPELL = [opt("cantrip_dice", T.levelDice)];
  const isV1 = (obj) => (obj.kind === "class" && V1_CLASS.some((f) => f.name in obj)) || (obj.kind === "spell" && "cantrip_dice" in obj);

  function oldValues(obj, fields) {
    const label = `${obj.kind} ${quote(obj.name)}`;
    const v = {};
    for (const f of fields) {
      try { v[f.name] = checkValue(f, obj[f.name]); } catch (err) {
        if (err instanceof Problem) fail(`${label}: ${f.name}: ${err.message}`);
        throw err;
      }
    }
    return v;
  }

  function upgrade(obj) {
    if (!isV1(obj) || typeof obj.name !== "string") return [obj];
    const out = { ...obj };
    if (obj.kind === "spell") {
      const { cantrip_dice: dice } = oldValues(obj, V1_SPELL);
      delete out.cantrip_dice;
      if (!dice) return [out];
      const levels = Object.keys(dice).map(Number);
      if (!dice[1] || levels.some((l) => ![1, 5, 11, 17].includes(l))) {
        fail(`spell ${quote(obj.name)}: cantrip_dice: give levels 1, 5, 11 and 17 to convert it`);
      }
      out.cantrip_damage = dice[1];
      for (const l of [5, 11, 17]) if (dice[l] && dice[l] !== scaledDie(dice[1], l)) out[`cantrip_damage_${l}`] = dice[l];
      return [out];
    }
    const old = oldValues(obj, V1_CLASS);
    for (const f of V1_CLASS) delete out[f.name];
    if (old.skill_choices) {
      if ("skill_count" in obj || "skill_options" in obj) fail(`class ${quote(obj.name)}: has both skill_choices and skill_count or skill_options`);
      out.skill_count = old.skill_choices.count;
      if (old.skill_choices.from) out.skill_options = old.skill_choices.from;
    }
    const rows = [];
    for (let level = 1; level <= 20; level++) {
      const row = { kind: "class_level", class: obj.name, level };
      const changed = (table, k, value) => {
        const before = level > 1 ? table(level - 1) : 0;
        if (value !== before) row[k] = value;
      };
      if (old.cantrips) changed((l) => old.cantrips[l - 1], "cantrips", old.cantrips[level - 1]);
      if (old.prepared_spells) changed((l) => old.prepared_spells[l - 1], "prepared_spells", old.prepared_spells[level - 1]);
      if (old.spell_slots) {
        for (let n = 1; n <= 9; n++) changed((l) => old.spell_slots[l - 1][n - 1], `slots_${n}`, old.spell_slots[level - 1][n - 1]);
      }
      if (old.weapon_masteries?.[level] !== undefined) row.weapon_masteries = old.weapon_masteries[level];
      const feats = (old.feat_grants || []).filter((g) => g.level === level);
      if (feats.length > 1) fail(`class ${quote(obj.name)}: feat_grants: two feats at level ${level} can't be converted`);
      if (feats.length) row.feat = feats[0].category;
      if (Object.keys(row).length > 3) rows.push(row);
    }
    return [out, ...rows];
  }

  // A cantrip's dice at a character level, the usual way: one more die at
  // 5, 11 and 17 ("1d10" -> "2d10", "3d10", "4d10").
  function scaledDie(dice, level) {
    const m = /^(\d+)d(\d+)$/.exec(dice);
    const extra = level >= 17 ? 3 : level >= 11 ? 2 : level >= 5 ? 1 : 0;
    return `${Number(m[1]) + extra}d${m[2]}`;
  }

  function checkRecord(obj) {
    const kind = obj.kind;
    if (typeof kind !== "string" || !kind) fail('missing "kind"');
    const fields = Object.hasOwn(KINDS, kind) ? KINDS[kind] : null;
    if (!fields) fail(`unknown kind ${quote(kind)}${meant(kind, Object.keys(KINDS)) || ` (kinds: ${Object.keys(KINDS).join(", ")})`}`);
    const r = { kind, name: labelOf(kind, obj), fields: {} };
    if (!NAMELESS.has(kind)) {
      let name;
      try { name = checkValue({ name: "name", type: T.string }, obj.name); } catch { name = undefined; }
      if (name === undefined) fail(`${kind}: missing "name"`);
      r.name = name;
    }
    const known = new Set(["kind", ...(!NAMELESS.has(kind) ? ["name"] : []), ...fields.map((f) => f.name)]);
    // Unknown fields first: a misspelled field would otherwise show up as a
    // required one missing.
    const unknown = Object.keys(obj).filter((k) => !known.has(k)).sort();
    if (unknown.length) {
      const free = [...known].filter((k) => !(k in obj));
      const hints = unknown.map((k) => k + meant(k, free));
      const list = hints.some((h, i) => h !== unknown[i]) ? "" : `; a ${kind} has ${fields.map((f) => f.name).join(", ")}`;
      fail(`${kind} ${quote(r.name)}: unknown field ${hints.join(", ")}${list}`);
    }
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
        for (const r of parseRecords(raw.text)) {
          r.line = raw.line;
          records.push(r);
        }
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
      case "class_level": return norm(f.class) + "/" + f.level;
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
    const problems = [], seen = new Map(), names = {}, printed = {}, subclasses = new Set(), feats = [];
    for (const r of all) {
      const k = r.kind + ":" + key(r);
      if (seen.has(k)) {
        problems.push(`${where(r)}: ${r.kind} ${quote(r.name)} is already defined at ${where(seen.get(k))}`);
        continue;
      }
      seen.set(k, r);
      (names[r.kind] ||= new Set()).add(norm(r.name));
      (printed[r.kind] ||= []).push(r.name);
      if (r.kind === "subclass") {
        subclasses.add(key(r));
        subclasses.add(norm(r.fields.class) + "/" + norm(r.name));
      } else if (r.kind === "feat") feats.push(r.name);
    }
    const has = (kind, name) => !!names[kind]?.has(norm(name));
    const KIND_OF = { "weapon mastery": "weapon_mastery" };
    const missing = (r, what, name) => problems.push(`${where(r)}: ${r.kind} ${quote(r.name)} refers to ${what} ${quote(name)}, which isn't defined` +
      meant(name, what === "subclass" ? all.filter((x) => x.kind === "subclass" && norm(x.fields.class) === norm(r.fields.class)).map((x) => x.name)
        : printed[KIND_OF[what] || what] || []));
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
        case "class": for (const s of f.skill_options || []) if (!has("skill", s)) missing(r, "skill", s); break;
        case "class_level": if (!has("class", f.class)) missing(r, "class", f.class); break;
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
        url: s.url ?? null, file: file.name.split(/[\\/]/).pop(), records: new Set(rest.map((r) => r.line)).size }); // as the file has them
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
    if (!isObject(data) || (data.format !== FORMAT_VERSION && data.format !== 1)) throw bad(`isn't in data format 1 or ${FORMAT_VERSION}`);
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
      f.out.push({ ...r.fields, kind: r.kind, ...(NAMELESS.has(r.kind) ? {} : { name: r.name }) });
    }
    const checked = load(files.map((f) => ({ name: f.name,
      data: f.name.toLowerCase().endsWith(".json") ? JSON.stringify(f.out) : f.out.map((x) => JSON.stringify(x)).join("\n") })));
    // Written out here one record a line, a file's count would change: keep
    // the count of the file it came from.
    checked.sources.forEach((s, i) => { if (Number.isInteger(data.sources[i].records)) s.records = data.sources[i].records; });
    return checked;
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
  // classTables rebuilds a class's tables from its class_level records, in
  // the shape the sheet reads: arrays of 20 levels, masteries and feats by
  // level.
  function classTables(rows) {
    if (!rows.length) return {};
    const at = (k) => (rows.some((x) => x.fields[k] !== undefined) ? (() => {
      const out = [];
      let v = 0;
      for (let level = 1; level <= 20; level++) {
        const row = rows.find((x) => x.fields.level === level);
        if (row?.fields[k] !== undefined) v = row.fields[k];
        out.push(v);
      }
      return out;
    })() : null);
    const slots = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => at(`slots_${n}`));
    const masteries = rows.filter((x) => x.fields.weapon_masteries !== undefined);
    const feats = rows.filter((x) => x.fields.feat).sort((a, b) => a.fields.level - b.fields.level);
    return {
      cantrips: at("cantrips") ?? undefined,
      prepared_spells: at("prepared_spells") ?? undefined,
      spell_slots: slots.some(Boolean) ? Array.from({ length: 20 }, (_, i) => slots.map((col) => (col ? col[i] : 0))) : undefined,
      weapon_masteries: masteries.length ? Object.fromEntries(masteries.map((x) => [String(x.fields.level), x.fields.weapon_masteries])) : undefined,
      feat_grants: feats.length ? feats.map((x) => ({ level: x.fields.level, category: x.fields.feat })) : undefined,
    };
  }

  // A cantrip's damage by character level, from cantrip_damage and its
  // optional overrides.
  function cantripScaling(f) {
    if (!f.cantrip_damage) return undefined;
    const out = { 1: f.cantrip_damage };
    for (const l of [5, 11, 17]) out[l] = f[`cantrip_damage_${l}`] || scaledDie(f.cantrip_damage, l);
    return out;
  }

  function build(data) {
    const all = data?.records || [];
    // Format-2 records, as the rows below read them: class tables back in
    // their class, and a cantrip's damage by level.
    const tableRows = all.filter((r) => r.kind === "class_level");
    const records = all.filter((r) => r.kind !== "class_level").map((r) => {
      if (r.kind === "class") {
        const f = { ...r.fields, ...classTables(tableRows.filter((x) => norm(x.fields.class) === norm(r.name))) };
        if (f.skill_count) f.skill_choices = { count: f.skill_count, ...(f.skill_options ? { from: f.skill_options } : {}) };
        return { ...r, fields: f };
      }
      if (r.kind === "spell" && r.fields.cantrip_damage) return { ...r, fields: { ...r.fields, cantrip_dice: cantripScaling(r.fields) } };
      return r;
    });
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

  // What scripts/lint-data.js needs to fix files and write the editor schema:
  // the same definitions the checks use.
  const spec = Object.freeze({
    KINDS, T, ABILITIES, FEAT_CATEGORY, DICE, DAMAGE, INVISIBLE, MAX_STRING_BYTES, MAX_DEPTH: 8,
    abilityFor, suggest, NAMELESS, squash,
    // Format-1 record -> format-2 records; null if its old values are wrong.
    upgrade(obj) {
      try { return isV1(obj) ? upgrade(obj) : null; } catch (err) { if (err instanceof Problem) return null; throw err; }
    },
    // The problem with a record's text (a key twice, too deep), or null.
    structure(text, maxDepth = 8) {
      try { checkStructure(text, maxDepth); return null; } catch (err) { if (err instanceof Problem) return err.message; throw err; }
    },
  });

  return { FORMAT_VERSION, MAX_FILE_BYTES, parse, load, check, build, missing, norm, LoadError, spec };
})();

if (typeof module !== "undefined" && module.exports) module.exports = Rules;
