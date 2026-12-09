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
  assert.match(damaged((d) => { d.format = 9; }), /isn't in data format 1 or 2/);
});

const load = (...lines) => Rules.load([{ name: "t.jsonl", data: Buffer.from(src + lines.join("\n")) }]);
const problemsOf = (...lines) => { try { load(...lines); return ""; } catch (err) { return err.problems.join("\n"); } };
const WIZARD = '{"kind":"class","name":"Mage","hit_die":6,"skill_count":2,"skill_options":["Arcana"]}';

test("format 2: class tables are flat class_level records", () => {
  const data = load('{"kind":"skill","name":"Arcana","ability":"int"}', WIZARD,
    '{"kind":"class_level","class":"Mage","level":1,"cantrips":3,"prepared_spells":4,"slots_1":2}',
    '{"kind":"class_level","class":"Mage","level":3,"slots_1":4,"slots_2":2,"feat":"general"}',
    '{"kind":"class_level","class":"mage","level":4,"cantrips":4,"weapon_masteries":1}');
  const [mage] = Rules.build(data).ref.classes;
  assert.deepEqual(mage.cantrips.slice(0, 5), [3, 3, 3, 4, 4]); // a value holds until a later level changes it
  assert.deepEqual(mage.prepared_spells[19], 4);
  assert.deepEqual(mage.spell_slots.slice(0, 3).map((row) => row.slice(0, 2)), [[2, 0], [2, 0], [4, 2]]);
  assert.deepEqual(mage.weapon_masteries, { 4: 1 });
  assert.deepEqual(mage.skill_choices, { choose: { count: 2, from: ["Arcana"] } });
  assert.match(problemsOf(WIZARD, '{"kind":"class_level","class":"Mage","level":2}', '{"kind":"class_level","class":"Mage","level":2}'),
    /class_level "Mage level 2" is already defined/);
  assert.match(problemsOf('{"kind":"class_level","class":"Mag","level":2,"cantrips":1}', WIZARD), /refers to class "Mag", which isn't defined \(did you mean "Mage"\?\)/);
  assert.match(problemsOf(WIZARD, '{"kind":"class_level","class":"Mage","level":2,"name":"x"}'), /unknown field name/);
});

test("format 2: a cantrip's damage adds a die at 5, 11 and 17 unless given", () => {
  const data = load('{"kind":"spell","name":"Spark","level":0,"cantrip_damage":"1d10"}',
    '{"kind":"spell","name":"Thornwhip","level":0,"cantrip_damage":"1d8","cantrip_damage_5":"1d10","cantrip_damage_11":"1d12","cantrip_damage_17":"2d6"}');
  const [spark, thorn] = Rules.build(data).ref.spells;
  assert.deepEqual(spark.scaling, { 1: "1d10", 5: "2d10", 11: "3d10", 17: "4d10" });
  assert.deepEqual(thorn.scaling, { 1: "1d8", 5: "1d10", 11: "1d12", 17: "2d6" });
  assert.match(problemsOf('{"kind":"spell","name":"Spark","level":0,"cantrip_damage":"7"}'), /"7" is not dice like 1d8/);
});

test("format 1 records still load, as format 2", () => {
  const old = '{"kind":"class","name":"Mage","hit_die":6,"skill_choices":{"count":2},"cantrips":[3,3,3,4,4,4,4,4,4,5,5,5,5,5,5,5,5,5,5,5],' +
    '"weapon_masteries":{"1":2},"feat_grants":[{"level":4,"category":"general"}]}';
  const data = load(old, '{"kind":"spell","name":"Spark","level":0,"cantrip_dice":{"1":"1d6","5":"2d6","11":"3d6","17":"4d6"}}');
  assert.deepEqual(data.records.filter((r) => r.kind === "class_level").map((r) => [r.fields.level, r.fields]),
    [[1, { class: "Mage", level: 1, cantrips: 3, weapon_masteries: 2 }], [4, { class: "Mage", level: 4, cantrips: 4, feat: "general" }],
      [10, { class: "Mage", level: 10, cantrips: 5 }]]);
  assert.deepEqual(data.records.find((r) => r.kind === "class").fields.skill_count, 2);
  assert.deepEqual(data.records.find((r) => r.kind === "spell").fields, { level: 0, cantrip_damage: "1d6" });
  assert.equal(Rules.build(data).sources[0].records, 2); // counted as the file has them
  assert.match(problemsOf('{"kind":"class","name":"M","hit_die":6,"cantrips":[1,2]}'), /class "M": cantrips: want an array of 20 numbers/);
});

test("problems suggest what was meant", () => {
  assert.match(problemsOf('{"kind":"spel","name":"A","level":1}'), /unknown kind "spel" \(did you mean "spell"\?\)/);
  assert.match(problemsOf('{"kind":"spell","name":"A","lvl":1}'), /unknown field lvl \(did you mean "level"\?\)/);
  assert.match(problemsOf('{"kind":"spell","name":"A","level":1,"zap":1}'), /unknown field zap; a spell has level, school/);
  assert.match(problemsOf('{"kind":"item","name":"A","category":"adventuring gear"}'), /did you mean "adventuring_gear"\?/);
  assert.match(problemsOf('{"kind":"skill","name":"A","ability":"Strength"}'), /"Strength" is not an ability .* \(did you mean "str"\?\)/);
});
