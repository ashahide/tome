// Unit tests for web/static/fuzzy.js: node --test tests/js
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../../web/static/fuzzy.js");

test("normalize", () => {
  assert.equal(F.normalize("  Paladin's  Smite! "), "paladin smite");
  assert.equal(F.normalize("1st-level slots"), "1 level slots");
  assert.equal(F.normalize("Protection from Evil & Good"), "protection from evil good");
  assert.equal(F.normalize("Ｃafé’s"), "cafe");
});

test("stem", () => {
  assert.equal(F.stem("slots"), "slot");
  assert.equal(F.stem("abilities"), "ability");
  assert.equal(F.stem("class"), "class");
  assert.equal(F.stem("dice"), "dice");
  assert.equal(F.stem("torches"), "torch");
});

test("editDistance", () => {
  assert.equal(F.editDistance("kitten", "sitting"), 3);
  assert.equal(F.editDistance("shild", "shield"), 1);
  assert.equal(F.editDistance("faiht", "faith"), 1); // transposition
  assert.equal(F.editDistance("abcdef", "uvwxyz", 2), 3); // stops early
});

test("wordScore: short words exact only, typos scale with length", () => {
  assert.equal(F.wordScore("ac", "ac"), 1);
  assert.equal(F.wordScore("ac", "ab"), 0);
  assert.equal(F.wordScore("hpp", "hp"), 0);
  assert.ok(F.wordScore("perseption", "perception") > 0.9);
  assert.ok(F.wordScore("persu", "persuasion") > 0.6); // found by search…
  assert.ok(F.wordScore("persu", "persuasion") < 0.82); // …but not a mention in a question
  assert.ok(F.wordScore("short", "shortbow") < 0.82);
  assert.ok(F.wordScore("perceptio", "perception") > 0.9);
  assert.equal(F.wordScore("bless", "dress"), 0); // two letters off in five
  assert.ok(F.wordScore("athletcs", "athletics") > 0.9);
  assert.equal(F.wordScore("1", "2"), 0);
});

test("similarity", () => {
  assert.equal(F.similarity("Shield of Faith", "shield of faith"), 1);
  assert.ok(F.similarity("shield faith", "Shield of Faith") >= 0.99);
  assert.ok(F.similarity("shild of faith", "Shield of Faith") > 0.9);
  assert.ok(F.similarity("longstrider", "Long Strider") >= 0.98);
  assert.ok(F.similarity("lay on hand", "Lay on Hands") > 0.95);
  assert.ok(F.similarity("shield", "Shield of Faith") < 0.75, "part of a name is a weak match");
  assert.ok(F.similarity("divine smite", "Divine Sense") < 0.8);
  assert.equal(F.similarity("", "x"), 0);
});

const index = new F.FuzzyIndex([
  { name: "Armor Class", aliases: ["AC"], type: "stat" },
  { name: "Strength", aliases: ["str"], type: "ability" },
  { name: "Strength saving throw", aliases: ["strength save", "str save"], type: "save" },
  { name: "Spell slots", aliases: ["slots"], type: "stat" },
  { name: "Shield", type: "item", weight: 0.02 },
  { name: "Shield", type: "spell" },
  { name: "Shield of Faith", type: "spell", weight: 0.02 },
  { name: "Channel Divinity", type: "resource" },
  { name: "Lay on Hands (HP pool)", aliases: ["Lay on Hands"], type: "resource" },
  { name: "Perception", type: "skill" },
  { name: "Passive Perception", type: "passive" },
  { name: "Divine Sense", type: "feature" },
  { name: "Divine Smite", type: "spell" },
]);

const names = (ms) => ms.map((m) => `${m.entry.name}/${m.entry.type}`);

test("mentions: finds the names in a question", () => {
  assert.deepEqual(names(index.mentions("what's my AC?")), ["Armor Class/stat"]);
  assert.deepEqual(names(index.mentions("how many spell slots do I have left")), ["Spell slots/stat"]);
  assert.deepEqual(names(index.mentions("whats my strength save")), ["Strength saving throw/save"]);
  assert.deepEqual(names(index.mentions("how much lay on hands is left")), ["Lay on Hands (HP pool)/resource"]);
  assert.deepEqual(names(index.mentions("how many channel divnity uses")), ["Channel Divinity/resource"]);
  assert.deepEqual(names(index.mentions("passive perception?")), ["Passive Perception/passive"]);
  assert.deepEqual(names(index.mentions("what is shield of faith")), ["Shield of Faith/spell"]);
  assert.deepEqual(names(index.mentions("AC and slots")), ["Armor Class/stat", "Spell slots/stat"]);
});

test("mentions: ties are reported, not guessed", () => {
  const [m] = index.mentions("what is shield");
  assert.equal(m.entry.type, "item"); // on the sheet: a small weight
  assert.deepEqual(m.alternatives.map((a) => a.entry.type), ["spell"]);
});

test("mentions: nothing for unrelated words", () => {
  assert.deepEqual(index.mentions("how many dragons are there"), []);
  assert.deepEqual(index.mentions("what is my favorite color"), []);
  assert.deepEqual(names(index.mentions("divine")), []); // half of two names: no guess
});

test("search ranks the closest names first", () => {
  const r = index.search("perceptoin");
  assert.equal(r[0].entry.name, "Perception");
  assert.ok(r[0].score > 0.85);
});
