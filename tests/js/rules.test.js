"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Rules = require("../../web/static/rules.js");

const root = path.join(__dirname, "..", "..");
const file = (rel) => ({ name: path.basename(rel), data: fs.readFileSync(path.join(root, rel)) });
const count = (data, kind) => data.records.filter((r) => r.kind === kind).length;
const src = '{"kind":"source","title":"T","license":"none"}\n';

function problems(...files) {
  try {
    Rules.load(files);
  } catch (err) {
    assert.ok(err instanceof Rules.LoadError, `want a LoadError, got ${err}`);
    return err.message;
  }
  assert.fail("the data loaded");
}

test("the example loads, translated to the sheet's codes", () => {
  const data = Rules.load([file("examples/homebrew.jsonl")]);
  assert.equal(count(data, "spell"), 2);
  assert.equal(count(data, "item"), 3);
  assert.deepEqual(data.sources.map((s) => s.title), ["Example homebrew"]);
  const { ref, offline } = Rules.build(data);
  const row = (kind, name) => offline.refs[`${kind}/${name}`.toLowerCase()];
  const lanternStaff = row("items", "Lantern Staff");
  assert.equal(lanternStaff.type, "M");
  assert.deepEqual(lanternStaff.properties, ["V"]);
  const cls = ref.classes[0];
  assert.equal(cls.caster_progression, "half-up");
  assert.equal(cls.subclasses[0].caster_progression, null);
  assert.equal(cls.subclasses[0].short_name, "Long Night");
  assert.equal(cls.skill_choices.choose.count, 2);
  assert.equal(cls.spell_slots[0].length, 5);
  assert.equal(ref.species[0].size, "S/M");
  assert.equal(ref.feats.find((f) => f.name === "Lantern Bearer").category, "Origin");
  assert.equal(ref.backgrounds[0].feat_ref, "Lantern Bearer");
  const cantrip = ref.spells.find((s) => s.level === 0);
  assert.equal(`${cantrip.attack} ${cantrip.scaling["5"]}`, "R 2d6");
  assert.deepEqual(ref.spells.find((s) => s.level === 1).saves, ["dexterity"]);
  assert.equal(row("spells", cantrip.name).source, "Example homebrew");
});

test("the SRD test data loads, with every kind", () => {
  const data = Rules.load([file("tests/data/srd-5.2.1.jsonl")]);
  assert.equal(count(data, "spell"), 339);
  assert.equal(count(data, "class"), 12);
  assert.equal(count(data, "subclass"), 12);
  assert.equal(count(data, "feat"), 17);
  assert.match(data.sources[0].attribution, /System Reference Document 5\.2\.1/);
  // "Any skill" choices list every skill, as the sheet expects.
  const bard = Rules.build(data).ref.classes.find((c) => c.name === "Bard");
  assert.equal(bard.skill_choices.choose.from.length, 18);
});

test("bad records are rejected with their file and line", async (t) => {
  const cases = {
    "unknown field": [src + '{"kind":"condition","name":"X","txt":"typo"}', 'line 2: condition "X": unknown field txt'],
    "unknown kind": [src + '{"kind":"monster","name":"X"}', 'unknown kind "monster"'],
    "no name": [src + '{"kind":"condition"}', 'missing "name"'],
    "bad ability": [src + '{"kind":"skill","name":"X","ability":"strength"}', '"strength" is not an ability'],
    "missing required": [src + '{"kind":"spell","name":"X"}', 'missing "level"'],
    "bad enum": [src + '{"kind":"item","name":"X","category":"sword"}', '"sword" is not one of'],
    "bad level table": [src + '{"kind":"class","name":"X","hit_die":8,"cantrips":[1,2]}', "want an array of 20 numbers"],
    "bad dice": [src + '{"kind":"item","name":"X","category":"melee_weapon","damage":"d6"}', '"d6" is not dice'],
    "duplicate key": [src + '{"kind":"condition","name":"X","name":"Y"}', 'key "name" appears twice'],
    "escaped duplicate key": [src + '{"kind":"condition","name":"X","n\\u0061me":"Y"}', 'key "name" appears twice'],
    "control char": [src + '{"kind":"condition","name":"X","text":"a\\u0007b"}', "control character"],
    "invisible char": [src + '{"kind":"condition","name":"X","text":"a\\u200bb"}', "invisible or control character (U+200B)"],
    "not json": [src + '{"kind":', "line 2: not a JSON object"],
    "not a number": [src + '{"kind":"spell","name":"X","level":"1"}', "level: want a whole number"],
    "too deep": [src + '{"kind":"condition","name":"X","text":[[[[[[[[[[1]]]]]]]]]]}', "nested too deeply"],
    "no source": ['{"kind":"condition","name":"X"}', "no source record"],
    "two sources": [src + src, "a second source record"],
    "duplicate": [src + '{"kind":"condition","name":"Prone"}\n{"kind":"condition","name":"prone"}', 'condition "prone" is already defined at t.jsonl line 2'],
    "bad reference": [src + '{"kind":"subclass","name":"X","class":"Nobody"}', 'refers to class "Nobody", which isn\'t defined'],
    "bad mastery": [src + '{"kind":"item","name":"X","category":"melee_weapon","mastery":"Zap"}', 'weapon mastery "Zap"'],
  };
  for (const [name, [data, want]] of Object.entries(cases)) {
    await t.test(name, () => {
      const got = problems({ name: "t.jsonl", data: Buffer.from(data) });
      assert.ok(got.includes(want), `error:\n${got}\nwant it to contain ${JSON.stringify(want)}`);
    });
  }
  await t.test("byte-order mark", () => {
    assert.match(problems({ name: "t.jsonl", data: Buffer.from("﻿" + src) }), /byte-order mark/);
  });
  await t.test("invalid UTF-8", () => {
    assert.match(problems({ name: "t.jsonl", data: Buffer.concat([Buffer.from(src), Buffer.from([0xff])]) }), /not valid UTF-8/);
  });
  await t.test("duplicate key in a .json file", () => {
    const data = '[{"kind":"source","title":"T","license":"none"},{"kind":"condition","name":"X","name":"Y"}]';
    assert.match(problems({ name: "t.json", data: Buffer.from(data) }), /key "name" appears twice/);
  });
});

