"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const History = require("../../web/static/history.js");

const at = (min) => new Date(2026, 11, 8, 12, min, 0);

test("saves fold, label, undo and prune as history should", () => {
  const blank = { name: "Thorin", max_hp: 0, current_hp: 0, resources: [], effects: [], notes: "" };
  const c = JSON.parse(JSON.stringify(blank));
  c.max_hp = 30; c.current_hp = 30;
  c.resources = [{ name: "Rage", max: 2, used: 0 }];
  let vs = History.record([], c, "", at(0), blank);
  assert.equal(vs.length, 2, "a baseline and a version");
  assert.equal(vs[1].label, History.BASELINE);
  assert.equal(vs[0].changes.length, 3);

  // Edits within the window fold into the newest version, diffed against the one before.
  c.current_hp = 20;
  vs = History.record(vs, c, "", at(1));
  c.current_hp = 12; c.resources[0].used = 1;
  vs = History.record(vs, c, "", at(2));
  assert.equal(vs.length, 2);
  assert.deepEqual(vs[0].changes, [
    { field: "current_hp", from: "0", to: "12" }, { field: "max_hp", from: "0", to: "30" }, { field: "resources", added: ["Rage"] },
  ]);

  // A labelled save always adds a version, and the next edit starts another.
  c.current_hp = 30; c.resources[0].used = 0; c.effects = [{ name: "Rage" }];
  vs = History.record(vs, c, "Long rest", at(3));
  assert.equal(vs.length, 3);
  assert.equal(vs[0].label, "Long rest");
  c.notes = "met the dragon";
  vs = History.record(vs, c, "", at(4));
  assert.equal(vs.length, 4);
  assert.equal(vs[0].changes[0].field, "notes");
  // Folding back to the version before drops the version; no change adds nothing.
  c.notes = "";
  vs = History.record(vs, c, "", at(5));
  assert.equal(vs.length, 3);
  assert.equal(History.record(vs, c, "", at(30)).length, 3);
  // Old versions keep their data.
  assert.equal(vs[1].data.current_hp, 12);
  assert.equal(vs[1].data.resources[0].used, 1);

  // Outside the window an edit adds a version; the newest MAX_VERSIONS stay.
  for (let i = 1; i <= History.MAX_VERSIONS + 5; i++) {
    c.current_hp = i;
    vs = History.record(vs, c, "", at(10 + 4 * i));
  }
  assert.equal(vs.length, History.MAX_VERSIONS);
  assert.equal(vs[0].changes[0].to, String(History.MAX_VERSIONS + 5));
});

test("diff describes each field", () => {
  const a = { name: "A", saves: ["str", "con"], spell_slots: { 1: 1 }, casts: [{ spell: "Bless" }], classes: [{ class: "Paladin", level: 3 }] };
  const b = { name: "B", saves: ["str", "wis"], spell_slots: { 1: 0, 2: 1 }, casts: [], classes: [{ class: "Paladin", level: 4 }] };
  assert.deepEqual(History.diff(a, b), [
    { field: "casts", from: "1", to: "0" },
    { field: "classes", changed: ["Paladin"] },
    { field: "name", from: "A", to: "B" },
    { field: "saves", added: ["wis"], removed: ["con"] },
    { field: "spell_slots", changed: ["1", "2"] },
  ]);
  // A field missing on one side is the same as an empty one.
  assert.deepEqual(History.diff({ notes: "", items: [] }, {}), []);
});

test("a file's deltas rebuild every version", () => {
  let vs = [];
  const c = { name: "Delta", current_hp: 0, notes: "", portrait: "data:big", id: 1, updated_at: "x" };
  ["one", "two", "three"].forEach((label, i) => {
    c.current_hp = 10 + i;
    if (i === 2) c.notes = "late note";
    vs = History.record(vs, c, label, at(i));
  });
  const file = History.toFile(vs);
  assert.equal(file.versions[0].label, "three");
  assert.ok(file.versions[0].data && !file.versions[0].delta);
  assert.deepEqual(Object.keys(file.versions[1].delta).sort(), ["current_hp", "notes"]);
  assert.ok(!("portrait" in file.versions[0].data) && !("id" in file.versions[0].data));
  const back = History.fromFile(JSON.parse(JSON.stringify(file)));
  assert.deepEqual(back.map((v) => v.data), vs.map((v) => v.data));
  assert.deepEqual(back.map((v) => v.label), ["three", "two", "one"]);
});

test("a damaged history in a file is skipped, not trusted", () => {
  assert.deepEqual(History.fromFile({ versions: "nope" }), []);
  assert.deepEqual(History.fromFile({ versions: [null] }), []);
  const [v] = History.fromFile({ versions: [{ version: 1, label: { x: 1 }, changes: [{ field: "name", from: "A", to: "B" }, 5, "x"], data: { name: "B" } }] });
  assert.equal(v.label, "");
  assert.deepEqual(v.changes, [{ field: "name", from: "A", to: "B" }]);
  assert.equal(Object.prototype.polluted, undefined);
  History.fromFile({ versions: [{ data: { name: "A" } }, { delta: JSON.parse('{"__proto__": {"polluted": 1}}') }] });
  assert.equal({}.polluted, undefined);
});
