"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Lint = require("../../scripts/lint-data.js");
const Rules = require("../../web/static/rules.js");

const root = path.join(__dirname, "..", "..");
const bytes = (s) => Buffer.from(s, "utf8");
const notes = (r) => r.notes.map((n) => `${n.where}: ${n.note}`);

test("--fix fixes what it can be sure of, and formats", () => {
  const messy = "﻿" + [
    '{"kind":"source","title":"Brew","license":"mine"}',
    '{"Kind":"Spell","name":" Ember Mote ","lvl":"1","Concentration":"yes","classes":"Mage","cantrip_damage":"1D6","school":null}',
    '{"kind":"class","name":"Mage","hit_die":6,"saves":["Intelligence","WIS"],"skill_choices":{"count":2},"cantrips":[3,3,3,4,4,4,4,4,4,5,5,5,5,5,5,5,5,5,5,5]}',
    '{"kind":"item","name":"Axe","category":"Melee Weapon","weight":"4","properties":["Two-Handed"],"text":"Heavy.\\t\\r\\nSharp.  \\u200b"}',
  ].join("\r\n") + "\r\n";
  const r = Lint.fixFile("brew.jsonl", bytes(messy));
  assert.equal(r.text, [
    '{"kind": "source", "title": "Brew", "license": "mine"}',
    '{"kind": "spell", "name": "Ember Mote", "level": 1, "concentration": true, "classes": ["Mage"], "cantrip_damage": "1d6"}',
    '{"kind": "class", "name": "Mage", "hit_die": 6, "saves": ["int", "wis"], "skill_count": 2}',
    '{"kind": "class_level", "class": "Mage", "level": 1, "cantrips": 3}',
    '{"kind": "class_level", "class": "Mage", "level": 4, "cantrips": 4}',
    '{"kind": "class_level", "class": "Mage", "level": 10, "cantrips": 5}',
    '{"kind": "item", "name": "Axe", "category": "melee_weapon", "weight": 4, "properties": ["two_handed"], "text": "Heavy.\\nSharp."}',
    "",
  ].join("\n"));
  assert.ok(notes(r).includes("1: removed the byte-order mark"));
  assert.ok(notes(r).includes('2: field "lvl" → "level"'));
  assert.ok(notes(r).includes("3: format 1 → format 2 (3 class_level records)"));
  assert.deepEqual(Lint.problems([{ name: "brew.jsonl", data: bytes(r.text) }]), []);
});

test("--fix leaves what needs a person, and the checks say why", () => {
  const text = '{"kind":"source","title":"B","license":"x"}\n{"kind":"spell","name":"Dup","level":1,"level":2}\n{"kind":"item","name":"Rope","category":"gear"}\nnot json\n';
  const r = Lint.fixFile("b.jsonl", bytes(text));
  const lines = r.text.split("\n");
  assert.equal(lines[1], '{"kind":"spell","name":"Dup","level":1,"level":2}'); // which level was meant?
  assert.equal(lines[2], '{"kind": "item", "name": "Rope", "category": "gear"}'); // "gear" isn't close to any category
  assert.equal(lines[3], "not json");
  const left = Lint.problems([{ name: "b.jsonl", data: bytes(r.text) }]).join("\n");
  assert.match(left, /b\.jsonl:2: key "level" appears twice/);
  assert.match(left, /b\.jsonl:3: item "Rope": category: "gear" is not one of/);
  assert.match(left, /b\.jsonl:4: not a JSON object/);
});

test(".json and .jsonl files convert both ways", () => {
  const jsonl = fs.readFileSync(path.join(root, "examples/homebrew.jsonl"));
  const records = jsonl.toString().split("\n").filter(Boolean);
  const asJSON = `[\n${records.map((x) => "  " + x).join(",\n")}\n]\n`;
  assert.equal(Lint.fixFile("homebrew.json", bytes(asJSON)).text, asJSON);
  assert.deepEqual(Rules.build(Rules.load([{ name: "h.json", data: bytes(asJSON) }])).ref,
    Rules.build(Rules.load([{ name: "h.jsonl", data: jsonl }])).ref);
});

test("the repository's data files are clean and formatted", () => {
  const files = ["tests/data/srd-5.2.1.jsonl", "examples/homebrew.jsonl"].map((p) => ({ name: path.basename(p), data: fs.readFileSync(path.join(root, p)) }));
  assert.deepEqual(Lint.problems(files), []);
  for (const f of files) assert.equal(Lint.fixFile(f.name, f.data).text, f.data.toString(), `${f.name}: run node scripts/lint-data.js --fix`);
});

test("the editor schema is up to date", () => {
  const committed = JSON.parse(fs.readFileSync(path.join(root, "docs/data-format.schema.json"), "utf8"));
  assert.deepEqual(committed, Lint.schema(), "run node scripts/lint-data.js --schema docs/data-format.schema.json");
  assert.deepEqual(Object.keys(committed.$defs), Object.keys(Rules.spec.KINDS));
});