// Names must be unique across all the files of one load, and references
// can point into another file.
test("several files load as one", () => {
  const a = { name: "a.jsonl", data: Buffer.from(src + '{"kind":"class","name":"Mage","hit_die":6}') };
  const b = { name: "b.json", data: Buffer.from('[{"kind":"source","title":"B","license":"none"},\n{"kind":"spell","name":"Spark","level":0,"classes":["mage"]}]') };
  const data = Rules.load([a, b]);
  assert.deepEqual(Rules.build(data).sources.map((s) => s.title), ["B", "T"]);
  const dup = { name: "c.jsonl", data: Buffer.from(src + '{"kind":"class","name":"MAGE","hit_die":8}') };
  assert.match(problems(a, dup), /c\.jsonl line 2: class "MAGE" is already defined at a\.jsonl line 2/);
});

test("names on a character that the data lacks are reported", () => {
  const data = Rules.load([file("examples/homebrew.jsonl")]);
  const missing = Rules.missing(data, {
    species: "Mossfolk", classes: [{ class: "Lampwarden", level: 1 }],
    spells: [{ name: "ember mote" }, { name: "Starfall Chant" }],
    items: [{ name: "Glass Lantern" }, { name: "Brass button" }],
  });
  assert.deepEqual(missing, { spell: ["Starfall Chant"], item: ["Brass button"] });
});

test("no data builds an empty reference", () => {
  const { ref, offline, sources } = Rules.build(null);
  assert.deepEqual(ref, { empty: true });
  assert.deepEqual(offline, { class_features: [], refs: {} });
  assert.deepEqual(sources, []);
});

test("rules data kept in a sheet is checked again, as the files were", () => {
  const data = Rules.load([file("tests/data/srd-5.2.1.jsonl"), file("examples/homebrew.jsonl")]);
  const again = Rules.check(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(Rules.build(again), Rules.build(data));
  assert.equal(Rules.check(null), null);
  const damaged = (change) => {
    const d = JSON.parse(JSON.stringify(data));
    change(d);
    try { Rules.check(d); } catch (err) { if (err instanceof Rules.LoadError) return err.problems.join("\n"); throw err; }
    return "";
  };
  assert.match(damaged((d) => { d.records[0].kind = "constructor"; }), /unknown kind "constructor"/);
  assert.match(damaged((d) => { d.records[0].kind = "__proto__"; }), /unknown kind "__proto__"/);
  assert.match(damaged((d) => { d.records[4].fields.onload = "x"; }), /unknown field onload/);
  assert.match(damaged((d) => { d.records[4].fields.text = 5; }), /want a string/);
  assert.match(damaged((d) => { d.records[4].source = "Elsewhere"; }), /from no source it keeps/);
  assert.match(damaged((d) => { d.records[4] = null; }), /a damaged record/);
  assert.match(damaged((d) => { d.format = 2; }), /isn't in data format 1/);
});
