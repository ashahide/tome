"use strict";

/* Tome character sheet.
 *
 * The page is the whole program, and a saved sheet is this page with three
 * JSON documents filled in:
 *   #character-data  the character (one document: scalars + child lists),
 *                    or null in a blank page, which shows the start screen
 *   #rules-data      the rules data the character uses ({format, sources,
 *                    records}: see rules.js), or null
 *   #history-data    the character's saved versions (see history.js)
 * Everything here edits `state` in memory; Save writes the page, with the
 * three documents updated, back to its file.
 */

// ---------------------------------------------------------------- constants

const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
const ABILITY_NAMES = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

const FALLBACK_SKILLS = [
  ["Acrobatics", "dex"], ["Animal Handling", "wis"], ["Arcana", "int"], ["Athletics", "str"],
  ["Deception", "cha"], ["History", "int"], ["Insight", "wis"], ["Intimidation", "cha"],
  ["Investigation", "int"], ["Medicine", "wis"], ["Nature", "int"], ["Perception", "wis"],
  ["Performance", "cha"], ["Persuasion", "cha"], ["Religion", "int"], ["Sleight of Hand", "dex"],
  ["Stealth", "dex"], ["Survival", "wis"],
].map(([name, ability]) => ({ name, ability }));

const ALIGNMENTS = ["Lawful Good", "Neutral Good", "Chaotic Good", "Lawful Neutral", "True Neutral",
  "Chaotic Neutral", "Lawful Evil", "Neutral Evil", "Chaotic Evil", "Unaligned"];

// Exhaustion (SRD 5.2.1): each level is -2 to every d20 test and -5 ft speed; level 6 kills.
const EXHAUSTION = ["None", ...[1, 2, 3, 4, 5].map((n) => `${n} · −${2 * n} to d20 tests, −${5 * n} ft speed`), "6 · Death"];

// XP needed to reach level n+1 (index n-1).
const XP_TABLE = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000,
  120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];

// Spell slots by caster level (Multiclass Spellcaster table), levels 1-9.
const CASTER_SLOTS = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

const PROPERTY_NAMES = { F: "finesse", L: "light", H: "heavy", "2H": "two-handed", V: "versatile",
  T: "thrown", R: "reach", A: "ammunition", LD: "loading", S: "special", RLD: "reload" };

// Short versions of the SRD 5.2.1 weapon property and mastery rules, for popups.
const PROPERTY_HELP = {
  A: "Ammunition: each attack uses one piece of ammunition. After the fight you can recover half of what you used.",
  F: "Finesse: use Strength or Dexterity for the attack and damage rolls (the same one for both).",
  H: "Heavy: Disadvantage on attack rolls unless your Strength (melee) or Dexterity (ranged) is at least 13.",
  L: "Light: when you attack with it as part of the Attack action, you can make one extra attack with a different Light weapon as a Bonus Action. Don't add your ability modifier to that attack's damage unless it's negative.",
  LD: "Loading: you can fire only one piece of ammunition per action, Bonus Action or Reaction, however many attacks you have.",
  R: "Reach: adds 5 ft to your reach when you attack with it, including Opportunity Attacks.",
  T: "Thrown: throw it to make a ranged attack, using the same ability as for a melee attack with it.",
  "2H": "Two-Handed: needs two hands when you attack with it.",
  V: "Versatile: one or two hands. With two hands, use the larger damage die shown in brackets.",
  S: "Special: this weapon has a special rule; open its reference.",
  RLD: "Reload: a limited number of shots before you must reload as an action or Bonus Action.",
};
const MASTERY_HELP = {
  Cleave: "Cleave: when you hit with a melee attack, make one more attack against a second creature within 5 ft of the first and within your reach. No ability modifier to its damage unless negative. Once per turn.",
  Graze: "Graze: when you miss, the target still takes damage equal to your ability modifier for this attack.",
  Nick: "Nick: the extra attack from the Light property can be part of the Attack action instead of a Bonus Action. Once per turn.",
  Push: "Push: when you hit, you can push a Large or smaller creature up to 10 ft straight away from you.",
  Sap: "Sap: when you hit, the creature has Disadvantage on its next attack roll before the start of your next turn.",
  Slow: "Slow: when you hit and deal damage, the creature's Speed drops by 10 ft until the start of your next turn (it doesn't stack).",
  Topple: "Topple: when you hit, the creature makes a Constitution save (DC 8 + the attack's ability modifier + proficiency bonus) or falls Prone.",
  Vex: "Vex: when you hit and deal damage, you have Advantage on your next attack roll against that creature before the end of your next turn.",
};
const COIN_HELP = {
  cp: "Copper pieces. 10 cp = 1 sp; 100 cp = 1 gp.",
  sp: "Silver pieces. 1 sp = 10 cp; 10 sp = 1 gp.",
  ep: "Electrum pieces. 1 ep = 5 sp = 50 cp; 2 ep = 1 gp.",
  gp: "Gold pieces, the standard currency. 1 gp = 10 sp = 100 cp.",
  pp: "Platinum pieces. 1 pp = 10 gp.",
};

const PROF_KINDS = [["armor", "Armor training"], ["weapon", "Weapons"], ["mastery", "Weapon mastery"],
  ["tool", "Tools"], ["language", "Languages"]];

const SIZES = { S: "Small", M: "Medium" };

// ---------------------------------------------------------------- data

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const readJSON = (id) => JSON.parse($(`#${id}`)?.textContent || "null");
let state = readJSON("character-data");
// The page as it came from its file, before anything ran: what Save writes
// back, with the three JSON documents replaced.
const PRISTINE = "<!DOCTYPE html>\n" + document.documentElement.outerHTML;

const lc = (s) => String(s ?? "").trim().toLowerCase();
const indexBy = (list, key = "name") => new Map((list || []).map((x) => [lc(x[key]), x]));

// The rules, built from the file's rules data by useRules: REF is the
// summary for menus and numbers, OFFLINE every rules row ("kind/name" in
// lower case) and the class features, SOURCES the attribution.
let RULES, REF, OFFLINE, SOURCES;
let refSkills, refItems, refSpells, refClasses, refSpecies, refMasteries, refBackgrounds, refFeats, refOptional;
function useRules(data) {
  RULES = data;
  ({ ref: REF, offline: OFFLINE, sources: SOURCES } = Rules.build(data));
  refSkills = REF.skills?.length ? REF.skills : FALLBACK_SKILLS;
  refItems = indexBy(REF.items);
  refSpells = indexBy(REF.spells);
  refClasses = indexBy(REF.classes);
  refSpecies = indexBy(REF.species);
  refMasteries = indexBy(REF.weapon_masteries);
  refBackgrounds = indexBy(REF.backgrounds);
  refFeats = indexBy(REF.feats);
  refOptional = indexBy(REF.optional_features);
}
// The rules data in the file gets every check chosen files get (Rules.check):
// a sheet file can come from anyone. If it fails, the sheet opens without it.
let rulesProblem = null;
function checkedRules(data) {
  try { return Rules.check(data); } catch (err) {
    if (!(err instanceof Rules.LoadError)) throw err;
    rulesProblem = err.problems[0];
    return null;
  }
}
useRules(checkedRules(readJSON("rules-data")));
// Where the Rules data button is, for messages.
const RULES_BUTTON = "Rules data in the top bar (under ⋯ on a phone)";

// Saved versions, newest first (history.js), and the character as the file
// had it: the first save records that as "Before history began".
let HISTORY = History.fromFile(readJSON("history-data"));
let BEFORE = null;

let dirty = false;
let saving = false;
let classFeatures = [];   // this character's class and subclass features

// ---------------------------------------------------------------- helpers

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "class") node.className = v;
    else if (k === "dataset") Object.assign(node.dataset, v);
    else if (k === "value") node.value = v; // property, so <textarea> gets it too
    else if (k in node && typeof v !== "string") node[k] = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

const signed = (n) => (n >= 0 ? "+" : "−") + Math.abs(n);
const mod = (score) => Math.floor(((Number(score) || 0) - 10) / 2);
const abilityMod = (a) => mod(state[a]);
const totalLevel = () => state.classes.reduce((s, c) => s + (Number(c.level) || 0), 0);
const profBonus = () => 2 + Math.floor((Math.max(totalLevel(), 1) - 1) / 4);
const skillEntry = (name) => state.skills.find((s) => lc(s.skill) === lc(name));
const hasProf = (kind, name) => state.proficiencies.some((p) => p.kind === kind && lc(p.name) === lc(name));
const classRef = (name) => refClasses.get(lc(name));
const subclassRef = (cls) => classRef(cls.class)?.subclasses?.find((s) => s.short_name === cls.subclass);
const ordinal = (n) => n + ({ 1: "st", 2: "nd", 3: "rd" }[n] || "th");

function escapeHTML(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// Turns the plain text produced by the importer back into simple HTML:
// paragraphs, "• " bullet lists and " | " separated tables.
function rulesHTML(text) {
  if (!text) return "<p class=\"empty-note\">No description.</p>";
  let out = "";
  for (const block of String(text).split(/\n{2,}/)) {
    const lines = block.split("\n");
    let i = 0;
    while (i < lines.length) {
      if (lines[i].startsWith("• ")) {
        out += "<ul>";
        while (i < lines.length && lines[i].startsWith("• ")) out += `<li>${escapeHTML(lines[i++].slice(2))}</li>`;
        out += "</ul>";
      } else if (lines[i].includes(" | ") || (i + 1 < lines.length && lines[i + 1].includes(" | "))) {
        let caption = "";
        if (!lines[i].includes(" | ")) caption = lines[i++];
        out += `<table>${caption ? `<caption>${escapeHTML(caption)}</caption>` : ""}`;
        let first = true;
        while (i < lines.length && lines[i].includes(" | ")) {
          const tag = first ? "th" : "td";
          out += "<tr>" + lines[i++].split(" | ").map((c) => `<${tag}>${escapeHTML(c)}</${tag}>`).join("") + "</tr>";
          first = false;
        }
        out += "</table>";
      } else {
        out += `<p>${escapeHTML(lines[i++])}</p>`;
      }
    }
  }
  return out;
}

// A rules row by kind and name; species variants need "?species=...",
// subclasses "?class=...". Async for its callers' sake.
async function fetchRef(kind, name, query = "") {
  const q = query ? "?" + new URLSearchParams(query.slice(1)).toString() : "";
  return OFFLINE.refs[lc(`${kind}/${name}${q}`)] ?? null;
}

let toastTimer;
function toast(msg, ms = 3200) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}

// Every edit bumps editGen; a save only marks the sheet clean if nothing
// changed while it was in flight. Autosave runs AUTOSAVE_MS after the last edit.
let editGen = 0;
let autosaveTimer = null;
const AUTOSAVE_MS = 1500;
const autosaveWanted = () => localStorage.getItem("tome-autosave") !== "off";

function markDirty() {
  editGen += 1;
  recordUndo();
  scheduleAutosave();
  if (!dirty) {
    dirty = true;
    const s = $("#save-state");
    s.textContent = "Unsaved changes";
    s.className = "save-state dirty";
  }
}

function markClean(msg = "Saved") {
  dirty = false;
  const s = $("#save-state");
  s.textContent = msg;
  s.className = "save-state";
}

// Pip row: `used` of `total` filled; clicking sets the count.
function pips(total, used, onSet, help = "") {
  const row = h("span", { class: "pips spent" });
  for (let i = 0; i < total; i++) {
    row.append(h("button", {
      type: "button", class: "pip" + (i < used ? " on" : ""), "aria-label": `${i + 1} of ${total}`,
      onclick: () => onSet(i < used ? i : i + 1),
    }));
  }
  return help ? explain(row, `${help}: ${used} of ${total}. Click a circle to set how many are marked.`) : row;
}

// ---------------------------------------------------------------- tooltips

// Any element can explain itself in a popup: data-help="text" in the HTML, or
// explain(el, calc) from code. calc is a string, an object, or a function that
// returns one (evaluated when the popup opens, so it is never stale):
//   { title, formula, rows: [[label, value], ...], total, notes: [...] }
const calcs = new WeakMap();

function explain(el, calc) {
  if (!el) return el;
  calcs.set(el, calc);
  el.classList.add("has-tip");
  // Worked-out numbers (a breakdown, not a sentence) get the dotted underline.
  el.classList.toggle("calc", typeof calc !== "string");
  if (!el.matches("button, a, input, select, textarea, label, [tabindex]")) el.tabIndex = 0;
  return el;
}

let tipTarget = null;
let tipPinned = false;

function tipBody(el) {
  let c = calcs.get(el) ?? el.dataset.help;
  if (typeof c === "function") c = c();
  if (!c) return null;
  if (typeof c === "string") return [h("p", {}, c)];
  const out = [];
  if (c.title) out.push(h("div", { class: "tip-title" }, c.title));
  if (c.formula) out.push(h("div", { class: "tip-formula" }, c.formula));
  if (c.rows?.length || c.total != null) {
    out.push(h("table", {},
      (c.rows || []).map(([label, value]) => h("tr", {}, h("td", {}, label), h("td", {}, String(value)))),
      c.total != null ? h("tr", { class: "total" }, h("td", {}, c.totalLabel || "Total"), h("td", {}, String(c.total))) : null));
  }
  for (const n of c.notes || []) if (n) out.push(h("p", {}, n));
  return out;
}

function showTip(el, pinned = false) {
  const body = tipBody(el);
  if (!body) return;
  const tip = $("#tip");
  tip.replaceChildren(...body);
  tip.hidden = false;
  tipTarget = el;
  tipPinned = pinned;
  // Below the element, or above it if there's no room; kept on screen.
  const r = el.getBoundingClientRect();
  const t = tip.getBoundingClientRect();
  let top = r.bottom + 8;
  if (top + t.height > innerHeight - 8 && r.top - t.height - 8 > 0) top = r.top - t.height - 8;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - t.width / 2), innerWidth - t.width - 8);
  tip.style.top = `${Math.max(8, top)}px`;
  tip.style.left = `${left}px`;
}

function hideTip() {
  $("#tip").hidden = true;
  tipTarget = null;
  tipPinned = false;
}

const tipOwner = (node) => node?.closest?.(".has-tip, [data-help]");

function initTips() {
  // Inputs inside a label share the label's explanation.
  for (const label of $$("label")) {
    const tipped = label.querySelector("[data-help]:not(input):not(select):not(textarea)");
    for (const ctrl of label.querySelectorAll("input, select, textarea")) {
      if (tipped && !ctrl.dataset.help) ctrl.dataset.help = tipped.dataset.help;
    }
  }
  for (const el of $$("[data-help]")) explain(el, el.dataset.help);
  // Hover shows after a short pause, so sweeping the mouse across the page
  // doesn't flash a popup for everything it passes.
  let hoverTimer;
  document.addEventListener("mouseover", (e) => {
    const el = tipOwner(e.target);
    if (el === tipTarget || tipPinned) return;
    clearTimeout(hoverTimer);
    if (!el) { hideTip(); return; }
    hoverTimer = setTimeout(() => { if (!tipPinned) showTip(el); }, tipTarget ? 60 : 280);
  });
  document.addEventListener("input", () => { if (!tipPinned) hideTip(); });
  document.addEventListener("focusin", (e) => {
    const el = tipOwner(e.target);
    if (el && el !== tipTarget) showTip(el); else if (!el && !tipPinned) hideTip();
  });
  // Tap or click a value (not a control) to pin its explanation open.
  document.addEventListener("click", (e) => {
    const el = tipOwner(e.target);
    const control = e.target.closest("button, a, input, select, textarea, label");
    if (el && !control) { tipPinned && tipTarget === el ? hideTip() : showTip(el, true); return; }
    if (!e.target.closest("#tip")) hideTip();
  });
  document.addEventListener("scroll", () => { if (!tipPinned) hideTip(); }, true);
}

// ---------------------------------------------------------------- calculations
// Each returns a calc object for explain(). The numbers on the sheet use the
// same functions, so the popup always matches what is shown.

const exhaustionRows = () => (d20Penalty() ? [[`Exhaustion (level ${state.exhaustion})`, `−${d20Penalty()}`]] : []);
const abbr = (a) => ABILITY_NAMES[a].slice(0, 3);

function abilityCalc(a) {
  const score = Number(state[a]) || 0;
  return {
    title: `${ABILITY_NAMES[a]} modifier`, formula: "(score − 10) ÷ 2, rounded down",
    rows: [
      ...(originsTracked() ? [["Base score", origin(a).base],
        [`Background${state.background ? ` (${state.background})` : ""}`, signed(origin(a).background)],
        ...(otherIncrease(a) ? [["Other (feats, ASIs)", signed(otherIncrease(a))]] : [])] : []),
      ["Score", score], [`(${score} − 10) ÷ 2`, String((score - 10) / 2).replace("-", "−")]],
    total: signed(mod(score)),
    notes: ["Used for checks, saving throws and attacks with this ability.", originsTracked() ? null : "Track base scores on this page to see where the score comes from."],
  };
}

function profCalc() {
  const lvl = totalLevel();
  return {
    title: "Proficiency bonus", formula: "2 + (character level − 1) ÷ 4, rounded down",
    rows: [["Character level", lvl || 1]], total: signed(profBonus()),
    notes: ["It goes up at levels 5, 9, 13 and 17. Added to anything you're proficient in."],
  };
}

function levelCalc() {
  const lvl = totalLevel();
  const notes = [];
  if (lvl > 1 && (state.xp || 0) < XP_TABLE[lvl - 1]) {
    notes.push(`Your XP (${(state.xp || 0).toLocaleString()}) is below the ${XP_TABLE[lvl - 1].toLocaleString()} needed for level ${lvl}. That's fine if your group levels by milestones.`);
  }
  if (lvl > 0 && lvl < 20) {
    notes.push(`Level ${lvl + 1} needs ${XP_TABLE[lvl].toLocaleString()} XP; you have ${(state.xp || 0).toLocaleString()}.`);
  }
  return {
    title: "Character level", formula: "sum of your class levels",
    rows: state.classes.filter((c) => c.class).map((c) => [`${c.class}${c.subclass ? ` (${c.subclass})` : ""}`, c.level]),
    total: lvl, notes,
  };
}

function saveCalc(a) {
  const prof = state.saves.includes(a);
  const rows = [[`${ABILITY_NAMES[a]} modifier`, signed(abilityMod(a))]];
  rows.push(prof ? ["Proficiency bonus (proficient)", signed(profBonus())] : ["Not proficient", "+0"]);
  rows.push(...exhaustionRows(), ...effectDiceRows("saveDice"));
  return {
    title: `${ABILITY_NAMES[a]} saving throw`, formula: `${abbr(a)} modifier + proficiency bonus if proficient`,
    rows, total: signed(saveBonus(a)) + effectDice("saveDice"), notes: modeNotes(rollReasons("save", a)),
  };
}
const saveBonus = (a) => abilityMod(a) + (state.saves.includes(a) ? profBonus() : 0) - d20Penalty();

function skillCalc(sk) {
  const s = skillEntry(sk.name);
  const rows = [[`${ABILITY_NAMES[sk.ability]} modifier`, signed(abilityMod(sk.ability))]];
  if (!s) rows.push(["Not proficient", "+0"]);
  else if (s.expertise) rows.push([`Expertise (2 × proficiency ${signed(profBonus())})`, signed(2 * profBonus())]);
  else rows.push(["Proficiency bonus (proficient)", signed(profBonus())]);
  rows.push(...exhaustionRows());
  return {
    title: `${sk.name} check`, formula: `${abbr(sk.ability)} modifier + proficiency (doubled with expertise)`,
    rows, total: signed(skillBonus(sk.name, sk.ability) - d20Penalty()),
    notes: [...modeNotes(rollReasons("check", sk.ability, sk.name)), "Click the name for what the skill covers."],
  };
}

// Passive score: 10 + the skill, +5 with Advantage on its checks, −5 with Disadvantage.
function passiveScore(name, ability) {
  const m = rollReasons("check", ability, name).mode;
  return 10 + skillBonus(name, ability) + (m === "adv" ? 5 : m === "dis" ? -5 : 0);
}

function passiveCalc(name, ability) {
  const s = skillEntry(name);
  const rows = [["Base", 10], [`${ABILITY_NAMES[ability]} modifier`, signed(abilityMod(ability))]];
  if (s) rows.push([s.expertise ? "Expertise (2 × proficiency)" : "Proficiency bonus", signed((s.expertise ? 2 : 1) * profBonus())]);
  const rr = rollReasons("check", ability, name);
  if (rr.mode === "dis") rows.push([`Disadvantage (${rr.dis.join(", ")})`, "−5"]);
  if (rr.mode === "adv") rows.push([`Advantage (${rr.adv.join(", ")})`, "+5"]);
  return {
    title: `Passive ${name}`, formula: `10 + ${name} modifier`, rows, total: passiveScore(name, ability),
    notes: ["Used when the DM checks without a roll, such as noticing a hidden creature. Advantage adds 5, disadvantage subtracts 5. It isn't a d20 roll, so Exhaustion doesn't lower it."],
  };
}

function initiativeCalc() {
  const rows = [["Dexterity modifier", signed(abilityMod("dex"))]];
  if (state.initiative_bonus) rows.push(["Bonus field", signed(state.initiative_bonus)]);
  rows.push(...exhaustionRows());
  return {
    title: "Initiative", formula: "Dexterity check: Dex modifier + bonuses", rows,
    total: signed(initiative()), notes: ["Roll d20 + this at the start of combat.", ...modeNotes(rollReasons("initiative", "dex"))],
  };
}
const initiative = () => abilityMod("dex") + (state.initiative_bonus || 0) - d20Penalty();

// Fixed hit points (SRD 5.2.1): the first class's die at level 1, then the die's
// average rounded up (die ÷ 2 + 1) for every other level; Con modifier each level.
function hpCalc() {
  const rows = [];
  const con = abilityMod("con");
  let total = 0;
  let levels = 0;
  state.classes.forEach((c, i) => {
    const die = classRef(c.class)?.hit_die;
    if (!die || !c.level) return;
    levels += c.level;
    if (i === 0) { rows.push([`Level 1 ${c.class}: d${die} maximum`, die]); total += die; }
    const rest = i === 0 ? c.level - 1 : c.level;
    if (rest > 0) { rows.push([`${rest} more ${c.class} level${rest > 1 ? "s" : ""} × ${die / 2 + 1} (d${die} average)`, rest * (die / 2 + 1)]); total += rest * (die / 2 + 1); }
  });
  if (levels) { rows.push([`Constitution ${signed(con)} × ${levels} levels`, signed(con * levels)]); total += con * levels; }
  if (lc(state.species) === "dwarf" && levels) { rows.push([`Dwarven Toughness: +1 × ${levels} levels`, `+${levels}`]); total += levels; }
  const notes = [];
  if (!levels) notes.push("Add a class to calculate hit points.");
  else if (total !== state.max_hp) notes.push(`You entered ${state.max_hp}. If you rolled for HP or have another bonus, keep your number; the field is never overwritten.`);
  else notes.push("Matches the number you entered.");
  return { title: "Maximum hit points (fixed values)", rows, total: levels ? total : null, totalLabel: "Expected", notes };
}

function hpSummaryCalc() {
  return {
    title: "Hit points",
    rows: [["Current", state.current_hp || 0], ["Temporary", state.temp_hp || 0], ["Maximum", state.max_hp || 0]],
    notes: ["Damage comes off temporary HP first. At 0 HP you fall unconscious and make death saving throws.", "Open the Combat page to take damage or heal; Other rolls to spend Hit Dice."],
  };
}

function hitDiceCalc(p) {
  const rows = state.classes.filter((c) => classRef(c.class)?.hit_die === p.die).map((c) => [`${c.class} level ${c.level}`, `${c.level} × d${p.die}`]);
  return {
    title: `d${p.die} Hit Dice`, formula: "one per level in a class with this die", rows,
    total: `${p.total - p.used} of ${p.total} left`, totalLabel: "Now",
    notes: [`Spend on a short rest: roll d${p.die} + Con (${signed(abilityMod("con"))}) and regain that many HP. A long rest restores them all.`],
  };
}

function carryCalc() {
  const coins = ["cp", "sp", "ep", "gp", "pp"].reduce((n, c) => n + (state[c] || 0), 0);
  const items = state.items.reduce((w, it) => w + itemWeight(it) * (it.quantity ?? 1), 0);
  const cap = (state.str || 0) * 15;
  return {
    title: "Carrying", formula: "capacity = Strength score × 15 lb",
    rows: [["Items (weight × quantity)", `${round2(items)} lb`], [`${coins} coins (50 per lb)`, `${round2(coins / 50)} lb`],
      ["Capacity", `${state.str || 0} × 15 = ${cap} lb`]],
    total: `${round2(items + coins / 50)} lb`, totalLabel: "Carried",
    notes: ["You can push, drag or lift up to twice this, but your speed drops to 5 ft while you do. Items without a weight use the rules weight."],
  };
}
const round2 = (n) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------- scalar fields

// Every element with data-field is bound to state[field]; data-type converts.
document.addEventListener("input", (e) => {
  const input = e.target;
  const field = input.dataset?.field;
  if (!field) return;
  let v = input.type === "checkbox" ? input.checked : input.value;
  if (input.dataset.type === "int") v = parseInt(v, 10) || 0;
  state[field] = v;
  markDirty();
  onFieldChange(field);
});

function fillFields() {
  for (const input of $$("[data-field]")) {
    const v = state[input.dataset.field];
    if (input.type === "checkbox") input.checked = !!v;
    else if (document.activeElement !== input) input.value = v ?? "";
  }
}

// Free-text fields that no derived value depends on.
const TEXT_FIELDS = new Set(["player", "alignment", "personality", "ideals", "bonds", "flaws", "appearance", "backstory", "notes"]);

function onFieldChange(field) {
  if (TEXT_FIELDS.has(field)) return;
  if (field === "species") {
    state.lineage = "";
    renderSpeciesOptions();
    applySpecies();
    loadOriginTexts();
  } else if (field === "lineage") {
    loadOriginTexts();
  } else if (field === "background") {
    applyBackground();
    loadOriginTexts();
    renderOrigins();
  } else if (field === "deity" || field === "title") {
    applyTheme();
    return;
  } else if (field === "name") {
    document.title = `${state.name || "Unnamed"} — Tome`;
    renderSummary();
    return;
  }
  recompute();
}

// ---------------------------------------------------------------- rules automation

// Species set speed and size only; ability scores come from the background
// and every character starts with Common plus two standard languages.
function applySpecies() {
  const sp = refSpecies.get(lc(state.species));
  if (!sp) return;
  const notes = [];
  if (sp.speed && state.speed !== sp.speed) {
    state.speed = sp.speed;
    notes.push(`speed ${sp.speed} ft`);
  }
  const sizes = (sp.size || "").split("/");
  state.size = sizes.length === 1 ? sizes[0] : sizes.includes(state.size) ? state.size : "";
  if (state.size) notes.push(`size ${SIZES[state.size] || state.size}`);
  if (!hasProf("language", "Common")) {
    state.proficiencies.push({ kind: "language", name: "Common" });
    notes.push("Common");
  }
  renderProficiencies();
  fillFields();
  renderSizeOptions();
  const choices = [];
  if (sizes.length > 1) choices.push("your size");
  if (sp.variants?.length) choices.push("a lineage");
  choices.push("two standard languages");
  toast(`${sp.name}: ${notes.length ? "set " + notes.join(", ") + ". " : ""}Choose ${choices.join(", ")}.`, 6000);
}

async function applyBackground() {
  const bg = refBackgrounds.get(lc(state.background));
  if (!bg) return;
  const added = [];
  for (const skill of bg.skills || []) {
    if (!skillEntry(skill)) {
      state.skills.push({ skill, expertise: false });
      added.push(skill);
    }
  }
  for (const tool of bg.tools || []) {
    if (!hasProf("tool", tool)) {
      state.proficiencies.push({ kind: "tool", name: tool });
      added.push(tool);
    }
  }
  if (bg.feat && !state.features.some((f) => lc(f.name) === lc(bg.feat))) {
    const row = await fetchRef("feats", bg.feat_ref || bg.feat);
    state.features.push({ name: bg.feat, source: "background", text: row?.text || "" });
    added.push(`${bg.feat} (origin feat)`);
    renderCustomFeatures();
  }
  renderSkills();
  renderProficiencies();
  const abilities = (bg.abilities || []).map((a) => ABILITY_NAMES[a]).join(", ");
  toast(`${bg.name}: added ${added.join(", ") || "nothing new"}.` +
    (abilities ? ` Increase ${abilities}: +2 to one and +1 to another, or +1 to all three (max 20).` : ""), 9000);
}

// When the first class is chosen: saving throws, armor training, weapon and
// tool proficiencies.
function applyFirstClass(name) {
  const cls = classRef(name);
  if (!cls) return;
  state.saves = [...(cls.saves || [])];
  const add = (kind, list) => (list || []).forEach((n) => {
    const nice = n.charAt(0).toUpperCase() + n.slice(1);
    if (!hasProf(kind, nice)) state.proficiencies.push({ kind, name: nice });
  });
  add("armor", cls.armor);
  add("weapon", cls.weapons);
  add("tool", cls.tools);
  renderProficiencies();
  const choose = cls.skill_choices?.choose;
  const masteries = masteryCount(cls, 1);
  toast(`${cls.name}: saving throws and proficiencies set.` +
    (choose ? ` Choose ${choose.count} skills: ${choose.from.map((s) => s.replace(/\b\w/g, (c) => c.toUpperCase())).join(", ")}.` : "") +
    (masteries ? ` Pick ${masteries} weapons to master.` : ""), 9000);
}

// Weapons a class lets you master at a class level (Weapon Mastery feature).
function masteryCount(cls, level) {
  let n = 0;
  for (const [lvl, count] of Object.entries(cls?.weapon_masteries || {})) if (level >= Number(lvl)) n = Math.max(n, count);
  return n;
}

// ---------------------------------------------------------------- identity

function renderSelect(select, values, current, blank = "—") {
  select.replaceChildren(h("option", { value: "" }, blank));
  for (const v of values) {
    const [value, label] = Array.isArray(v) ? v : [v, v];
    select.append(h("option", { value }, label));
  }
  // Keep values that are not in the list (custom or from another source).
  if (current && !values.some((v) => (Array.isArray(v) ? v[0] : v) === current)) {
    select.append(h("option", { value: current }, `${current} (custom)`));
  }
  select.value = current || "";
}

function renderIdentityOptions() {
  renderSelect($("#species-select"), (REF.species || []).map((r) => r.name), state.species);
  renderSpeciesOptions();
  renderSelect($("#background-select"), (REF.backgrounds || []).map((b) => b.name), state.background);
  renderSelect($("#alignment-select"), ALIGNMENTS, state.alignment);
  renderSelect($("#exhaustion-select"), EXHAUSTION.map((label, i) => [String(i), label]), String(state.exhaustion || 0), null);
  $("#exhaustion-select").firstChild.remove(); // no blank option
  $("#exhaustion-select").value = String(state.exhaustion || 0);
}

function renderSpeciesOptions() {
  const sp = refSpecies.get(lc(state.species));
  const variants = sp?.variants || [];
  const sel = $("#lineage-select");
  renderSelect(sel, variants, state.lineage);
  sel.disabled = variants.length === 0 && !state.lineage;
  renderSizeOptions();
}

function renderSizeOptions() {
  const sp = refSpecies.get(lc(state.species));
  const sizes = sp ? sp.size.split("/") : ["S", "M"];
  const sel = $("#size-select");
  renderSelect(sel, sizes.map((s) => [s, SIZES[s] || s]), state.size);
  sel.disabled = sizes.length === 1 && state.size === sizes[0];
}

function renderClasses() {
  const list = $("#class-list");
  list.replaceChildren();
  if (state.classes.length === 0) list.append(h("p", { class: "empty-note" }, "No class yet — add one."));
  state.classes.forEach((cls, i) => {
    const ref = classRef(cls.class);
    const classSel = h("select", {
      "aria-label": "Class", "data-help": i === 0
        ? "Your starting class. It sets your saving throws, armor and weapon training, Hit Dice and spellcasting."
        : "A multiclass. You gain its features from level 1 but only some of its proficiencies, and keep your first class's saving throws.",
      oninput: () => {
        const wasEmpty = !state.classes.some((c, j) => j !== i && c.class) && !cls.class;
        cls.class = classSel.value;
        cls.subclass = "";
        if (i === 0 && wasEmpty && state.saves.length === 0) applyFirstClass(cls.class);
        markDirty(); renderClasses(); loadClassFeatures(); recompute();
      },
    });
    renderSelect(classSel, (REF.classes || []).map((c) => c.name), cls.class, "Choose class");
    const subSel = h("select", {
      "aria-label": ref?.subclass_title || "Subclass",
      "data-help": `${ref?.subclass_title || "Subclass"}: chosen at ${cls.class || "class"} level 3. Its features appear on the Features page.`,
      oninput: () => { cls.subclass = subSel.value; markDirty(); loadClassFeatures(); recompute(); },
    });
    renderSelect(subSel, (ref?.subclasses || []).map((s) => [s.short_name, s.name]), cls.subclass,
      ref?.subclass_title ? `${ref.subclass_title}…` : "Subclass…");
    const lvl = h("input", {
      type: "number", min: "1", max: "20", value: cls.level || 1, "aria-label": "Level",
      "data-help": "Levels in this class (1–20). Your character level is the total of all class levels; it sets your proficiency bonus.",
      oninput: () => { cls.level = Math.min(20, Math.max(1, parseInt(lvl.value, 10) || 1)); markDirty(); recompute(); renderAutoFeatures(); },
    });
    list.append(h("div", { class: "class-row" },
      classSel, subSel,
      h("span", { class: "lvl" }, "Level", lvl),
      ref ? h("button", { type: "button", class: "small", "data-help": `Hit die, saving throws and training for ${cls.class}.`, onclick: () => openRef("classes", cls.class) }, "Info") : null,
      h("button", {
        type: "button", class: "icon", "aria-label": "Remove class", "data-help": "Remove this class.",
        onclick: () => { state.classes.splice(i, 1); markDirty(); renderClasses(); loadClassFeatures(); recompute(); },
      }, "×"),
    ));
  });
}

function renderClassLine() {
  const parts = state.classes.filter((c) => c.class).map((c) => {
    const sub = subclassRef(c);
    return `${c.class} ${c.level}${sub ? ` (${sub.short_name})` : ""}`;
  });
  const lvl = totalLevel();
  const xpLevel = XP_TABLE.filter((t) => (state.xp || 0) >= t).length;
  let line = parts.length ? (parts.length > 1 ? `${parts.join(" / ")} · Level ${lvl}` : parts[0]) : "No class";
  if (state.species) line += ` · ${state.species}${state.lineage ? ` (${state.lineage})` : ""}`;
  if (lvl > 0 && lvl < 20) {
    line += xpLevel > lvl ? " · Level up available" : ` · Next level at ${XP_TABLE[lvl].toLocaleString()} XP`;
  }
  explain($("#class-line"), levelCalc).textContent = line;
}

// ---------------------------------------------------------------- abilities, saves, skills

function renderAbilities() {
  const box = $("#abilities");
  box.replaceChildren(...ABILITIES.map((a) => h("div", { class: "ability" },
    explain(h("span", { class: "abbr" }, ABILITY_NAMES[a]),
      `Your ${ABILITY_NAMES[a]} score: the standard array (15, 14, 13, 12, 10, 8), point buy or rolls, plus your background's increases. Type it in the box below.`),
    explain(h("span", { class: "mod", id: `mod-${a}` }, signed(abilityMod(a))), () => abilityCalc(a)),
    h("input", { type: "number", min: "1", max: "30", dataset: { field: a, type: "int", help: `${ABILITY_NAMES[a]} score (1–30; 20 is the normal maximum). Everything that uses ${ABILITY_NAMES[a]} updates when you change it.` }, value: state[a], "aria-label": `${ABILITY_NAMES[a]} score` }),
  )));
}

// Exhaustion (SRD 5.2.1): every d20 test is reduced by 2 per level.
const d20Penalty = () => 2 * Math.min(5, state.exhaustion || 0);

// Small tags beside a modifier: proficiency, and bonuses or penalties in play.
function profMark(level, what) {
  if (!level) return null;
  const pb = profBonus();
  return explain(h("span", { class: "mark prof" + (level === 2 ? " expert" : "") }, level === 2 ? `Expertise +${2 * pb}` : `Prof +${pb}`),
    level === 2 ? `Expertise in ${what}: twice your proficiency bonus (+${2 * pb}) is in the modifier.` : `Proficient in ${what}: your proficiency bonus (+${pb}) is in the modifier.`);
}
function bonusMarks(diceKey) {
  const out = (diceKey ? effectsWith(diceKey) : []).map((e) => explain(h("span", { class: "mark fx" }, `+${e[diceKey]} ${e.name}`),
    `${e.name} is on you: roll ${e[diceKey]} and add it. Switch it off on the Combat page when it ends.`));
  if (d20Penalty()) out.push(explain(h("span", { class: "mark bad" }, `−${d20Penalty()} Exhaustion`), `Exhaustion level ${state.exhaustion}: −${d20Penalty()} on every d20 test, already in the modifier.`));
  return out;
}

// One scale for a list of d20 rolls, so their widgets line up.
function d20Scale(bonuses, dice = "") {
  const extra = parseDice(dice).dice;
  return { lo: 1 + Math.min(...bonuses) + extra.reduce((t, [n]) => t + n, 0), hi: 20 + Math.max(...bonuses) + extra.reduce((t, [n, m]) => t + n * m, 0) };
}

function renderSaves() {
  const scale = d20Scale(ABILITIES.map(saveBonus), effectDice("saveDice"));
  $("#saves").replaceChildren(...ABILITIES.map((a) => {
    const prof = state.saves.includes(a);
    return h("li", { class: prof ? "prof" : "" },
      h("button", {
        type: "button", class: "dot" + (prof ? " on" : ""), "aria-pressed": prof, "aria-label": `${ABILITY_NAMES[a]} save proficiency`,
        "data-help": prof ? `Proficient in ${ABILITY_NAMES[a]} saves (click to remove).` : `Not proficient in ${ABILITY_NAMES[a]} saves (click to add). Your first class gives two.`,
        onclick: () => {
          state.saves = prof ? state.saves.filter((s) => s !== a) : [...state.saves, a];
          markDirty(); renderSaves(); renderSummary();
        },
      }),
      explain(h("span", { class: "val" }, signed(saveBonus(a))), () => saveCalc(a)),
      explain(h("span", { class: "name" }, ABILITY_NAMES[a]), `Roll d20 + this when a spell, trap or other effect calls for a ${ABILITY_NAMES[a]} saving throw. Meet or beat the DC to succeed.`),
      h("span", { class: "marks" }, profMark(prof ? 1 : 0, `${ABILITY_NAMES[a]} saves`), ...bonusMarks("saveDice"), disBadge("save", a)),
      rollReasons("save", a).fail.length ? h("span", { class: "d20w fails" }, "fails automatically")
        : d20Widget({ what: `${ABILITY_NAMES[a]} save`, bonus: saveBonus(a), dice: effectDice("saveDice"), mode: rollReasons("save", a).mode, ...scale }),
    );
  }));
}

// Skill modifier before exhaustion (passive scores are not d20 tests).
function skillBonus(name, ability) {
  const s = skillEntry(name);
  const mult = s ? (s.expertise ? 2 : 1) : 0;
  return abilityMod(ability) + mult * profBonus();
}

function renderSkills() {
  const scale = d20Scale(refSkills.map((sk) => skillBonus(sk.name, sk.ability) - d20Penalty()));
  $("#skills").replaceChildren(...refSkills.map((sk) => {
    const s = skillEntry(sk.name);
    const cls = s ? (s.expertise ? " expert" : " on") : "";
    return h("li", { class: s ? (s.expertise ? "prof expert" : "prof") : "" },
      h("button", {
        type: "button", class: "dot" + cls, "aria-label": `${sk.name} proficiency`,
        "data-help": s ? (s.expertise ? "Expertise: double proficiency bonus. Click to remove." : "Proficient. Click again for expertise.") : "Not proficient. Click to add proficiency.",
        onclick: () => {
          if (!s) state.skills.push({ skill: sk.name, expertise: false });
          else if (!s.expertise) s.expertise = true;
          else state.skills = state.skills.filter((x) => x !== s);
          markDirty(); renderSkills(); renderSummary();
        },
      }),
      explain(h("span", { class: "val" }, signed(skillBonus(sk.name, sk.ability) - d20Penalty())), () => skillCalc(sk)),
      h("button", { type: "button", class: "link name", "data-help": `${sk.name} (${ABILITY_NAMES[sk.ability]}). Click to read what it covers.`, onclick: () => openRef("skills", sk.name) }, sk.name),
      h("span", { class: "marks" }, profMark(s ? (s.expertise ? 2 : 1) : 0, sk.name), ...bonusMarks(), disBadge("check", sk.ability, sk.name)),
      d20Widget({ what: `${sk.name} check`, bonus: skillBonus(sk.name, sk.ability) - d20Penalty(), mode: rollReasons("check", sk.ability, sk.name).mode, ...scale }),
      explain(h("span", { class: "abl" }, sk.ability), `${sk.name} checks use your ${ABILITY_NAMES[sk.ability]} modifier. The DM can ask for a different ability when it fits better.`),
    );
  }));
  renderPassives();
}

function renderPassives() {
  const p = (name, ab) => explain(h("span", {}, `Passive ${name} `, h("b", {}, passiveScore(name, ab))), () => passiveCalc(name, ab));
  $("#passives").replaceChildren(p("Perception", "wis"), p("Investigation", "int"), p("Insight", "wis"));
}

// ---------------------------------------------------------------- proficiencies

// Weapons the character's classes let them master right now.
function masteriesAllowed() {
  return state.classes.reduce((n, c) => Math.max(n, masteryCount(classRef(c.class), c.level)), 0);
}

function renderProficiencies() {
  const box = $("#proficiencies");
  box.replaceChildren();
  for (const [kind, label] of PROF_KINDS) {
    const chips = h("div", { class: "chips" });
    state.proficiencies.filter((p) => p.kind === kind).forEach((p) => {
      const ref = kind === "mastery" ? refItems.get(lc(p.name)) : null;
      const lang = kind === "language" ? (REF.languages || []).find((l) => lc(l.name) === lc(p.name)) : null;
      const chipHelp = {
        mastery: ref?.mastery ? MASTERY_HELP[ref.mastery] || `Mastery property: ${ref.mastery}.` : "A weapon you can use the mastery property of.",
        armor: `Trained with ${p.name}${/shield/i.test(p.name) ? "" : " armor"}: no penalties for wearing it.`,
        weapon: `Proficient with ${p.name}${/weapon/i.test(p.name) ? "" : " weapons"}: add your proficiency bonus (${signed(profBonus())}) to attack rolls.`,
        tool: `Proficient with ${p.name}: add your proficiency bonus (${signed(profBonus())}) to checks made with them.`,
        language: lang ? `${p.name}: ${lang.type || "standard"} language.` : `You speak, read and write ${p.name}.`,
      }[kind];
      chips.append(explain(h("span", { class: "chip" },
        ref?.mastery ? `${p.name} · ${ref.mastery}` : p.name, h("button", {
          type: "button", "aria-label": `Remove ${p.name}`,
          "data-help": `Remove ${p.name}.`,
          onclick: () => { state.proficiencies = state.proficiencies.filter((x) => x !== p); markDirty(); renderProficiencies(); recompute(); },
        }, "×")), chipHelp));
    });
    const input = h("input", {
      placeholder: "add…", "aria-label": `Add ${label.toLowerCase()}`,
      "data-help": `Type and press Enter to add to ${label.toLowerCase()}.`,
      list: { language: "language-options", mastery: "mastery-options" }[kind] || null,
      onkeydown: (e) => {
        if (e.key !== "Enter" || !input.value.trim()) return;
        e.preventDefault();
        const name = refItems.get(lc(input.value))?.name || input.value.trim();
        if (!hasProf(kind, name)) state.proficiencies.push({ kind, name });
        markDirty(); renderProficiencies(); recompute();
        $(`input[aria-label="Add ${label.toLowerCase()}"]`)?.focus();
      },
    });
    chips.append(input);
    const heading = h("h3", {}, label);
    if (kind === "mastery") {
      const allowed = masteriesAllowed();
      if (!allowed && !state.proficiencies.some((p) => p.kind === "mastery")) continue; // class has no Weapon Mastery
      heading.textContent += ` (${state.proficiencies.filter((p) => p.kind === "mastery").length} of ${allowed})`;
      explain(heading, () => ({
        title: "Weapon Mastery", formula: "number of weapon kinds from your class table",
        rows: state.classes.filter((c) => masteryCount(classRef(c.class), c.level)).map((c) =>
          [`${c.class} level ${c.level}`, masteryCount(classRef(c.class), c.level)]),
        total: allowed, totalLabel: "Allowed",
        notes: ["You can use the mastery property of these weapons. Swap one on each long rest."],
      }));
    } else {
      explain(heading, {
        armor: "Armor you are trained with. Without training: disadvantage on Strength and Dexterity d20 tests and no spellcasting; an untrained Shield gives no AC.",
        weapon: "Weapons you're proficient with add your proficiency bonus to attack rolls.",
        tool: "Add your proficiency bonus to ability checks made with these tools.",
        language: "Languages you can speak, read and write.",
      }[kind]);
    }
    box.append(h("div", { class: "prof-group" }, heading, chips));
  }
  if (!$("#language-options")) {
    document.body.append(
      h("datalist", { id: "language-options" }, (REF.languages || []).map((l) => h("option", { value: l.name }, l.type))),
      h("datalist", { id: "mastery-options" }, (REF.items || []).filter((i) => i.mastery).map((i) => h("option", { value: i.name }, i.mastery))));
  }
}

// ---------------------------------------------------------------- combat

// ---------------------------------------------------------------- active effects

// Effects switched on at the table that change numbers on the sheet. Spells
// are offered when they can be cast, features when the character has them.
// Each key is applied where that number is worked out, so its tooltip
// lists the effect as a row:
//   ac, speed (flat), speedMult, unarmoredBase (Mage Armor),
//   attackDice / saveDice (Bless), meleeWeaponAttack (Sacred Weapon),
//   weaponDamage (dice on a weapon hit), strDamage (Rage), resist, immune.
// The rest describe use and timing for the card:
//   when   when it's worth switching on;
//   ends   what ends it early (concentration is added for concentration spells);
//   use, duration, rounds   for features (spells take them from the reference);
//   endsWithCombat   switched off when combat ends (a round or less).
const classLevel = (name) => state.classes.filter((c) => c.class === name).reduce((s, c) => s + (Number(c.level) || 0), 0);
const rageDamage = () => { const l = classLevel("Barbarian"); return l >= 16 ? 4 : l >= 9 ? 3 : 2; };

const EFFECTS = [
  { name: "Shield of Faith", spell: true, targets: 1, ac: 2, text: "+2 AC for the duration.",
    when: "At the start of a fight, on whoever will take the most attacks. It's a Bonus Action, so you can still attack that turn." },
  { name: "Shield", spell: true, ac: 5, endsWithCombat: true, text: "+5 AC until the start of your next turn, including against the triggering attack, and no damage from Magic Missile.",
    when: "When an attack hits you by 5 or less, or Magic Missile targets you." },
  { name: "Mage Armor", spell: true, targets: 1, unarmoredBase: 13, text: "While you wear no armor, your base AC is 13 + your Dexterity modifier.",
    ends: ["you put on armor", "you dismiss it (Magic action)"], when: "At the start of the day if you don't wear armor: it lasts 8 hours." },
  { name: "Haste", spell: true, targets: 1, ac: 2, speedMult: 2, text: "+2 AC, Advantage on Dexterity saves, Speed doubled, and an extra limited action each turn. When it ends you can't move or act until after your next turn.",
    ends: ["when it ends, the target loses its next turn"], when: "On your strongest attacker in a fight that matters. Losing concentration costs the target a turn." },
  { name: "Longstrider", spell: true, targets: 1, speed: 10, text: "+10 ft Speed.", when: "Before travel or a chase." },
  { name: "Bless", spell: true, targets: 3, attackDice: "1d4", saveDice: "1d4", text: "Add 1d4 to every attack roll and saving throw.",
    when: "At the start of a fight where your side will make many attack rolls or saves. It can affect up to three creatures." },
  { name: "Heroism", spell: true, targets: 1, immune: ["Frightened"], text: "Immune to the Frightened condition, and gain Temporary Hit Points equal to the caster's spellcasting modifier at the start of each of your turns.",
    when: "Against enemies that frighten (dragons, undead, fiends), or to keep a front-liner topped up with Temporary Hit Points." },
  { name: "Divine Favor", spell: true, weaponDamage: "1d4 radiant", text: "Your weapon attacks deal an extra 1d4 Radiant damage on a hit.",
    when: "At the start of a fight where you'll attack with weapons for several rounds. It doesn't need concentration, so it stacks with Bless or Shield of Faith. It takes your Bonus Action and that turn's spell slot (no slotted Smite that turn)." },
  { name: "Protection from Evil and Good", spell: true, targets: 1, text: "Aberrations, Celestials, Elementals, Fey, Fiends and Undead have Disadvantage on attack rolls against you, and can't Charm, Frighten or possess you (you have Advantage on a new save against those).",
    when: "Against aberrations, celestials, elementals, fey, fiends or undead, especially ones that charm, frighten or possess." },
  { name: "Sacred Weapon", feature: true, meleeWeaponAttack: () => Math.max(1, abilityMod("cha")),
    text: "Add your Charisma modifier (minimum +1) to attack rolls with the imbued melee weapon, and choose Radiant or its normal damage type on each hit. It sheds Bright Light 20 ft. The sheet applies it to your first equipped melee weapon; reorder the Inventory to pick another.",
    use: "Part of the Attack action (no extra action)", duration: "10 minutes", rounds: 100,
    ends: ["you use it again", "you stop carrying the weapon", "you end it (no action)"],
    when: "On your first Attack action in a fight that will last a few rounds. It isn't concentration, so it stacks with Bless or Shield of Faith, and it's also a light source." },
  { name: "Rage", feature: true, strDamage: rageDamage, resist: ["Bludgeoning", "Piercing", "Slashing"], breaksConcentration: true, endsWithCombat: true,
    text: "Resistance to Bludgeoning, Piercing and Slashing damage, a bonus to damage with Strength attacks, and Advantage on Strength checks and saves. You can't cast spells or concentrate.",
    use: "Bonus Action, not in Heavy armor", duration: "until the end of your next turn; extend it each turn (attack, force a save, or a Bonus Action), up to 10 minutes", rounds: 100,
    ends: ["you don Heavy armor", "you're Incapacitated", "a turn passes without extending it"],
    when: "At the start of a melee fight." },
  { name: "Dodge", anyone: true, endsWithCombat: true,
    text: "Until the start of your next turn, attack rolls against you have Disadvantage if you can see the attacker, and you have Advantage on Dexterity saves.",
    use: "Action", duration: "until the start of your next turn", rounds: 1, ends: ["you're Incapacitated", "your Speed is 0"],
    when: "When you can't attack usefully, or must survive a round (holding a doorway, waiting for healing)." },
];

const effectState = (name) => (state.effects || []).find((x) => x.name === name);
const effectActive = (name) => !!effectState(name);
const activeEffects = () => EFFECTS.filter((e) => effectActive(e.name));
// Who an active effect is on. Spells with `targets` can go on someone else:
// they still count for concentration and time, but don't change your numbers.
const effectTarget = (name) => effectState(name)?.target || "me";
const onMe = (e) => effectTarget(e.name) !== "other";
const myEffects = () => activeEffects().filter(onMe);
const effectsWith = (key) => myEffects().filter((e) => e[key] != null);
const TARGETS = { me: "Me", other: "Someone else", both: "Me + others" };
function targetText(name) {
  const st = effectState(name);
  const who = (st?.who || "").trim();
  return { me: "on you", other: `on ${who || "someone else"}`, both: `on you${who ? ` and ${who}` : " and others"}` }[st?.target || "me"];
}

// The Me / Someone else / Me + others picker, and a name box for the others.
function targetPicker(e, value, onPick, who, onWho) {
  const opts = e.targets > 1 ? ["me", "other", "both"] : ["me", "other"];
  return h("div", { class: "target-pick", role: "radiogroup", "aria-label": `Who ${e.name} is on` },
    explain(h("span", { class: "target-label" }, "On:"), `${e.name} can go on ${e.targets > 1 ? `up to ${e.targets} creatures` : "one creature"}. It changes your numbers only when it's on you; on someone else it still uses your concentration and counts down.`),
    opts.map((t) => h("button", { type: "button", role: "radio", class: "target-opt" + (value === t ? " on" : ""), "aria-checked": String(value === t),
      "data-help": { me: `${e.name} is on you: your sheet includes it.`, other: `${e.name} is on an ally: your sheet doesn't change, but concentration and the timer still apply.`, both: `${e.name} is on you and others: your sheet includes it.` }[t],
      onclick: (ev) => { ev.stopPropagation(); onPick(t); } }, TARGETS[t])),
    value !== "me" && onWho ? h("input", { type: "text", class: "target-who", placeholder: "who?", value: who || "", "aria-label": `Who else ${e.name} is on`,
      "data-help": "Their name, to remember who has it.", onclick: (ev) => ev.stopPropagation(), oninput: (ev) => onWho(ev.target.value) }) : null);
}

// "Active on me", "Active on ally (Aldric)", "Active on me + allies".
function activeLabel(name) {
  const st = effectState(name);
  const who = (st?.who || "").trim();
  return { me: "Active on me", other: `Active on ally${who ? ` (${who})` : ""}`, both: `Active on me + ${who || "allies"}` }[st?.target || "me"];
}

function setEffectTarget(name, target) {
  const st = effectState(name);
  if (!st) return;
  st.target = target === "me" ? "" : target;
  if (target === "me") st.who = "";
  markDirty(); recompute();
}
const effectValue = (e, key) => (typeof e[key] === "function" ? e[key]() : e[key]);
const effectConcentration = (e) => !!(e.spell && refSpells.get(lc(e.name))?.concentration);

// Dice added to attack rolls or saves by active effects: " + 1d4".
const effectDice = (key) => effectsWith(key).map((e) => ` + ${e[key]}`).join("");
const effectDiceRows = (key) => effectsWith(key).map((e) => [`${e.name} (active)`, `+${e[key]}`]);

function effectAvailable(e) {
  if (e.anyone || effectActive(e.name)) return true;
  if (e.spell) return castableSpells().some((sp) => lc(sp.name) === lc(e.name));
  return allFeatures().some((f) => lc(f.name) === lc(e.name));
}

// What an effect changes, in a few words.
function effectSummary(e) {
  const parts = [];
  if (e.ac) parts.push(`+${e.ac} AC`);
  if (e.unarmoredBase) parts.push(`AC ${e.unarmoredBase} + Dex without armor`);
  if (e.speed) parts.push(`+${e.speed} ft Speed`);
  if (e.speedMult) parts.push(`Speed ×${e.speedMult}`);
  if (e.attackDice) parts.push(`+${e.attackDice} attack rolls`);
  if (e.saveDice) parts.push(`+${e.saveDice} saves`);
  if (e.meleeWeaponAttack) parts.push(`${signed(effectValue(e, "meleeWeaponAttack"))} melee weapon attacks`);
  if (e.weaponDamage) parts.push(`+${e.weaponDamage} on weapon hits`);
  if (e.strDamage) parts.push(`${signed(effectValue(e, "strDamage"))} Strength damage`);
  if (e.resist) parts.push(`resist ${e.resist.map((t) => t.toLowerCase()).join("/")}`);
  if (e.immune) parts.push(`immune to ${e.immune.join(", ")}`);
  return parts.join(", ") || "reminder only";
}

// "1 minute" -> 10 rounds; "Concentration, up to 10 minutes" -> 100.
const durationRounds = (s) => {
  const m = String(s || "").match(/(\d+)\s*(round|minute|hour)/i);
  return m ? Number(m[1]) * { round: 1, minute: 10, hour: 600 }[m[2].toLowerCase()] : 0;
};
const roundsText = (r) => (r <= 20 ? `${r} round${r === 1 ? "" : "s"}`
  : r < 600 ? `${r} rounds (${r % 10 ? "about " : ""}${Math.round(r / 10)} min)` : `${Math.round(r / 60) / 10} h`);

// Spell slots of `level` or higher still unspent (pact slots count if high enough).
function slotsLeftFrom(level) {
  const { slots, pact } = spellSlots();
  return slots.slice(level - 1).reduce((n, count, i) => n + count - Math.min(state.spell_slots[level + i] || 0, count), 0)
    + (pact && pact.level >= level ? pact.count - Math.min(state.spell_slots[0] || 0, pact.count) : 0);
}

// How an effect is started, what it costs, and how long it lasts.
function effectInfo(e) {
  const conc = effectConcentration(e);
  const info = { conc, ends: [...(conc ? ["concentration breaks (failed Con save after damage, Incapacitated, or another concentration spell)"] : []), ...(e.ends || [])] };
  if (e.spell) {
    const ref = refSpells.get(lc(e.name));
    const ct = String(ref?.casting_time || "");
    info.use = ct.replace(/^1 (bonus action|reaction|action)/i, (_, a) => ({ "bonus action": "Bonus Action", reaction: "Reaction", action: "Action" })[a.toLowerCase()])
      .replace(/, which you take when /, " when ");
    info.duration = ref?.duration || "";
    info.rounds = durationRounds(info.duration);
    if (ref?.level > 0) {
      const left = slotsLeftFrom(ref.level);
      const free = resourceFor(e.name);
      const freeLeft = free ? free.max - free.used : 0;
      info.cost = `${ordinal(ref.level)}-level slot or higher (${left} left)${free ? ` or a free cast (${freeLeft} left)` : ""}`;
      info.costLeft = left + freeLeft;
      info.costHelp = `Casting it uses a spell slot of ${ordinal(ref.level)} level or higher: tick it on the Spells page. Rule: one spell slot per turn.${free ? ` "${free.name}" on the Resources page casts it without a slot.` : ""}`;
    } else {
      info.cost = "no slot"; info.costLeft = Infinity;
    }
  } else {
    info.use = e.use; info.duration = e.duration; info.rounds = e.rounds || 0;
    const pool = e.feature ? featurePool(e.name) : null;
    if (pool) {
      const left = pool.max - pool.used;
      info.cost = `1 ${pool.name.replace(/ \(.*\)$/, "")} (${left} of ${pool.max} left)`;
      info.costLeft = left;
      info.costHelp = `Spends one use of ${pool.name}: tick it on the Resources page. ${{ short: "All uses come back on a short or long rest.", "short-one": "One use comes back on a short rest, all on a long rest.", long: "Uses come back on a long rest." }[pool.reset] || ""}`;
    } else {
      info.cost = "free, as often as you like"; info.costLeft = Infinity;
    }
  }
  return info;
}

// ---------------------------------------------------------------- conditions
// SRD 5.2.1 conditions (Exhaustion has its own control). What each changes:
// attack: your attack rolls; checks: your ability checks; against: attack
// rolls against you; failSaves: saves you fail automatically; saves:
// Advantage/Disadvantage on a save; speed0; incap: Incapacitated; prone.
const CONDITIONS = [
  { name: "Blinded", attack: "dis", against: "Advantage", text: "You can't see, and you fail any ability check that needs sight. Attack rolls against you have Advantage; your attack rolls have Disadvantage." },
  { name: "Charmed", text: "You can't attack the charmer or target them with damaging abilities or magical effects. The charmer has Advantage on ability checks to interact with you socially." },
  { name: "Deafened", text: "You can't hear, and you fail any ability check that needs hearing." },
  { name: "Frightened", attack: "dis", checks: "dis", text: "Disadvantage on ability checks and attack rolls while the source of fear is within line of sight. You can't willingly move closer to it.", only: "while you can see the source of your fear" },
  { name: "Grappled", speed0: true, text: "Speed 0. Disadvantage on attack rolls against any target other than the grappler. The grappler can drag or carry you (it costs them extra movement).", attackNote: "Disadvantage on attacks against anyone but the grappler" },
  { name: "Incapacitated", incap: true, initiative: "dis", text: "You can't take any action, Bonus Action or Reaction, and you can't speak. Your Concentration is broken. If you're Incapacitated when you roll Initiative, you have Disadvantage on it." },
  { name: "Invisible", attack: "adv", initiative: "adv", against: "Disadvantage", text: "Advantage on Initiative. Attack rolls against you have Disadvantage and yours have Advantage, unless the creature can somehow see you. You aren't affected by anything that requires its target to be seen.", only: "unless the creature can see you" },
  { name: "Paralyzed", incap: true, speed0: true, failSaves: ["str", "dex"], against: "Advantage", crit: true, text: "Incapacitated. Speed 0. You automatically fail Strength and Dexterity saving throws. Attack rolls against you have Advantage, and any hit from within 5 ft is a Critical Hit." },
  { name: "Petrified", incap: true, speed0: true, failSaves: ["str", "dex"], against: "Advantage", resistAll: true, text: "Turned to stone with what you're wearing and carrying. Incapacitated, Speed 0, unaware of your surroundings. You automatically fail Strength and Dexterity saving throws, attack rolls against you have Advantage, and you have Resistance to all damage and Immunity to the Poisoned condition." },
  { name: "Poisoned", attack: "dis", checks: "dis", text: "Disadvantage on attack rolls and ability checks." },
  { name: "Prone", attack: "dis", against: "Advantage from within 5 ft, otherwise Disadvantage", crawl: true, text: "Your only movement is crawling (each foot costs 1 extra) unless you stand up, which costs half your Speed. Disadvantage on attack rolls. Attack rolls against you have Advantage from within 5 ft, otherwise Disadvantage." },
  { name: "Restrained", speed0: true, attack: "dis", against: "Advantage", saves: { dex: "dis" }, text: "Speed 0. Attack rolls against you have Advantage; yours have Disadvantage. Disadvantage on Dexterity saving throws." },
  { name: "Stunned", incap: true, failSaves: ["str", "dex"], against: "Advantage", text: "Incapacitated. You automatically fail Strength and Dexterity saving throws. Attack rolls against you have Advantage." },
  { name: "Unconscious", incap: true, speed0: true, prone: true, failSaves: ["str", "dex"], against: "Advantage", crit: true, text: "Incapacitated and Prone, unaware of your surroundings; you drop what you're holding. Speed 0. You automatically fail Strength and Dexterity saving throws. Attack rolls against you have Advantage, and any hit from within 5 ft is a Critical Hit." },
];

// Conditions in play: the ones switched on, plus what they bring with them
// (Unconscious is also Prone and Incapacitated; 0 HP is Unconscious). `from`
// names the reason for an implied one.
function conditionsInPlay() {
  const out = new Map();
  const add = (name, from) => {
    const c = CONDITIONS.find((x) => x.name === name);
    if (c && !out.has(name)) out.set(name, { ...c, from });
  };
  for (const n of state.conditions || []) add(n, "");
  if (state.max_hp > 0 && state.current_hp <= 0) add("Unconscious", "at 0 HP");
  for (const c of [...out.values()]) {
    if (c.prone) add("Prone", c.name);
    if (c.incap && c.name !== "Incapacitated") add("Incapacitated", c.name);
  }
  return [...out.values()];
}
const conditionOn = (name) => conditionsInPlay().some((c) => c.name === name);
const condLabel = (c) => (c.from ? `${c.name} (${c.from})` : c.name);
const incapacitated = () => conditionsInPlay().find((c) => c.name === "Incapacitated");

// Advantage and Disadvantage cancel: either side, however many, against the other.
const rollMode = (adv, dis) => (adv.length && dis.length ? "normal" : adv.length ? "adv" : dis.length ? "dis" : "normal");

// Advantage, Disadvantage and automatic failure on a save ("save") or an
// ability check ("check", "initiative"), with their reasons.
function rollReasons(kind, ability, skill) {
  const dis = disReasons(ability, skill).slice(), adv = [], fail = [];
  for (const c of conditionsInPlay()) {
    const label = condLabel(c) + (c.only ? `, ${c.only}` : "");
    if ((kind === "check" || kind === "initiative") && c.checks === "dis") dis.push(label);
    if (kind === "initiative" && c.initiative === "adv") adv.push(label);
    if (kind === "initiative" && c.initiative === "dis") dis.push(label);
    if (kind === "save" && c.failSaves?.includes(ability)) fail.push(condLabel(c));
    if (kind === "save" && c.saves?.[ability] === "dis") dis.push(label);
  }
  return { adv, dis, fail, mode: fail.length ? "normal" : rollMode(adv, dis) };
}

// Tooltip notes for a roll's Advantage, Disadvantage or automatic failure.
function modeNotes({ adv, dis, fail }) {
  if (fail.length) return [`Fails automatically: ${fail.join(", ")}.`];
  return [adv.length ? `Advantage: ${adv.join(", ")}.` : null, dis.length ? `Disadvantage: ${dis.join(", ")}.` : null,
    adv.length && dis.length ? "They cancel out: roll one d20." : null].filter(Boolean);
}

// Notes for every attack roll: [name, help], as attack rows show them.
function conditionAttackNotes() {
  const out = [];
  for (const c of conditionsInPlay()) {
    if (c.attack) out.push([`${c.attack === "adv" ? "advantage" : "disadvantage"} (${c.name})`, `${condLabel(c)}: ${c.attack === "adv" ? "Advantage" : "Disadvantage"} on your attack rolls${c.only ? `, ${c.only}` : ""}. ${c.text}`]);
    if (c.attackNote) out.push([`${c.name}: ${c.attackNote.toLowerCase()}`, `${condLabel(c)}: ${c.text}`]);
    if (c.incap) out.push([`${c.name}: no actions`, `${condLabel(c)}: you can't take actions, so you can't attack.`]);
  }
  return out.filter(([n], i, a) => a.findIndex(([m]) => m === n) === i && !(n === "Incapacitated: no actions" && a.some(([m], j) => j < i && m.endsWith(": no actions"))));
}
// An attack's roll mode, from its notes ("advantage (…)", "disadvantage (…)").
const attackMode = (a) => rollMode(a.notes.filter(([n]) => n.startsWith("advantage")), a.notes.filter(([n]) => n.startsWith("disadvantage")));

// What attackers get against you, for AC and Ask.
function againstYou() {
  return conditionsInPlay().filter((c) => c.against).map((c) => [condLabel(c), c.against + (c.crit ? "; a hit from within 5 ft is a Critical Hit" : "")]);
}

function toggleCondition(name) {
  const implied = conditionsInPlay().find((c) => c.name === name && c.from);
  if (implied && !(state.conditions || []).includes(name)) {
    toast(`${name} comes from ${implied.from}. ${implied.from === "at 0 HP" ? "Heal above 0 HP" : `Switch ${implied.from} off`} to end it.`, 4500);
    return;
  }
  state.conditions ||= [];
  const on = state.conditions.includes(name);
  state.conditions = on ? state.conditions.filter((x) => x !== name) : [...state.conditions, name];
  labelEdit(`${on ? "Ended" : ""}${on ? " " : ""}${name}${on ? "" : " (condition)"}`);
  if (!on) {
    const c = CONDITIONS.find((x) => x.name === name);
    // Incapacitated breaks concentration and ends Rage and Dodge.
    if (c.incap) {
      const ended = activeEffects().filter((e) => effectConcentration(e) || ["Rage", "Dodge"].includes(e.name)).map((e) => e.name);
      if (ended.length) {
        state.effects = state.effects.filter((x) => !ended.includes(x.name));
        toast(`${ended.join(", ")} ended: ${name} means Incapacitated, which breaks concentration${ended.some((n) => ["Rage", "Dodge"].includes(n)) ? " and ends Rage and Dodge" : ""}. Undo (Ctrl+Z) brings ${ended.length === 1 ? "it" : "them"} back.`, 6000);
      }
    }
  }
  markDirty(); recompute();
}

function renderConditionsCard() {
  const inPlay = conditionsInPlay();
  const chips = CONDITIONS.map((c) => {
    const p = inPlay.find((x) => x.name === c.name);
    const own = (state.conditions || []).includes(c.name);
    return h("button", { type: "button", class: "cond" + (p ? " on" : "") + (p && !own ? " implied" : ""), "aria-pressed": String(!!p),
      "data-help": `${c.name}: ${c.text}${p && !own ? ` (From ${p.from}.)` : p ? " Click to end it." : " Click when it applies to you."}`,
      onclick: () => toggleCondition(c.name) }, c.name);
  });
  const lines = inPlay.map((c) => {
    const what = [];
    if (c.attack) what.push(`${c.attack === "adv" ? "Advantage" : "Disadvantage"} on your attacks${c.only ? ` (${c.only})` : ""}`);
    if (c.attackNote) what.push(c.attackNote);
    if (c.checks) what.push(`Disadvantage on ability checks${c.only ? ` (${c.only})` : ""}`);
    if (c.initiative) what.push(`${c.initiative === "adv" ? "Advantage" : "Disadvantage"} on Initiative`);
    if (c.failSaves) what.push(`Strength and Dexterity saves fail`);
    if (c.saves?.dex) what.push("Disadvantage on Dexterity saves");
    if (c.speed0) what.push("Speed 0");
    if (c.crawl && !c.from) what.push("crawl, or stand up for half your Speed");
    if (c.incap) what.push("no actions, Bonus Actions or Reactions; concentration breaks");
    if (c.against) what.push(`attacks against you: ${c.against}${c.crit ? ", and hits from within 5 ft are critical" : ""}`);
    if (c.resistAll) what.push("Resistance to all damage");
    return explain(h("li", { class: "cond-line" }, h("b", {}, condLabel(c)), " ", what.length ? what.join("; ") + "." : c.text), `${c.name}: ${c.text}`);
  });
  return h("div", { class: "card", id: "conditions-card" },
    h("h2", {}, explain(h("span", {}, "Conditions"), "Switch on a condition while it applies (SRD 5.2.1). Attack rolls, checks, saves, Initiative and Speed everywhere on the sheet take it into account, and their tooltips say why. Exhaustion is beside your HP.")),
    h("div", { class: "cond-grid" }, chips),
    lines.length ? h("ul", { class: "cond-lines" }, lines) : h("p", { class: "empty-note" }, "None. Your rolls are normal."));
}

// Reasons an active effect should already be off, worked out from the sheet.
function shouldBeOff(e) {
  const out = [];
  const down = state.max_hp > 0 && state.current_hp <= 0;
  const worn = equippedRefs().map((x) => x.ref).filter(Boolean);
  if (down && (effectConcentration(e) || ["Rage", "Dodge"].includes(e.name))) out.push("you're at 0 HP (Unconscious, so Incapacitated)");
  else if (incapacitated() && (effectConcentration(e) || ["Rage", "Dodge"].includes(e.name))) out.push(`you're ${condLabel(incapacitated())}`);
  if (e.name === "Sacred Weapon" && !worn.some((r) => r.type === "M")) out.push("no melee weapon is equipped");
  if (e.name === "Rage" && worn.some((r) => r.type === "HA")) out.push("you're wearing Heavy armor");
  if (e.name === "Mage Armor" && onMe(e) && worn.some((r) => ["LA", "MA", "HA"].includes(r.type))) out.push("you're wearing armor");
  if (e.spell && effectActive("Rage") && e.name !== "Rage" && effectConcentration(e)) out.push("you can't concentrate while raging");
  return out;
}

// Reasons it can't be switched on right now.
function cantStart(e, info) {
  const out = [];
  const worn = equippedRefs().map((x) => x.ref).filter(Boolean);
  if (incapacitated()) out.push(`you're ${condLabel(incapacitated())}: no actions`);
  if (info.costLeft === 0) out.push(e.spell ? `no ${ordinal(refSpells.get(lc(e.name))?.level || 1)}-level or higher slots left` : "no uses left");
  if (e.spell && effectActive("Rage")) out.push("you can't cast spells while raging");
  if (e.spell && armorStatus().unproficient) out.push("you can't cast spells in armor you aren't trained with");
  if (e.name === "Rage" && worn.some((r) => r.type === "HA")) out.push("not in Heavy armor");
  if (e.name === "Mage Armor" && worn.some((r) => ["LA", "MA", "HA"].includes(r.type))) out.push("only works without armor (on you; cast it from the Spells page for someone else)");
  if (e.name === "Sacred Weapon" && !worn.some((r) => r.type === "M")) out.push("needs a melee weapon in hand");
  return out;
}

function renderEffectsCard() {
  const inCombat = (state.combat_round || 0) > 0;
  const rows = EFFECTS.filter(effectAvailable).map((e) => {
    const on = effectActive(e.name);
    const info = effectInfo(e);
    const st = effectState(e.name);
    const off = on ? shouldBeOff(e) : [];
    const blocked = on ? [] : cantStart(e, info);
    let status;
    if (on && off.length) {
      status = explain(h("p", { class: "effect-status bad" }, `⚠ Should be off: ${off.join("; ")}.`), "The sheet still counts it until you switch it off. Click the switch.");
    } else if (on) {
      const left = st?.rounds_left || 0;
      status = explain(h("p", { class: "effect-status on" + (onMe(e) ? "" : " ally") }, `● ${activeLabel(e.name)}${left ? ` · ${roundsText(left)} left` : ""}${inCombat || !left ? "" : " (counts down with rounds, or +1/+10 min)"}`),
        left ? `${e.targets ? `It's ${targetText(e.name)}. ` : ""}It runs out after ${roundsText(left)}: Next round and Time passes count it down and switch it off when it's over.` : "Not timed: switch it off when it ends.");
    } else if (blocked.length) {
      status = explain(h("p", { class: "effect-status warn" }, `Can't start now: ${blocked.join("; ")}.`), "Worked out from your slots, resources and equipment.");
    } else {
      status = explain(h("p", { class: "effect-status" }, `○ Off · ${[info.use, info.cost].filter(Boolean).join(" · ")}`), info.costHelp || "Nothing to spend: use it whenever it helps.");
    }
    const line = (label, text, help) => text ? explain(h("p", { class: "effect-line" }, h("b", {}, label), " ", text), help || text) : null;
    return h("div", { class: "effect-block" + (on ? " on" : "") + (on && off.length ? " bad" : "") },
      h("div", { class: "effect-row" },
        explain(h("button", { type: "button", class: "effect" + (on ? " on" : ""), "aria-pressed": String(on), onclick: () => toggleEffect(e.name) },
          h("span", { class: "effect-switch", "aria-hidden": "true" }),
          h("span", { class: "effect-name" }, e.name),
          h("span", { class: "effect-what" + (on && !onMe(e) ? " elsewhere" : "") }, on && !onMe(e) ? `${targetText(e.name)}: not on your sheet` : effectSummary(e))), () => effectHelp(e)),
        h("span", {}, info.conc ? explain(h("span", { class: "badge" }, "C"), "Concentration spell: only one at a time.") : null),
        h("span", {}, e.feature && featurePool(e.name) ? usesChip(featurePool(e.name).name.replace(/ \(.*\)$/, "")) : null)),
      h("div", { class: "effect-details" },
        status,
        on && e.targets ? targetPicker(e, effectTarget(e.name), (t) => setEffectTarget(e.name, t), st?.who,
          (v) => { st.who = v; markDirty(); renderSummary(); }) : null,
        h("details", { class: "effect-more" }, explain(h("summary", {}, "details"), "How to start it and what it costs, how long it lasts, what ends it early, and when it's worth using."),
        line("Use:", [info.use, info.cost].filter(Boolean).join(" · "), info.costHelp || "What it takes to start it."),
        line("Lasts:", `${info.duration || "—"}${info.rounds && info.rounds <= 100 && !/round/i.test(info.duration) ? ` = ${info.rounds} round${info.rounds === 1 ? "" : "s"}` : ""}`, "How long it lasts once started. 1 minute is 10 rounds of combat."),
        line("Ends early:", info.ends.join("; "), "Switch it off when any of these happen."),
        line("Best when:", e.when, "When it's worth spending the action and the slot or use."))));
  });
  return h("div", { class: "card" },
    h("h2", {}, explain(h("span", {}, "Active effects"), "Switch on a spell or feature while it lasts: AC, attack rolls, damage, saves, Speed and defenses everywhere on the sheet include it, and their tooltips show it as a row. Switching on doesn't spend the slot or use: mark it in Slots & uses beside this. The round counter beside this counts timed effects down.")),
    rows.length ? h("div", { class: "effect-list" }, rows) : h("p", { class: "empty-note" }, "None of your spells or features change your numbers while active."));
}

function toggleEffect(name, { quiet = false, target = "me", who = "" } = {}) {
  const e = EFFECTS.find((x) => x.name === name);
  if (effectActive(name)) {
    state.effects = state.effects.filter((x) => x.name !== name);
  } else {
    // One concentration effect at a time; Rage stops concentration altogether.
    const dropped = activeEffects().filter((x) => effectConcentration(x) && (effectConcentration(e) || e.breaksConcentration));
    state.effects = [...state.effects.filter((x) => !dropped.some((d) => d.name === x.name)), { name, rounds_left: effectInfo(e).rounds || 0, target: target === "me" ? "" : target, who }];
    const info = effectInfo(e);
    const msgs = [];
    if (dropped.length) msgs.push(`${dropped.map((x) => x.name).join(", ")} ended: ${e.breaksConcentration ? `${name} stops concentration` : "you can concentrate on only one spell"}.`);
    if (info.costLeft !== Infinity) msgs.push(e.spell ? "No slot was spent: use the Cast button on the spell to spend one, or mark it in Spell slots." : "No use was spent: mark it in Slots & uses.");
    if (quiet) return dropped.length ? [msgs[0]] : [];
    if (msgs.length) toast(msgs.join(" "), 4500);
  }
  if (!quiet) { markDirty(); recompute(); }
}

// Time passes: timed effects lose `rounds` and switch off when they run out.
function advanceTime(rounds) {
  const ended = [];
  state.effects = state.effects.filter((x) => {
    if (!x.rounds_left) return true;
    x.rounds_left -= rounds;
    if (x.rounds_left > 0) return true;
    ended.push(x.name);
    return false;
  });
  if (state.combat_round > 0 && rounds === 1) state.combat_round += 1;
  const when = state.combat_round > 0 && rounds === 1 ? `Round ${state.combat_round}` : `${roundsText(rounds)} later`;
  toast(ended.length ? `${when}: ${ended.join(", ")} ran out and switched off.` : `${when}.`);
  markDirty(); recompute();
}

function startCombat() {
  state.combat_round = 1;
  toast(`Round 1. Roll initiative: d20 ${signed(initiative())}.`);
  markDirty(); recompute();
}

function endCombat() {
  const ended = activeEffects().filter((e) => e.endsWithCombat).map((e) => e.name);
  state.effects = state.effects.filter((x) => !ended.includes(x.name));
  state.combat_round = 0;
  acLog = [];
  toast(`Combat over${ended.length ? `: ${ended.join(", ")} ended` : ""}.`);
  markDirty(); recompute();
}

function effectHelp(e) {
  const info = effectInfo(e);
  const notes = [e.text];
  if (info.conc) notes.push("Concentration: switching on another concentration effect turns this one off.");
  notes.push("Switching it on here doesn't spend anything: use the spell's Cast button to spend the slot, or mark a use in Limited uses.");
  return { title: `${e.name}${effectActive(e.name) ? " (active)" : ""}`, notes };
}

// ---------------------------------------------------------------- ability score origins

// Optional record of where each score came from (state.ability_origins:
// { str: { base, background } }). The final score stays the number used
// everywhere; whatever it has beyond base + background is "other" (feats, ASIs).
const POINT_BUY_COST = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
const originsTracked = () => Object.keys(state.ability_origins || {}).length > 0;
const origin = (a) => state.ability_origins?.[a] || { base: 0, background: 0 };
const otherIncrease = (a) => (Number(state[a]) || 0) - origin(a).base - origin(a).background;

function originChecks() {
  if (!originsTracked()) return [];
  const out = []; // [ok, text, help]
  const bases = ABILITIES.map((a) => origin(a).base);
  if ([...bases].sort((x, y) => y - x).join() === STANDARD_ARRAY.join()) {
    out.push([true, "Standard array", "Base scores are exactly 15, 14, 13, 12, 10 and 8."]);
  } else if (bases.every((b) => b >= 8 && b <= 15)) {
    const cost = bases.reduce((n, b) => n + POINT_BUY_COST[b], 0);
    out.push([cost === 27, `Point buy: ${cost} of 27 points`, {
      title: "Point buy", formula: "every base score 8–15; costs 8:0 9:1 10:2 11:3 12:4 13:5 14:7 15:9; 27 points total",
      rows: ABILITIES.map((a) => [`${ABILITY_NAMES[a]} ${origin(a).base}`, POINT_BUY_COST[origin(a).base]]), total: cost, totalLabel: "Points",
      notes: [cost === 27 ? "All 27 points spent." : cost < 27 ? `${27 - cost} points left unspent.` : `${cost - 27} points over budget.`] }]);
  } else {
    out.push([true, "Rolled or custom base scores", "Some base scores are outside 8–15, so this isn't point buy or the standard array. Fine if your group rolls."]);
  }
  const bg = refBackgrounds.get(lc(state.background));
  const allowed = (bg?.abilities || []).map(lc);
  const incs = ABILITIES.filter((a) => origin(a).background).map((a) => [a, origin(a).background]);
  const pattern = incs.map(([, n]) => n).sort((x, y) => y - x).join();
  const where = incs.map(([a, n]) => `+${n} ${abbr(a)}`).join(", ") || "none";
  const wrong = incs.filter(([a]) => allowed.length && !allowed.includes(a));
  const okPattern = pattern === "2,1" || pattern === "1,1,1";
  out.push([okPattern && !wrong.length, `Background increases: ${where}`,
    `${bg ? `${bg.name} allows ${allowed.map((a) => ABILITY_NAMES[a] || a).join(", ")}. ` : "Pick a background on the Character page. "}` +
    "Backgrounds: +2 to one and +1 to another, or +1 to all three." +
    (!okPattern ? " These increases don't fit that pattern." : "") +
    (wrong.length ? ` ${wrong.map(([a]) => ABILITY_NAMES[a]).join(", ")} isn't one of the background's abilities.` : "")]);
  const others = ABILITIES.filter((a) => otherIncrease(a)).map((a) => [a, otherIncrease(a)]);
  if (others.length) {
    const neg = others.some(([, n]) => n < 0);
    const early = totalLevel() < 4;
    out.push([!neg && !early, `Other changes: ${others.map(([a, n]) => `${signed(n)} ${abbr(a)}`).join(", ")}`,
      neg ? "A final score is lower than its base + background. Check the base scores or the final score."
        : early ? "Increases beyond your background normally come from feats taken at level 4 or later (Ability Score Improvement, or a feat that raises a score)."
          : "From feats or Ability Score Improvements. Each must still respect the feat's limits (usually a maximum of 20)."]);
  }
  for (const a of ABILITIES) {
    if ((state[a] || 0) > 20) out.push([false, `${ABILITY_NAMES[a]} ${state[a]} is above 20`, "Scores normally can't exceed 20 unless a feature (such as an Epic Boon) says otherwise."]);
  }
  return out;
}

function renderOrigins() {
  const box = $("#origins");
  if (!box) return;
  if (!originsTracked()) {
    box.replaceChildren(
      h("p", { class: "hint" }, "Record each score's base and background increase to check your point buy or standard array, and to see where every point comes from."),
      h("button", { type: "button", class: "small", "data-help": "Start from your current final scores as base scores with no background increase, then adjust.", onclick: () => {
        state.ability_origins = Object.fromEntries(ABILITIES.map((a) => [a, { base: Number(state[a]) || 10, background: 0 }]));
        markDirty(); renderOrigins();
      } }, "Track base scores"));
    return;
  }
  const bgAllowed = (refBackgrounds.get(lc(state.background))?.abilities || []).map(lc);
  const setOrigin = (a, key, value) => {
    const other = otherIncrease(a); // keep feats/ASIs fixed while base or background changes
    state.ability_origins[a] = { ...origin(a), [key]: value };
    state[a] = origin(a).base + origin(a).background + other;
    markDirty(); fillFields(); recompute();
  };
  const table = h("table", { class: "origins" },
    h("thead", {}, h("tr", {},
      explain(h("th", {}, "Ability"), "The six abilities."),
      explain(h("th", {}, "Base"), "Your starting score from the standard array, point buy (8–15) or rolling."),
      explain(h("th", {}, "Background"), "Your background's increase: +2 and +1, or +1 to three, among its three listed abilities."),
      explain(h("th", {}, "Other"), "Everything else in the final score: Ability Score Improvements and feats. Worked out as final − base − background."),
      explain(h("th", {}, "Final"), "The score the sheet uses. Edit it in the boxes above; changing base or background here moves it too."))),
    h("tbody", {}, ABILITIES.map((a) => h("tr", {},
      explain(h("td", {}, ABILITY_NAMES[a]), () => abilityCalc(a)),
      h("td", {}, h("input", { type: "number", min: "3", max: "18", value: origin(a).base, "aria-label": `${ABILITY_NAMES[a]} base score`,
        "data-help": `Base ${ABILITY_NAMES[a]} before any increases. Point buy uses 8–15.`,
        onchange: (e) => { const v = parseInt(e.target.value, 10); if (v > 0) setOrigin(a, "base", v); else e.target.value = origin(a).base; } })),
      h("td", {}, h("select", { "aria-label": `${ABILITY_NAMES[a]} background increase`,
        "data-help": bgAllowed.length ? (bgAllowed.includes(a) ? `${state.background} can raise ${ABILITY_NAMES[a]}.` : `${state.background} doesn't list ${ABILITY_NAMES[a]}.`) : "Your background's increase to this ability.",
        onchange: (e) => setOrigin(a, "background", Number(e.target.value)) },
        [0, 1, 2].map((n) => h("option", { value: n, selected: origin(a).background === n }, n ? `+${n}` : "—")))),
      h("td", { id: `origin-other-${a}` }),
      h("td", { id: `origin-final-${a}` }))),
    ));
  box.replaceChildren(h("div", { class: "table-wrap" }, table), h("ul", { class: "origin-checks", id: "origin-checks" }),
    h("button", { type: "button", class: "small danger-quiet", "data-help": "Stop recording base scores. The final scores stay as they are.", onclick: () => {
      state.ability_origins = {}; markDirty(); renderOrigins();
    } }, "Stop tracking"));
  updateOrigins();
}

// The computed cells; inputs are left alone so typing isn't interrupted.
function updateOrigins() {
  if (!originsTracked() || !$("#origin-checks")) return;
  for (const a of ABILITIES) {
    const o = otherIncrease(a);
    $(`#origin-other-${a}`).replaceChildren(explain(h("span", {}, o ? signed(o) : "—"), `${state[a]} final − ${origin(a).base} base − ${origin(a).background} background = ${signed(o)}.`));
    $(`#origin-final-${a}`).replaceChildren(explain(h("b", {}, state[a]), () => abilityCalc(a)));
  }
  $("#origin-checks").replaceChildren(...originChecks().map(([ok, text, help]) =>
    explain(h("li", { class: ok ? "ok" : "warn-line" }, `${ok ? "✓" : "⚠"} ${text}`), help)));
}

function equippedRefs() {
  return state.items.filter((it) => it.equipped).map((it) => ({ it, ref: refItems.get(lc(it.name)) }));
}

function computeAC() {
  const dex = abilityMod("dex");
  const eq = equippedRefs();
  const armor = eq.find((e) => ["LA", "MA", "HA"].includes(e.ref?.type));
  const shield = eq.find((e) => e.ref?.type === "S");
  const classes = state.classes.map((c) => c.class);
  const rows = [];
  const notes = [];
  let formula;
  if (armor) {
    const a = armor.ref;
    if (a.type === "LA") {
      formula = "light armor + Dex modifier";
      rows.push([`${a.name} (light armor)`, a.ac], ["Dexterity modifier", signed(dex)]);
    } else if (a.type === "MA") {
      formula = "medium armor + Dex modifier (max +2)";
      rows.push([`${a.name} (medium armor)`, a.ac], ["Dexterity modifier (max +2)", signed(Math.min(dex, 2))]);
    } else {
      formula = "heavy armor (Dexterity doesn't apply)";
      rows.push([`${a.name} (heavy armor)`, a.ac]);
    }
  } else if (effectActive("Mage Armor") && effectTarget("Mage Armor") !== "other") {
    formula = "Mage Armor: 13 + Dex modifier";
    rows.push(["Mage Armor (active)", 13], ["Dexterity modifier", signed(dex)]);
  } else if (classes.includes("Barbarian")) {
    formula = "Unarmored Defense: 10 + Dex + Con";
    rows.push(["Unarmored Defense", 10], ["Dexterity modifier", signed(dex)], ["Constitution modifier", signed(abilityMod("con"))]);
  } else if (classes.includes("Monk") && !shield) {
    formula = "Unarmored Defense: 10 + Dex + Wis";
    rows.push(["Unarmored Defense", 10], ["Dexterity modifier", signed(dex)], ["Wisdom modifier", signed(abilityMod("wis"))]);
  } else {
    formula = "no armor: 10 + Dex modifier";
    rows.push(["Unarmored", 10], ["Dexterity modifier", signed(dex)]);
  }
  if (shield) {
    // SRD 5.2.1: a Shield only adds to AC if you have training with it.
    if (armorProficient(shield.ref)) rows.push([shield.ref.name, signed(shield.ref.ac || 2)]);
    else notes.push(`${shield.ref.name}: no Shield training, so no AC bonus.`);
  }
  if (state.ac_bonus) rows.push(["Bonus field", signed(state.ac_bonus)]);
  for (const e of effectsWith("ac")) rows.push([`${e.name} (active)`, signed(e.ac)]);
  const ac = rows.reduce((n, [, v]) => n + parseInt(String(v).replace("−", "-"), 10), 0);
  notes.push("Only equipped armor and shields count (Inventory page).");
  for (const [who, what] of againstYou()) notes.push(`${who}: attack rolls against you have ${what}.`);
  return { ac, calc: { title: "Armor Class", formula, rows, total: ac, notes } };
}

const ARMOR_PROF_NAMES = { LA: ["light", "light armor"], MA: ["medium", "medium armor"],
  HA: ["heavy", "heavy armor"], S: ["shield", "shields"] };

function armorProficient(ref) {
  const names = [...(ARMOR_PROF_NAMES[ref.type] || []), lc(ref.name)];
  return state.proficiencies.some((p) => p.kind === "armor" && names.includes(lc(p.name)));
}

// Rules consequences of what is worn (Armor Training):
//  - armor without training: disadvantage on d20 tests involving Strength or
//    Dexterity, and no spellcasting;
//  - a Shield without training: no AC bonus;
//  - heavy armor below its Strength requirement: speed -10 ft;
//  - some armor: disadvantage on Dexterity (Stealth) checks.
function armorStatus() {
  const worn = equippedRefs().filter((e) => e.ref && ["LA", "MA", "HA", "S"].includes(e.ref.type)).map((e) => e.ref);
  const untrainedArmor = worn.filter((r) => r.type !== "S" && !armorProficient(r));
  const untrainedShield = worn.find((r) => r.type === "S" && !armorProficient(r));
  const slowed = worn.find((r) => r.strength_req && (state.str || 0) < r.strength_req);
  const stealth = worn.find((r) => r.stealth_disadvantage);
  const warnings = [];
  if (untrainedArmor.length) {
    warnings.push(`No training with ${untrainedArmor.map((r) => r.name).join(" and ")}: disadvantage on d20 tests ` +
      "involving Strength or Dexterity, and you can't cast spells.");
  }
  if (untrainedShield) warnings.push(`No Shield training: the ${untrainedShield.name} gives no AC bonus.`);
  if (slowed) warnings.push(`${slowed.name} needs Strength ${slowed.strength_req}: speed reduced by 10 ft.`);
  if (stealth) warnings.push(`${stealth.name}: disadvantage on Stealth checks.`);
  return { unproficient: untrainedArmor.length > 0, slowed, stealth, warnings };
}

// Speed after heavy armor and exhaustion.
function effectiveSpeed() {
  const st = armorStatus();
  const rows = [[`Base speed${state.species ? ` (${state.species})` : ""}`, `${state.speed || 0} ft`]];
  let speed = state.speed || 0;
  for (const e of effectsWith("speed")) { speed += e.speed; rows.push([`${e.name} (active)`, `+${e.speed} ft`]); }
  if (st.slowed) { speed -= 10; rows.push([`${st.slowed.name} needs Str ${st.slowed.strength_req}`, "−10 ft"]); }
  if (state.exhaustion) { speed -= 5 * state.exhaustion; rows.push([`Exhaustion (level ${state.exhaustion})`, `−${5 * state.exhaustion} ft`]); }
  speed = Math.max(0, speed);
  for (const e of effectsWith("speedMult")) { speed *= e.speedMult; rows.push([`${e.name} (active)`, `×${e.speedMult}`]); }
  const notes = ["Edit the base speed below the number."];
  const stuck = conditionsInPlay().find((c) => c.speed0);
  if (stuck) { speed = 0; rows.push([condLabel(stuck), "Speed 0"]); }
  else if (conditionOn("Prone")) notes.unshift(`Prone: you can only crawl (each foot costs 1 extra), or stand up for ${Math.floor(speed / 2)} ft of movement.`);
  return { speed, calc: { title: "Speed", formula: "base walking speed − reductions", rows, total: `${speed} ft`, notes } };
}

// "dis" marker for a save (ability only) or a skill (ability + name).
function disReasons(ability, skill) {
  const st = armorStatus();
  const reasons = [];
  if (st.unproficient && (ability === "str" || ability === "dex")) reasons.push("armor without training");
  if (skill === "Stealth" && st.stealth) reasons.push(`${st.stealth.name} is noisy`);
  return reasons;
}

function disBadge(kind, ability, skill) {
  const { adv, dis, fail } = rollReasons(kind, ability, skill);
  if (fail.length) return explain(h("span", { class: "badge bad" }, "FAIL"), `You fail ${ABILITY_NAMES[ability]} saving throws automatically: ${fail.join(", ")}.`);
  if (adv.length && dis.length) return explain(h("span", { class: "badge" }, "ADV+DIS"), `Advantage (${adv.join(", ")}) and Disadvantage (${dis.join(", ")}) cancel out: roll one d20.`);
  if (adv.length) return explain(h("span", { class: "badge good" }, "ADV"), `Advantage: ${adv.join(", ")}. Roll two d20s and use the higher.`);
  return dis.length ? explain(h("span", { class: "badge" }, "DIS"), `Disadvantage: ${dis.join(", ")}. Roll two d20s and use the lower.`) : null;
}

function renderArmorWarnings() {
  const { warnings } = armorStatus();
  $("#armor-warnings").replaceChildren(...warnings.map((w) => explain(h("p", { class: "warn-line" }, w),
    "Worked out from your equipped armor, your armor training (Proficiencies page) and your Strength score.")));
  $("#speed-effective").textContent = effectiveSpeed().speed;
}

function weaponProficient(ref) {
  const props = ref.properties || [];
  return state.proficiencies.some((p) => {
    if (p.kind !== "weapon") return false;
    const n = lc(p.name);
    // SRD 5.2.1 Rogue/Monk: "Martial weapons that have the Finesse or Light property".
    const restricted = n.match(/^martial weapons that have the (.+) propert/);
    if (restricted) {
      return ref.weapon_category === "martial" &&
        ((restricted[1].includes("finesse") && props.includes("F")) || (restricted[1].includes("light") && props.includes("L")));
    }
    return n === lc(ref.weapon_category) || n === lc(ref.name) || n === lc(ref.name) + "s" ||
      (n === "simple weapons" && ref.weapon_category === "simple") || (n === "martial weapons" && ref.weapon_category === "martial");
  });
}

function monkLevel() {
  return state.classes.filter((c) => c.class === "Monk").reduce((s, c) => s + c.level, 0);
}

// What active effects add to one attack: flat and dice bonuses to hit, and
// damage. weapon: made with a weapon; melee: a melee weapon; usesStr: Strength-based.
// chosen: the weapon a one-weapon effect (Sacred Weapon) is on, which is the first
// equipped melee weapon.
function attackEffects({ weapon = false, melee = false, usesStr = false, chosen = false }) {
  const fx = { hit: 0, dice: effectDice("attackDice"), hitRows: effectDiceRows("attackDice"), dmg: 0, dmgDice: "", dmgRows: [], notes: [] };
  if (weapon && melee && chosen) {
    for (const e of effectsWith("meleeWeaponAttack")) {
      const v = effectValue(e, "meleeWeaponAttack");
      fx.hit += v; fx.hitRows.push([`${e.name} (active)`, signed(v)]);
      fx.notes.push([e.name, `${e.name} is active: ${e.text}`]);
    }
  }
  if (weapon) {
    for (const e of effectsWith("weaponDamage")) {
      fx.dmgDice += ` + ${e.weaponDamage}`; fx.dmgRows.push([`${e.name} (active)`, `+${e.weaponDamage}`]);
    }
  }
  if (usesStr) {
    for (const e of effectsWith("strDamage")) {
      const v = effectValue(e, "strDamage");
      fx.dmg += v; fx.dmgRows.push([`${e.name} damage (active)`, signed(v)]);
    }
  }
  return fx;
}

function attackRows() {
  const pb = profBonus();
  const rows = [];
  const monk = monkLevel();
  const armorDis = armorStatus().unproficient;
  const str = abilityMod("str"), dex = abilityMod("dex");
  const disNote = armorDis ? "Disadvantage: you're wearing armor you aren't trained with." : null;
  for (const { it, ref } of equippedRefs()) {
    if (!ref || !["M", "R"].includes(ref.type)) continue;
    const props = ref.properties || [];
    // SRD 5.2.1 Monk weapons: simple melee weapons and martial melee weapons with Light.
    const monkWeapon = monk > 0 && ref.type === "M" &&
      (ref.weapon_category === "simple" || (ref.weapon_category === "martial" && props.includes("L")));
    let ab = ref.type === "R" ? dex : str;
    let abLabel = ref.type === "R" ? "Dexterity modifier (ranged weapon)" : "Strength modifier (melee weapon)";
    if (props.includes("F") || monkWeapon) {
      ab = Math.max(str, dex);
      abLabel = `${str >= dex ? "Strength" : "Dexterity"} modifier (${monkWeapon ? "Monk weapon" : "Finesse"}: higher of Str and Dex)`;
    }
    const proficient = weaponProficient(ref);
    const usesStr = ab === str && (ref.type === "M" || props.includes("F"));
    const chosen = it === equippedRefs().find((e) => e.ref?.type === "M")?.it;
    const shieldInHand = equippedRefs().some((e) => e.ref?.type === "S");
    const mastered = ref.mastery && hasProf("mastery", ref.name);
    // A melee weapon with Thrown gets two rows: hit with it, or throw it (a
    // ranged attack with the same ability; one-handed, so no Versatile).
    const modes = ref.type === "M" && props.includes("T") ? ["melee", "thrown"] : [ref.type === "R" ? "ranged" : "melee"];
    for (const mode of modes) {
      const thrown = mode === "thrown";
      const fx = attackEffects({ weapon: true, melee: ref.type === "M", usesStr, chosen });
      const hit = ab + (proficient ? pb : 0) - d20Penalty() + fx.hit;
      const dmgBonus = ab + fx.dmg;
      const dmgMod = dmgBonus ? signed(dmgBonus).replace("−", "-") : "";
      let dmg = `${ref.damage}${dmgMod} ${ref.damage_type || ""}${fx.dmgDice}`;
      const versatile = ref.damage_versatile && !thrown;
      if (versatile && !shieldInHand) dmg += ` (${ref.damage_versatile}${dmgMod} two-handed)`;
      // Melee rows skip the throwing details; thrown rows skip Versatile and Reach.
      const shown = props.filter((p) => (mode === "melee" && modes.length > 1 ? p !== "T" : true) && (thrown ? !["V", "R"].includes(p) : true));
      const notes = [...fx.notes, ...shown.map((p) => [PROPERTY_NAMES[p] || p, PROPERTY_HELP[p]])];
      if (mode === "melee") {
        notes.push([`reach ${props.includes("R") ? 10 : 5} ft`, `You can hit a creature within ${props.includes("R") ? 10 : 5} ft of you.`]);
      }
      if (ref.range && mode !== "melee") {
        const [near, far] = ref.range.split("/");
        notes.push([`range ${ref.range}`, `Range ${near}/${far} ft: attacks beyond ${near} ft have Disadvantage; you can't attack beyond ${far} ft. A ranged attack also has Disadvantage while an enemy within 5 ft of you can see you and isn't Incapacitated.`]);
      }
      if (thrown) {
        const q = Number(it.quantity) || 1;
        notes.push([`${q} carried`, `You carry ${q} (Inventory page). Drawing one is part of the attack. After throwing ${q === 1 ? "it you need to pick it up again" : "them all you need to pick them up"} (an object interaction).`]);
        if (chosen && fx.notes.some(([n]) => n === "Sacred Weapon")) {
          notes.push(["ends Sacred Weapon", "Sacred Weapon ends when you stop carrying the weapon, so throwing it ends the effect once this attack is made."]);
        }
      }
      if (!proficient) notes.push(["not proficient", "You aren't proficient with this weapon, so your proficiency bonus isn't added to the attack roll."]);
      if (armorDis) notes.push(["disadvantage (armor)", "You're wearing armor you aren't trained with: Disadvantage on Strength and Dexterity attack rolls."]);
      notes.push(...conditionAttackNotes());
      const label = thrown ? `${it.name}, thrown` : it.name;
      const kind = thrown ? "ranged attack with a thrown weapon" : mode === "ranged" ? "ranged weapon" : "melee weapon";
      rows.push({
        name: label, tag: thrown ? "thrown" : mode,
        tagHelp: thrown ? `Throw it: a ranged attack, still using ${abLabel.replace(/ modifier.*/, "")}, at ${ref.range || "range"} ft.` : modes.length > 1 ? "Hit with it in melee. The row below throws it." : "An equipped weapon (Inventory page).",
        hit, dice: fx.dice, dmg, notes, ref, melee: !thrown && ref.type === "M", thrown, ab, info: () => openRef("items", ref.name),
        about: `${ref.weapon_category ? ref.weapon_category[0].toUpperCase() + ref.weapon_category.slice(1) : ""} ${ref.type === "R" ? "ranged" : "melee"} weapon${thrown ? ", thrown: a ranged attack" : ""}. Click for its full entry.`,
        mastery: mastered ? ref.mastery : null,
        hitCalc: () => ({
          title: `${label} attack roll`, formula: `ability modifier + proficiency bonus if proficient${thrown ? " (a thrown weapon uses the same ability as in melee)" : ""}`,
          rows: [[thrown ? abLabel.replace("(melee weapon)", "(thrown melee weapon)") : abLabel, signed(ab)], proficient ? [`Proficiency (${ref.weapon_category} weapons)`, signed(pb)] : ["Not proficient", "+0"], ...exhaustionRows(), ...fx.hitRows],
          total: signed(hit) + fx.dice, notes: [disNote, thrown ? `Thrown is a ${kind}: Disadvantage beyond ${ref.range?.split("/")[0] || "normal range"} ft, or while an enemy within 5 ft can see you.` : null],
        }),
        dmgCalc: () => ({
          title: `${label} damage`, formula: "weapon die + the same ability modifier",
          rows: [[`${ref.name} damage die`, ref.damage], [abLabel.replace(/ \(.*/, ""), signed(ab)], ...fx.dmgRows],
          total: `${ref.damage}${dmgMod} ${ref.damage_type || ""}${fx.dmgDice}`,
          notes: [versatile ? (shieldInHand
            ? `Versatile (${ref.damage_versatile}${dmgMod} two-handed) isn't available while you hold a shield.`
            : `Versatile: ${ref.damage_versatile}${dmgMod} when held in two hands.`) : null,
            thrown && ref.damage_versatile ? "Versatile doesn't apply when thrown: you throw it one-handed." : null,
            mastered ? `You know its ${ref.mastery} mastery (Proficiencies page); click it for the rule.` : null],
        }),
      });
    }
  }
  // Unarmed strike: 1 + Str damage, or the Martial Arts die for monks; it can
  // instead Grapple or Shove (Strength save, DC 8 + Str + proficiency bonus).
  const dc = 8 + str + pb;
  const dcNote = explain(h("span", {}, `Grapple/Shove DC ${dc}`), {
    title: "Grapple or Shove save DC", formula: "8 + Strength modifier + proficiency bonus",
    rows: [["Base", 8], ["Strength modifier", signed(str)], ["Proficiency bonus", signed(pb)]], total: dc,
    notes: ["Instead of damage, an unarmed strike can grapple or shove (push 5 ft or knock prone). The target makes a Strength or Dexterity save against this DC."],
  });
  if (monk > 0) {
    const die = monk >= 17 ? "1d12" : monk >= 11 ? "1d10" : monk >= 5 ? "1d8" : "1d6";
    const ab = Math.max(str, dex);
    const label = `${str >= dex ? "Strength" : "Dexterity"} modifier (Martial Arts: higher of Str and Dex)`;
    const fx = attackEffects({ usesStr: str >= dex });
    const hit = ab + pb - d20Penalty() + fx.hit;
    rows.push({ name: "Unarmed strike", hit, dice: fx.dice, dmg: `${die}${signed(ab + fx.dmg).replace("−", "-")} bludgeoning`,
      notes: [["Martial Arts", "Monks use the Martial Arts die and the higher of Strength and Dexterity for unarmed strikes."]], extra: dcNote, melee: true, unarmed: true, dc,
      about: "A punch, kick or headbutt. Everyone is proficient. It can grapple or shove instead of dealing damage.",
      hitCalc: () => ({ title: "Unarmed strike attack roll", rows: [[label, signed(ab)], ["Proficiency bonus", signed(pb)], ...exhaustionRows(), ...fx.hitRows], total: signed(hit) + fx.dice, notes: [disNote] }),
      dmgCalc: () => ({ title: "Unarmed strike damage", rows: [[`Martial Arts die (Monk level ${monk})`, die], [label, signed(ab)], ...fx.dmgRows], total: `${die}${signed(ab + fx.dmg)}` }),
    });
  } else {
    const fx = attackEffects({ usesStr: true });
    const hit = str + pb - d20Penalty() + fx.hit;
    rows.push({ name: "Unarmed strike", hit, dice: fx.dice, dmg: `${Math.max(1, 1 + str) + fx.dmg} bludgeoning`, notes: [], extra: dcNote, melee: true, unarmed: true, dc,
      about: "A punch, kick or headbutt. Everyone is proficient. It can grapple or shove instead of dealing damage.",
      hitCalc: () => ({ title: "Unarmed strike attack roll", formula: "Str modifier + proficiency (everyone is proficient)",
        rows: [["Strength modifier", signed(str)], ["Proficiency bonus", signed(pb)], ...exhaustionRows(), ...fx.hitRows], total: signed(hit) + fx.dice, notes: [disNote] }),
      dmgCalc: () => ({ title: "Unarmed strike damage", formula: "1 + Strength modifier (minimum 1)",
        rows: [["Base", 1], ["Strength modifier", signed(str)], ...fx.dmgRows], total: Math.max(1, 1 + str) + fx.dmg }),
    });
  }
  if (armorDis) rows.at(-1).notes.push(["disadvantage (armor)", "You're wearing armor you aren't trained with: Disadvantage on Strength and Dexterity attack rolls."]);
  rows.at(-1).notes.push(...conditionAttackNotes());
  return rows;
}

function masteryButton(name) {
  return explain(h("button", { type: "button", class: "link mastery", onclick: () => openRef("weapon_masteries", name) }, name),
    () => (name === "Topple" ? `${MASTERY_HELP.Topple} For you: DC ${8 + Math.max(abilityMod("str"), abilityMod("dex")) + profBonus()} with a Dexterity weapon, DC ${8 + abilityMod("str") + profBonus()} with Strength.` : MASTERY_HELP[name] || name) + " Click for the full rule.");
}

// "finesse, light, range 20/60": each part explains its own rule.
function noteSpans(notes) {
  const out = [];
  notes.forEach(([text, help], i) => {
    if (i) out.push(", ");
    out.push(help ? explain(h("span", {}, text), help) : text);
  });
  return out;
}

// Hit dice pools by die size, largest first: [{ die, total, used }].
function hitDicePools() {
  const byDie = {};
  for (const c of state.classes) {
    const die = classRef(c.class)?.hit_die;
    if (die) byDie[die] = (byDie[die] || 0) + (Number(c.level) || 0);
  }
  return Object.entries(byDie).map(([d, total]) => ({
    die: Number(d), total, used: Math.min(state.hit_dice_used[d] || 0, total),
  })).sort((a, b) => b.die - a.die);
}

// Spend one Hit Die: roll it (or use a roll from real dice) + Con and heal.
function spendHitDie(die, rolled = null, { quiet = false } = {}) {
  const roll = rolled ?? 1 + Math.floor(Math.random() * die);
  const con = abilityMod("con");
  const healed = Math.max(0, roll + con);
  const before = state.current_hp || 0;
  state.hit_dice_used[die] = (state.hit_dice_used[die] || 0) + 1;
  state.current_hp = Math.min(state.max_hp || 0, before + healed);
  markDirty(); fillFields(); renderHPBar(); renderHitDice();
  const msg = `d${die}: ${rolled == null ? "rolled" : "you rolled"} ${roll} ${signed(con)} Con = ${healed} HP${state.current_hp - before < healed ? ` (${state.current_hp - before} up to your maximum)` : ""}.`;
  if (!quiet) toast(`Hit die ${msg}`);
  return msg;
}

function renderHitDice() {
  const pools = hitDicePools();
  const box = $("#hit-dice");
  box.replaceChildren();
  if (!pools.length) { box.append(h("p", { class: "empty-note" }, "Add a class to get hit dice.")); return; }
  for (const p of pools) {
    box.append(h("div", { class: "hd-row" },
      explain(h("span", {}, h("b", {}, `d${p.die}`), ` ${p.total - p.used} of ${p.total} left`), () => hitDiceCalc(p)),
      explain(h("button", { type: "button", class: "small", disabled: p.used >= p.total, onclick: () => spendHitDie(p.die) }, "Roll"),
        `Roll d${p.die} + Con (${signed(abilityMod("con"))}) and heal that much. Marks one die as spent.`)));
    box.append(pips(p.total, p.used, (n) => { state.hit_dice_used[p.die] = n; markDirty(); renderHitDice(); }, `Spent d${p.die} Hit Dice`));
  }
  renderSummary();
}

function renderDeathSaves() {
  const set = (field) => (n) => { state[field] = n; markDirty(); renderDeathSaves(); };
  const s = pips(3, state.death_successes || 0, set("death_successes"), "Death save successes");
  s.classList.remove("spent");
  $("#death-successes").replaceWith(Object.assign(s, { id: "death-successes" }));
  const f = pips(3, state.death_failures || 0, set("death_failures"), "Death save failures");
  f.classList.replace("spent", "fail");
  $("#death-failures").replaceWith(Object.assign(f, { id: "death-failures" }));
}

function renderHPBar() {
  const max = state.max_hp || 0;
  const pct = max ? Math.max(0, Math.min(1, (state.current_hp || 0) / max)) : 0;
  const fill = $("#hp-fill");
  fill.style.width = `${pct * 100}%`;
  fill.style.background = hpColor(pct);
  renderSummary();
}

const hpColor = (pct) => (pct > 0.5 ? "var(--good)" : pct > 0.25 ? "var(--warn)" : "var(--danger)");

// Concentration saves waiting for an answer: one per source of damage.
let concChecks = [];

function concentrationCheck(damage) {
  const conc = activeEffects().find(effectConcentration);
  if (!conc || damage <= 0) return;
  if (state.current_hp <= 0) concChecks = [{ name: conc.name, down: true }];
  else concChecks.push({ name: conc.name, damage, dc: Math.min(30, Math.max(10, Math.floor(damage / 2))) });
  renderConcCheck();
  if (document.body.dataset.page !== "combat") toast(`Concentration save for ${conc.name}: answer it beside Hit points on the Combat page.`, 5000);
}

function answerConcCheck(failed) {
  const c = concChecks.shift();
  if (failed && effectActive(c.name)) {
    state.effects = state.effects.filter((x) => x.name !== c.name);
    concChecks = concChecks.filter((x) => x.name !== c.name);
    toast(`${c.name} ended: concentration broken.`);
    markDirty(); recompute();
  }
  renderConcCheck();
}

function renderConcCheck() {
  const box = $("#conc-check");
  if (!box) return;
  concChecks = concChecks.filter((c) => effectActive(c.name));
  const c = concChecks[0];
  box.hidden = !c;
  if (!c) { box.replaceChildren(); return; }
  const save = `${signed(saveBonus("con"))}${effectDice("saveDice")}`;
  const more = concChecks.length > 1 ? explain(h("span", { class: "conc-more" }, `+${concChecks.length - 1} more`), "Each source of damage is a separate save. The next one shows after you answer this.") : null;
  box.replaceChildren(c.down
    ? h("div", {},
        explain(h("p", { class: "conc-q" }, h("b", {}, `Concentration on ${c.name} ends`), " — you're at 0 HP."), "At 0 HP you're Unconscious, so Incapacitated: concentration ends without a save."),
        h("div", { class: "conc-btns" }, h("button", { type: "button", class: "small primary", onclick: () => answerConcCheck(true), "data-help": `Switch ${c.name} off.` }, `End ${c.name}`)))
    : h("div", {},
        explain(h("p", { class: "conc-q" }, h("b", {}, `Concentration save for ${c.name}?`), " ", `Con save DC ${c.dc}`, h("span", { class: "muted" }, ` (you have ${save})`), " ", more), {
          title: `Concentration: ${c.name}`, formula: "DC = the higher of 10 and half the damage taken (rounded down), at most 30",
          rows: [["Damage taken", c.damage], ["Half, rounded down", Math.floor(c.damage / 2)], ["DC", c.dc], ["Your Con save", save]],
          notes: ["Roll d20 + your Con save. Meet or beat the DC to keep the spell.", `${activeLabel(c.name)}${onMe(EFFECTS.find((e) => e.name === c.name)) ? "" : ": it's on someone else, but it's your concentration"}.`] }),
        h("div", { class: "conc-btns" },
          h("button", { type: "button", class: "small", onclick: () => answerConcCheck(false), "data-help": `You rolled ${c.dc} or more: ${c.name} stays on.` }, "Passed"),
          h("button", { type: "button", class: "small danger", onclick: () => answerConcCheck(true), "data-help": `You rolled under ${c.dc}: ${c.name} ends now.` }, `Failed — end ${c.name}`))));
}

// Typing a lower number into Current or Temp HP counts as damage too.
function watchHPEdits() {
  let before = null;
  for (const f of ["current_hp", "temp_hp"]) {
    const input = $(`[data-field="${f}"]`);
    if (!input) continue;
    input.addEventListener("focus", () => { before = (state.current_hp || 0) + (state.temp_hp || 0); });
    input.addEventListener("change", () => {
      if (before == null) return;
      const lost = before - ((state.current_hp || 0) + (state.temp_hp || 0));
      before = (state.current_hp || 0) + (state.temp_hp || 0);
      if (lost > 0) concentrationCheck(lost);
    });
  }
}

function changeHP(kind) {
  const amt = parseInt($("#hp-amount").value, 10);
  if (!amt || amt < 0) return;
  if (kind === "damage") {
    const fromTemp = Math.min(state.temp_hp || 0, amt);
    state.temp_hp = (state.temp_hp || 0) - fromTemp;
    state.current_hp = Math.max(0, (state.current_hp || 0) - (amt - fromTemp));
    concentrationCheck(amt);
  } else {
    if ((state.current_hp || 0) === 0) { state.death_successes = 0; state.death_failures = 0; renderDeathSaves(); }
    state.current_hp = Math.min(state.max_hp || 0, (state.current_hp || 0) + amt);
  }
  $("#hp-amount").value = "";
  markDirty(); fillFields(); renderHPBar(); renderActions();
}

function renderResources() {
  renderUseChecks();
  const box = $("#resources");
  box.replaceChildren();
  if (state.resources.length === 0) {
    box.append(h("p", { class: "empty-note" }, "Track limited uses here: Rage, Focus Points, Channel Divinity, Bardic Inspiration…"));
  }
  state.resources.forEach((r, i) => {
    const pipRow = () => r.max <= 30
      ? pips(r.max, r.used, (n) => { r.used = n; markDirty(); renderResources(); }, `${r.name || "Uses"} spent`)
      : h("span", { class: "hint" }, `${r.max - r.used} left`);
    const usedInput = h("input", { type: "number", min: "0", value: r.used, "aria-label": "Used", "data-help": "How many uses you've spent since it last recharged.",
      oninput: () => { r.used = Math.max(0, parseInt(usedInput.value, 10) || 0); markDirty(); } });
    box.append(h("div", { class: "resource" },
      h("input", { class: "r-name", value: r.name, placeholder: "Name", "aria-label": "Resource name",
        "data-help": "Name of the feature. The Combat page links a feature to the resource whose name contains it.",
        oninput: (e) => { r.name = e.target.value; markDirty(); } }),
      explain(h("span", { class: "hint" }, "used"), "Uses spent since the last recharge."), usedInput,
      explain(h("span", { class: "hint" }, "of"), "Out of this many in total."),
      h("input", { type: "number", min: "0", value: r.max, "aria-label": "Maximum", "data-help": "Total uses (or points, like Lay on Hands' pool) when fully recharged. It often grows with level or a modifier; update it when you level up.",
        onchange: (e) => { r.max = Math.max(0, parseInt(e.target.value, 10) || 0); markDirty(); renderResources(); } }),
      (() => {
        const sel = h("select", { "aria-label": "Recharges on", "data-help": "When the rest buttons refill it. \"1 per short, all on long\" is for features like Channel Divinity that regain one use on a short rest. A long rest refills everything except manual.",
          oninput: () => { r.reset = sel.value; markDirty(); } },
          h("option", { value: "short" }, "short rest"), h("option", { value: "short-one" }, "1 per short, all on long"),
          h("option", { value: "long" }, "long rest"), h("option", { value: "none" }, "manual"));
        sel.value = r.reset || "long";
        return sel;
      })(),
      h("button", { type: "button", class: "icon", "aria-label": "Remove resource", "data-help": "Remove this resource.",
        onclick: () => { state.resources.splice(i, 1); markDirty(); renderResources(); } }, "×"),
      pipRow(),
    ));
  });
}

// ---------------------------------------------------------------- features

// This character's class and subclass features, from every class's.
function loadClassFeatures() {
  const specs = state.classes.filter((c) => c.class).map((c) => [c.class, c.subclass || ""]);
  classFeatures = (OFFLINE.class_features || []).filter((f) => specs.some(([cl, sub]) => f.class === cl && (!f.subclass || f.subclass === sub)));
  renderAutoFeatures();
}

let originTexts = { species: null, lineage: null, background: null };
async function loadOriginTexts() {
  const [species, lineage, background] = await Promise.all([
    state.species ? fetchRef("species", state.species) : null,
    state.species && state.lineage
      ? fetchRef("species_variants", state.lineage, `?species=${encodeURIComponent(state.species)}`) : null,
    state.background ? fetchRef("backgrounds", state.background) : null,
  ]);
  originTexts = { species, lineage, background };
  renderAutoFeatures();
}

function featureDetails(title, text, right, rightHelp) {
  const body = h("div", { class: "feature-text rules" });
  body.innerHTML = rulesHTML(text);
  const summary = firstSentence(text);
  return h("details", { class: "feature" }, h("summary", {},
    explain(h("span", {}, title), summary ? `${summary} (Click to read it all.)` : "Click to read it."),
    right ? explain(h("span", { class: "lvl" }, right), rightHelp || right) : null), body);
}

const firstSentence = (text) => (String(text || "").replace(/\s+/g, " ").match(/^.{20,220}?[.!?](?=\s|$)/)?.[0] || String(text || "").slice(0, 200)).trim();

function renderAutoFeatures() {
  renderUseChecks(); // the rest rules depend on the features just loaded
  const box = $("#features-auto");
  box.replaceChildren();
  for (const cls of state.classes.filter((c) => c.class)) {
    // "Subclass Feature" rows only say "your subclass grants a feature"; the
    // subclass's own rows carry the text, so those placeholders are skipped.
    const feats = classFeatures.filter((f) => f.class === cls.class && f.level <= cls.level &&
      (f.subclass ? f.subclass === cls.subclass : f.name !== "Subclass Feature"));
    if (!feats.length) continue;
    box.append(h("div", { class: "feature-group" }, explain(h("h3", {}, `${cls.class}${cls.subclass ? ` · ${cls.subclass}` : ""}`),
      `${cls.class} features up to level ${cls.level}${cls.subclass ? `, including your ${cls.subclass} subclass` : ""}. Higher-level ones appear as you level up.`),
      feats.map((f) => featureDetails(f.name, f.text, `${f.subclass ? f.subclass + " " : ""}${ordinal(f.level)}`,
        `Gained at ${cls.class} level ${f.level}${f.subclass ? ` from your ${f.subclass} subclass` : ""}.`))));
  }
  const origin = [];
  const { species, lineage, background } = originTexts;
  if (species) origin.push(featureDetails(`${species.name} traits`, species.text, "species", `Traits every ${species.name} has.`));
  if (lineage) origin.push(featureDetails(lineage.name, lineage.text, species?.name || "lineage", "Traits from your lineage."));
  if (background) {
    const abilities = (background.abilities || []).map((a) => a.charAt(0).toUpperCase() + a.slice(1)).join("/");
    origin.push(featureDetails(background.name, background.text, abilities ? `${abilities} · ${background.feat}` : "background",
      abilities ? `Your background lets you raise ${abilities} (+2/+1 or +1/+1/+1) and gives the ${background.feat} feat.` : "Your background."));
  }
  if (origin.length) box.append(h("div", { class: "feature-group" }, explain(h("h3", {}, "Species & background"), "Traits from your species and lineage, and what your background gives you."), origin));
  if (!box.children.length) box.append(h("p", { class: "empty-note" }, "Choose a class, species and background to see their features."));
  renderActions();
  renderDefenses();
}

function renderCustomFeatures() {
  const box = $("#features-custom");
  box.replaceChildren();
  state.features.forEach((f, i) => {
    const kind = refFeats.has(lc(f.name)) ? "feats" : refOptional.has(lc(f.name)) ? "optional_features" : null;
    const src = h("select", { "aria-label": "Source", "data-help": "Where this feature comes from. For your records only.", oninput: () => { f.source = src.value; markDirty(); } },
      ...["feat", "class", "species", "background", "other"].map((s) => h("option", { value: s }, s)));
    src.value = f.source || "other";
    box.append(h("div", { class: "custom-feature" },
      h("div", { class: "cf-head" },
        h("input", { value: f.name, "aria-label": "Feature name", "data-help": "Feature name. A feat name from the rules gets an Info button.", oninput: (e) => { f.name = e.target.value; markDirty(); } }),
        src,
        kind ? h("button", { type: "button", class: "small", "data-help": "Open its rules entry.", onclick: () => openRef(kind, f.name) }, "Info") : null,
        h("button", { type: "button", class: "icon", "aria-label": "Remove feature", "data-help": "Remove this feature.",
          onclick: () => { state.features.splice(i, 1); markDirty(); renderCustomFeatures(); } }, "×")),
      h("textarea", { rows: Math.min(8, Math.max(2, Math.ceil((f.text || "").length / 90))), value: f.text || "",
        "aria-label": `${f.name} description`, "data-help": "The feature's rules or your own notes. Edit freely; the Combat page reads it to find actions, bonus actions and reactions.", oninput: (e) => { f.text = e.target.value; markDirty(); } }),
    ));
  });
}

async function addFeature() {
  const input = $("#feat-add");
  const name = input.value.replace(/\s+\(.*\)$/, "").trim();
  if (!name) return;
  let text = "", source = "other";
  if (refFeats.has(lc(name))) {
    const row = await fetchRef("feats", name);
    text = row?.text || ""; source = "feat";
  } else if (refOptional.has(lc(name))) {
    const row = await fetchRef("optional_features", name);
    text = row?.text || ""; source = "class";
  }
  const canonical = refFeats.get(lc(name))?.name || refOptional.get(lc(name))?.name || name;
  state.features.push({ name: canonical, source, text });
  input.value = "";
  markDirty(); renderCustomFeatures();
}

// ---------------------------------------------------------------- inventory

function renderCurrency() {
  $("#currency").replaceChildren(...["cp", "sp", "ep", "gp", "pp"].map((c) =>
    explain(h("label", {}, c, h("input", { type: "number", min: "0", dataset: { field: c, type: "int" }, value: state[c] || 0 })), COIN_HELP[c])));
  renderMoneyLog();
}

// ---------------------------------------------------------------- money
// Buying, selling and loot, with a log of where the money went. Coins are
// worked in copper: 1 pp = 10 gp = 20 ep = 100 sp = 1000 cp.
const COIN_CP = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 };
const COINS_UP = ["cp", "sp", "ep", "gp", "pp"];

const purseCp = (s = state) => COINS_UP.reduce((n, c) => n + (s[c] || 0) * COIN_CP[c], 0);

// "12 gp 5 sp", "3 cp", "0 gp": an amount in the coins you'd count it in.
function fmtCp(cp) {
  cp = Math.abs(Math.round(cp));
  if (!cp) return "0 gp";
  const parts = [];
  for (const [c, v] of [["gp", 100], ["sp", 10], ["cp", 1]]) {
    const n = Math.floor(cp / v);
    if (n) { parts.push(`${n.toLocaleString()} ${c}`); cp -= n * v; }
  }
  return parts.join(" ");
}

// "5 gp", "2 sp 5 cp", "1.5" (gold) → copper; null when it isn't an amount.
function parseCost(text) {
  const t = lc(String(text || "")).replace(/,/g, "").trim();
  if (!t) return null;
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(Number(t) * 100);
  let total = 0, any = false;
  const rest = t.replace(/(\d+(?:\.\d+)?)\s*(pp|gp|ep|sp|cp)\b/g, (_, n, c) => { total += Number(n) * COIN_CP[c]; any = true; return ""; });
  return any && !rest.trim() ? Math.round(total) : null;
}

// Pay cost from the purse, smallest coins first, breaking one bigger coin for
// change if needed. Returns { coins, change } or null when you can't afford it.
function payCoins(cost, s = state) {
  if (cost > purseCp(s)) return null;
  const coins = Object.fromEntries(COINS_UP.map((c) => [c, s[c] || 0]));
  let left = cost;
  for (const c of COINS_UP) {
    const use = Math.min(coins[c], Math.floor(left / COIN_CP[c]));
    coins[c] -= use; left -= use * COIN_CP[c];
  }
  let change = 0;
  if (left > 0) {
    // Every coin still held is worth more than what's left to pay: break the smallest.
    const c = COINS_UP.find((x) => coins[x] > 0);
    coins[c] -= 1;
    change = COIN_CP[c] - left;
    let ch = change;
    for (const d of ["gp", "sp", "cp"].filter((d) => COIN_CP[d] < COIN_CP[c])) {
      const n = Math.floor(ch / COIN_CP[d]);
      coins[d] += n; ch -= n * COIN_CP[d];
    }
  }
  return { coins, change };
}

// Add money as gold, silver and copper.
function addCopper(cp) {
  for (const [c, v] of [["gp", 100], ["sp", 10], ["cp", 1]]) {
    const n = Math.floor(cp / v);
    state[c] = (state[c] || 0) + n; cp -= n * v;
  }
}

function logMoney(kind, text, cp) {
  state.money_log.push({ at: localNow(), kind, text, cp, ...(tradeView?.journal ? { journal: tradeView.journal } : {}) });
}

// A rules item from what someone typed: "Rope", "torches", "50 ft of rope".
function findRefItem(text) {
  const t = lc(String(text || "").trim()).replace(/^\d+\s*(ft|feet|foot)\.?\s*(of\s+)?/, "");
  return refItems.get(t) || refItems.get(t.replace(/es$/, "")) || refItems.get(t.replace(/s$/, "")) || null;
}

// "2 torches" → { qty: 2, name: "torches" }; "50 ft of rope" keeps its number.
function splitQty(text) {
  const m = String(text || "").trim().match(/^(\d+)\s*[x×]?\s+(?!ft\b|feet\b|foot\b)(.+)$/i);
  return m ? { qty: Number(m[1]), name: m[2] } : { qty: 1, name: String(text || "").trim() };
}

function carriedWeight(items = state.items, coins = COINS_UP.reduce((n, c) => n + (state[c] || 0), 0)) {
  return items.reduce((w, it) => w + itemWeight(it) * (it.quantity ?? 1), 0) + coins / 50;
}

function addToInventory(name, qty) {
  const ref = findRefItem(name);
  const nm = ref?.name || name;
  const have = state.items.find((it) => lc(it.name) === lc(nm));
  if (have) have.quantity = (have.quantity ?? 1) + qty;
  else state.items.push({ name: nm, quantity: qty, weight: null, equipped: false, attuned: false, notes: "" });
  return nm;
}

let tradeView = null;

function openTrade(mode = "buy", preset = {}) {
  $$("dialog[open]").forEach((d) => d.close());
  tradeView = { mode, item: "", qty: 1, price: "", priceEdited: false, keep: true, sell: "", rate: 50,
    loot: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 }, lootItems: "", from: "", split: 1, ...preset };
  if (preset.item) tradeView.price = suggestedPrice();
  const { show } = simpleDialog("trade-dialog", "Buy, sell, loot");
  renderTrade();
  show();
}

function suggestedPrice() {
  const v = tradeView;
  const ref = findRefItem(v.item);
  if (v.mode === "buy") return ref?.value_cp != null ? fmtCp(ref.value_cp * (v.qty || 1)) : "";
  const it = state.items[v.sell];
  const r = it && refItems.get(lc(it.name));
  return r?.value_cp != null ? fmtCp(Math.floor(r.value_cp * (v.qty || 1) * v.rate / 100)) : "";
}

function renderTrade() {
  const dlg = $("#trade-dialog");
  if (!dlg || !tradeView) return;
  const v = tradeView;
  const body = dlg.querySelector(".dialog-body");
  const focus = document.activeElement?.dataset?.k;
  const pos = document.activeElement?.selectionStart;
  const field = (k, attrs, onchange) => h("input", { ...attrs, dataset: { k }, oninput: (e) => { onchange(e.target.value); renderTrade(); } });
  const tabs = h("div", { class: "trade-tabs", role: "tablist" }, [["buy", "Buy", "Pay for an item or a service; it comes out of your coins."],
    ["sell", "Sell", "Sell something you carry. The rules: adventurers usually get half an item's price."],
    ["loot", "Loot", "Coins and items found, split among the party if you like."]].map(([m, label, help]) =>
    h("button", { type: "button", role: "tab", class: "small" + (v.mode === m ? " on" : ""), "aria-selected": String(v.mode === m), "data-help": help,
      onclick: () => { v.mode = m; v.priceEdited = false; v.qty = 1; v.price = suggestedPrice(); renderTrade(); } }, label)));
  const purse = purseCp();
  const out = [];
  let action = null;

  if (v.mode === "buy") {
    const ref = findRefItem(v.item);
    const cost = parseCost(v.price);
    const pay = cost != null ? payCoins(cost) : null;
    out.push(h("div", { class: "trade-grid" },
      h("label", {}, "Item or service", field("item", { list: "item-options", value: v.item, placeholder: "Rope, a night at the inn…", "data-help": "What you're buying. Items from the rules fill in their price." },
        (x) => { v.item = x; const q = splitQty(x); if (q.qty > 1 && findRefItem(q.name)) { v.item = q.name; v.qty = q.qty; } if (!v.priceEdited) v.price = suggestedPrice(); })),
      h("label", {}, "How many", field("qty", { type: "number", min: "1", value: v.qty, "data-help": "How many. The price is for all of them." },
        (x) => { v.qty = Math.max(1, parseInt(x, 10) || 1); if (!v.priceEdited) v.price = suggestedPrice(); })),
      h("label", {}, "Price", field("price", { value: v.price, placeholder: "5 gp", "data-help": "The total price: \"5 gp\", \"2 sp 5 cp\", or a number of gold pieces. Haggled? Change it." },
        (x) => { v.price = x; v.priceEdited = true; }))),
      ref?.value_cp != null ? h("p", { class: "hint" }, `${ref.name}: ${formatCost(ref.value_cp)} each in the rules${ref.weight ? `, ${ref.weight} lb` : ""}.`) : null,
      explain(h("label", { class: "trade-check" }, h("input", { type: "checkbox", ...(v.keep ? { checked: "" } : {}), onchange: (e) => { v.keep = e.target.checked; renderTrade(); } }), " Add it to my inventory"),
        "Untick for things you don't carry away: a room, a meal, a ferry, a bribe."));
    if (v.price && cost == null) out.push(h("p", { class: "hint warn" }, "Write the price like \"5 gp\" or \"2 sp 5 cp\"."));
    else if (cost != null && !pay) out.push(h("p", { class: "hint warn" }, `You have ${fmtCp(purse)}: ${fmtCp(cost - purse)} short.`));
    else if (cost != null) {
      out.push(h("p", { class: "trade-sum" }, `${fmtCp(purse)} → ${fmtCp(purse - cost)}`, pay.change ? h("span", { class: "hint" }, ` (paid with a bigger coin, ${fmtCp(pay.change)} change)`) : null));
      if (v.keep && v.item) {
        const name = ref?.name || v.item;
        const w = carriedWeight([...state.items, { name, quantity: v.qty, weight: null }]);
        const cap = (state.str || 0) * 15;
        if (w > cap) out.push(h("p", { class: "hint warn" }, `That puts you at ${round2(w)} lb, over your ${cap} lb capacity.`));
      }
    }
    action = { label: "Buy", ok: cost != null && pay && v.item.trim(), run: () => {
      const name = v.keep ? addToInventory(v.item.trim(), v.qty) : v.item.trim();
      Object.assign(state, pay.coins);
      const what = `${v.qty > 1 ? `${v.qty} × ` : ""}${name}`;
      logMoney(v.keep ? "bought" : "spent", what, -cost);
      return [`Bought ${what}`, `Paid ${fmtCp(cost)} for ${what}${pay.change ? `, ${fmtCp(pay.change)} change` : ""}.`];
    } };
  } else if (v.mode === "sell") {
    const it = state.items[v.sell];
    const ref = it && refItems.get(lc(it.name));
    const price = parseCost(v.price);
    out.push(h("div", { class: "trade-grid" },
      h("label", {}, "Item", h("select", { dataset: { k: "sell" }, "data-help": "Something you carry.",
        onchange: (e) => { v.sell = e.target.value; v.qty = Math.min(v.qty, state.items[v.sell]?.quantity ?? 1); v.priceEdited = false; v.price = suggestedPrice(); renderTrade(); } },
        h("option", { value: "" }, "Choose…"),
        state.items.map((x, i) => h("option", { value: i, ...(String(i) === String(v.sell) ? { selected: "" } : {}) }, `${x.name}${(x.quantity ?? 1) > 1 ? ` (${x.quantity})` : ""}`)))),
      h("label", {}, "How many", field("qty", { type: "number", min: "1", max: it?.quantity ?? 1, value: v.qty, "data-help": "How many to sell." },
        (x) => { v.qty = Math.max(1, Math.min(parseInt(x, 10) || 1, it?.quantity ?? 1)); if (!v.priceEdited) v.price = suggestedPrice(); })),
      h("label", {}, "Of full price", field("rate", { type: "number", min: "0", max: "200", step: "5", value: v.rate, "data-help": "Percent of the rules price. Merchants usually pay half; a good roll or a rare buyer may pay more." },
        (x) => { v.rate = Math.max(0, Number(x) || 0); if (!v.priceEdited) v.price = suggestedPrice(); })),
      h("label", {}, "You get", field("price", { value: v.price, placeholder: ref ? "" : "Agree a price", "data-help": "The total you're paid: \"5 gp\" or a number of gold pieces." },
        (x) => { v.price = x; v.priceEdited = true; }))));
    if (ref?.value_cp != null) out.push(h("p", { class: "hint" }, `${ref.name}: ${formatCost(ref.value_cp)} each in the rules.`));
    else if (it) out.push(h("p", { class: "hint" }, "Not an item in the rules: agree a price with your DM."));
    if (it?.equipped && v.qty >= (it.quantity ?? 1)) out.push(h("p", { class: "hint warn" }, `${it.name} is equipped; selling it takes it off.`));
    if (v.price && price == null) out.push(h("p", { class: "hint warn" }, "Write the price like \"5 gp\" or \"2 sp 5 cp\"."));
    else if (price != null) out.push(h("p", { class: "trade-sum" }, `${fmtCp(purse)} → ${fmtCp(purse + price)}`));
    action = { label: "Sell", ok: it && price != null, run: () => {
      const what = `${v.qty > 1 ? `${v.qty} × ` : ""}${it.name}`;
      it.quantity = (it.quantity ?? 1) - v.qty;
      if (it.quantity <= 0) state.items.splice(Number(v.sell), 1);
      addCopper(price);
      logMoney("sold", what, price);
      return [`Sold ${what}`, `Sold ${what} for ${fmtCp(price)}.`];
    } };
  } else {
    const n = Math.max(1, v.split || 1);
    const share = Object.fromEntries(COINS_UP.map((c) => [c, Math.floor((v.loot[c] || 0) / n)]));
    const leftover = COINS_UP.filter((c) => (v.loot[c] || 0) % n).map((c) => `${(v.loot[c] || 0) % n} ${c}`);
    const shareCp = purseCp(share);
    const items = String(v.lootItems || "").split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).map(splitQty);
    out.push(h("div", { class: "trade-coins" }, ["pp", "gp", "ep", "sp", "cp"].map((c) =>
      h("label", {}, c, field(`loot-${c}`, { type: "number", min: "0", value: v.loot[c] || 0, "data-help": COIN_HELP[c] }, (x) => { v.loot[c] = Math.max(0, parseInt(x, 10) || 0); })))),
      h("div", { class: "trade-grid" },
        h("label", {}, "Items you keep", field("lootItems", { value: v.lootItems, placeholder: "2 torches, Rope, Silver ring", "data-help": "Items for your inventory, separated by commas. A number in front is how many. Items aren't split: add only what you take." },
          (x) => { v.lootItems = x; })),
        h("label", {}, "Split among", field("split", { type: "number", min: "1", value: v.split, "data-help": "How many share the coins, you included. You get your share; the rest isn't tracked." },
          (x) => { v.split = Math.max(1, parseInt(x, 10) || 1); })),
        h("label", {}, "From", field("from", { value: v.from, placeholder: "Goblin camp", "data-help": "Where it came from, for the money log." }, (x) => { v.from = x; }))));
    if (shareCp || items.length) {
      out.push(h("p", { class: "trade-sum" }, `Your ${n > 1 ? "share" : "take"}: ${COINS_UP.slice().reverse().filter((c) => share[c]).map((c) => `${share[c]} ${c}`).join(" ") || "no coins"}${items.length ? ` + ${items.map((x) => x.qty > 1 ? `${x.qty} × ${x.name}` : x.name).join(", ")}` : ""}`,
        leftover.length ? h("span", { class: "hint" }, ` (${leftover.join(", ")} doesn't split evenly: hand it out at the table)`) : null));
      const cap = (state.str || 0) * 15;
      const coinsAfter = COINS_UP.reduce((t, c) => t + (state[c] || 0) + share[c], 0);
      const w = carriedWeight([...state.items, ...items.map((x) => ({ name: findRefItem(x.name)?.name || x.name, quantity: x.qty, weight: null }))], coinsAfter);
      if (w > cap) out.push(h("p", { class: "hint warn" }, `That puts you at ${round2(w)} lb, over your ${cap} lb capacity.`));
    }
    action = { label: "Take it", ok: shareCp > 0 || items.length > 0, run: () => {
      for (const c of COINS_UP) state[c] = (state[c] || 0) + share[c];
      const names = items.map((x) => { const nm = addToInventory(x.name, x.qty); return x.qty > 1 ? `${x.qty} × ${nm}` : nm; });
      const what = [v.from.trim(), n > 1 ? `share of ${n}` : "", names.join(", ")].filter(Boolean).join(" · ") || "Loot";
      logMoney("found", what, shareCp);
      return [`Loot${v.from.trim() ? `: ${v.from.trim()}` : ""}`, `Took ${fmtCp(shareCp)}${names.length ? ` and ${names.join(", ")}` : ""}.`];
    } };
  }

  body.replaceChildren(...[
    h("div", { class: "odds-head" }, h("h2", {}, "Buy, sell, loot"), h("button", { type: "button", class: "small", "data-help": "Close (Esc).", onclick: () => dlg.close() }, "×")),
    tabs, h("p", { class: "hint" }, `You have ${fmtCp(purse)}.`,
      v.journal ? ` Logged with ${journalTitle(...(() => { const i = state.journal.findIndex((e) => e.id === v.journal); return [state.journal[i] || {}, i]; })())}.` : ""), ...out.filter(Boolean),
    h("div", { class: "rest-actions" },
      h("button", { type: "button", class: "primary", ...(action.ok ? {} : { disabled: "" }), "data-help": "Do it. One step: Undo (Ctrl+Z) takes it back.",
        onclick: () => {
          const [label, msg] = action.run();
          tradeView = null; dlg.close();
          labelEdit(label);
          markDirty(); renderCurrency(); fillFields(); renderItems(); renderJournal(); recompute();
          toast(`${msg} Undo (Ctrl+Z) takes it back.`, 5000);
        } }, action.label),
      h("button", { type: "button", onclick: () => dlg.close(), "data-help": "Close without changing anything." }, "Cancel")),
    $("#tip")]);
  if (focus) { const el = body.querySelector(`[data-k="${focus}"]`); el?.focus(); if (pos != null && el?.setSelectionRange && el.type !== "number") el.setSelectionRange(pos, pos); }
}

// ---------------------------------------------------------------- session journal
// One entry per session, oldest first in state.journal. XP typed into an
// entry is added to the sheet's XP; loot taken from an entry is logged with
// its id, so the entry lists it and the money log links back.
const today = () => localNow().slice(0, 10);
const journalTitle = (e, i) => `Session ${i + 1}${e.title ? `: ${e.title}` : ""}`;
let journalOpen = null; // id of the entry to show open after a render

function newSession() {
  const id = Math.max(0, ...state.journal.map((e) => e.id || 0)) + 1;
  state.journal.push({ id, date: today(), title: "", text: "", xp: 0 });
  journalOpen = id;
  labelEdit(`New session ${state.journal.length}`);
  markDirty(); renderJournal();
  $(`#journal [data-entry="${id}"] input[data-k=title]`)?.focus();
}

function setJournalXP(e, xp) {
  const d = xp - (e.xp || 0);
  if (!d) return;
  e.xp = xp;
  state.xp = Math.max(0, (state.xp || 0) + d);
  markDirty(); fillFields();
  const box = $(`#journal [data-entry="${CSS.escape(String(e.id))}"] .journal-xp-note`);
  if (box) box.textContent = xpNote(e);
}
const xpNote = (e) => e.xp ? `Added to your XP (now ${(state.xp || 0).toLocaleString()}).` : "";

function removeSession(e) {
  const i = state.journal.indexOf(e);
  state.journal.splice(i, 1);
  if (e.xp) state.xp = Math.max(0, (state.xp || 0) - e.xp);
  for (const m of state.money_log) if (m.journal === e.id) m.journal = 0;
  labelEdit(`Removed ${journalTitle(e, i)}`);
  markDirty(); fillFields(); renderJournal(); renderMoneyLog();
  toast(`Removed ${journalTitle(e, i)}${e.xp ? `, and its ${e.xp} XP` : ""}. Undo (Ctrl+Z) puts it back.`, 5000);
}

function openJournalEntry(id) {
  showPage("notes");
  journalOpen = id;
  renderJournal();
  const el = $(`#journal [data-entry="${id}"]`);
  el?.scrollIntoView({ block: "start", behavior: "smooth" });
}

function renderJournal() {
  const box = $("#journal");
  if (!box) return;
  const open = new Set($$("#journal details[open]").map((d) => Number(d.dataset.entry)));
  if (journalOpen != null) open.add(journalOpen);
  journalOpen = null;
  const n = state.journal.length;
  if (!n) { box.replaceChildren(h("p", { class: "empty-note" }, "No sessions yet. New session starts one dated today.")); return; }
  box.replaceChildren(...state.journal.map((e, i) => [e, i]).reverse().map(([e, i]) => {
    const loot = state.money_log.filter((m) => m.journal === e.id);
    const head = h("span", { class: "journal-head" }, h("b", {}, journalTitle(e, i)), h("span", { class: "muted" }, ` · ${e.date || "no date"}${e.xp ? ` · ${e.xp} XP` : ""}`));
    const field = (k, attrs, set) => h("input", { ...attrs, dataset: { k }, oninput: (ev) => { set(ev.target.value); markDirty(); } });
    return h("details", { class: "journal-entry", dataset: { entry: e.id }, ...(open.has(e.id) || (open.size === 0 && i === n - 1) ? { open: "" } : {}) },
      explain(h("summary", {}, head), "Click to open or close this session."),
      h("div", { class: "journal-grid" },
        h("label", {}, h("span", {}, "Date"), field("date", { type: "date", value: e.date, "aria-label": "Session date", "data-help": "When you played." },
          (v) => { e.date = v; head.lastChild.textContent = ` · ${e.date || "no date"}${e.xp ? ` · ${e.xp} XP` : ""}`; })),
        h("label", {}, h("span", {}, "Title"), field("title", { value: e.title, placeholder: "The goblin camp", "aria-label": "Session title", "data-help": "A name for the session, to find it later." },
          (v) => { e.title = v; head.firstChild.textContent = journalTitle(e, i); })),
        h("label", {}, h("span", {}, "XP earned"), field("xp", { type: "number", min: "0", value: e.xp || 0, "aria-label": "XP earned", "data-help": "XP the DM awarded this session. It's added to your XP on the Character page; changing it here changes that too." },
          (v) => { setJournalXP(e, Math.max(0, parseInt(v, 10) || 0)); head.lastChild.textContent = ` · ${e.date || "no date"}${e.xp ? ` · ${e.xp} XP` : ""}`; }))),
      h("p", { class: "hint journal-xp-note" }, xpNote(e)),
      h("label", { class: "block-label" }, h("span", { "data-help": "What happened: people met, places, clues, promises. Searchable from the top-bar search and from Ask." }, "Notes"),
        h("textarea", { rows: 8, "aria-label": `${journalTitle(e, i)} notes`, value: e.text,
          oninput: (ev) => { e.text = ev.target.value; markDirty(); } }, e.text)),
      loot.length ? h("ul", { class: "money-log journal-loot" }, loot.map((m) => h("li", {},
        h("span", { class: "muted" }, m.at.slice(0, 16)), h("span", { class: "tag" }, m.kind), h("span", {}, m.text),
        h("b", { class: m.cp < 0 ? "out" : "in" }, `${m.cp < 0 ? "−" : "+"}${fmtCp(m.cp)}`)))) : null,
      h("div", { class: "journal-actions" },
        h("button", { type: "button", class: "small", "data-help": "Add loot from this session: the coins and items go on the sheet, and the money log links back here.",
          onclick: () => openTrade("loot", { journal: e.id, from: e.title }) }, "Loot…"),
        h("button", { type: "button", class: "small", "data-help": "Buy or spend money as part of this session.", onclick: () => openTrade("buy", { journal: e.id }) }, "Buy…"),
        h("button", { type: "button", class: "small danger", "data-help": `Remove ${journalTitle(e, i)}${e.xp ? `; its ${e.xp} XP comes off your total` : ""}. Undo (Ctrl+Z) puts it back.`,
          onclick: () => removeSession(e) }, "Remove")));
  }));
}

function journalMarkdown() {
  const lines = [`# ${state.name || "Character"}: session journal`, ""];
  state.journal.forEach((e, i) => {
    lines.push(`## ${journalTitle(e, i)}`, "", `*${[e.date, e.xp ? `${e.xp} XP` : ""].filter(Boolean).join(" · ")}*`, "");
    const loot = state.money_log.filter((m) => m.journal === e.id);
    if (loot.length) { for (const m of loot) lines.push(`- ${m.kind}: ${m.text} (${m.cp < 0 ? "−" : "+"}${fmtCp(m.cp)})`); lines.push(""); }
    if (e.text.trim()) lines.push(e.text.trim(), "");
  });
  return lines.join("\n");
}

// Entries whose title or notes contain the question's words, best first.
function searchJournal(words) {
  const stems = words.map((w) => lc(w)).filter((w) => w.length > 2).map((w) => w.length > 4 ? w.replace(/(ing|ed|es|s)$/, "") : w);
  if (!stems.length) return [];
  return state.journal.map((e, i) => {
    const lines = `${e.title}\n${e.text}`.split("\n");
    const hay = lc(`${e.title} ${e.text}`);
    const hit = stems.filter((s) => new RegExp(`\\b${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(hay));
    const line = lines.map((l) => [l, stems.filter((s) => lc(l).includes(s)).length]).sort((a, b) => b[1] - a[1])[0];
    return { e, i, score: hit.length / stems.length, line: line?.[1] ? line[0].trim() : "" };
  }).filter((x) => x.score >= 0.5).sort((a, b) => b.score - a.score || b.i - a.i);
}

function moneyLogDay(at) { return String(at || "").slice(0, 10); }

function renderMoneyLog() {
  const box = $("#money-log");
  if (!box) return;
  const log = state.money_log || [];
  const open = box.querySelector("details")?.open;
  box.replaceChildren(h("details", { ...(open ? { open: "" } : {}) },
    explain(h("summary", {}, `Money log${log.length ? ` (${log.length})` : ""}`), "Where the money went: bought, sold, found and spent with the buttons above. Editing the coin boxes directly isn't logged."),
    log.length ? h("ul", { class: "money-log" }, log.slice().reverse().map((e) => h("li", {},
      h("span", { class: "muted" }, e.at.slice(0, 16)),
      h("span", { class: "tag" }, e.kind),
      h("span", {}, e.text, (() => {
        const i = e.journal ? state.journal.findIndex((j) => j.id === e.journal) : -1;
        return i < 0 ? null : [" · ", h("button", { type: "button", class: "link", "data-help": "Open this session's journal entry.", onclick: () => openJournalEntry(e.journal) }, `Session ${i + 1}`)];
      })()),
      h("b", { class: e.cp < 0 ? "out" : "in" }, `${e.cp < 0 ? "−" : "+"}${fmtCp(e.cp)}`)))) : h("p", { class: "empty-note" }, "Nothing logged yet.")));
}

function itemWeight(it) {
  return it.weight ?? refItems.get(lc(it.name))?.weight ?? 0;
}

function itemTag(ref) {
  if (!ref) return "";
  if (ref.damage) return `${ref.damage} ${ref.damage_type || ""}`;
  if (ref.ac) return ref.type === "S" ? `+${ref.ac} AC` : `AC ${ref.ac}`;
  return ref.type_name || "";
}

function renderItems() {
  const body = $("#items");
  body.replaceChildren();
  if (!state.items.length) body.append(h("tr", {}, h("td", { colspan: 6, class: "empty-note" }, "Nothing carried yet.")));
  state.items.forEach((it, i) => {
    const ref = refItems.get(lc(it.name));
    const tag = explain(h("span", { class: "tag" }, itemTag(ref)), () => {
      const r = refItems.get(lc(it.name));
      return r ? `From the rules: ${[r.type_name, itemTag(r), r.weight != null ? `${r.weight} lb` : null, r.value_cp != null ? formatCost(r.value_cp) : null].filter(Boolean).join(" · ")}.` : "Not an item in the rules.";
    });
    const weight = h("input", {
      type: "number", min: "0", step: "0.25", value: it.weight ?? "", placeholder: ref?.weight ?? "", "aria-label": "Weight (lb)",
      "data-help": "Weight of one, in pounds. Blank uses the rules weight shown faded.",
      oninput: () => { it.weight = weight.value === "" ? null : Number(weight.value); markDirty(); renderCarry(); },
    });
    body.append(h("tr", {},
      h("td", {}, h("input", { type: "checkbox", checked: !!it.equipped, "aria-label": "Equipped",
        "data-help": "Equipped: armor and shields count toward AC, weapons appear in Attacks on the Combat page.",
        oninput: (e) => { it.equipped = e.target.checked; markDirty(); recompute(); } })),
      h("td", {}, h("div", { class: "item-name" },
        h("input", { value: it.name, list: "item-options", "aria-label": "Item name", "data-help": "Item name. Matching an item in the rules fills in its stats.",
          oninput: (e) => {
            it.name = e.target.value; markDirty();
            const r = refItems.get(lc(it.name));
            tag.textContent = itemTag(r); weight.placeholder = r?.weight ?? "";
            recompute();
          } }),
        tag)),
      h("td", {}, h("input", { type: "number", min: "0", value: it.quantity ?? 1, "aria-label": "Quantity", "data-help": "How many you have.",
        oninput: (e) => { it.quantity = parseInt(e.target.value, 10) || 0; markDirty(); renderCarry(); } })),
      h("td", {}, weight),
      h("td", {}, h("input", { value: it.notes || "", "aria-label": "Notes", "data-help": "Your notes on this item.", oninput: (e) => { it.notes = e.target.value; markDirty(); } })),
      h("td", {},
        h("button", { type: "button", class: "icon", "data-help": "Open the item's rules entry.", "aria-label": "Item reference",
          onclick: () => openRef("items", it.name) }, "ⓘ"),
        h("button", { type: "button", class: "icon", "aria-label": "Remove item", "data-help": "Remove this item.",
          onclick: () => { state.items.splice(i, 1); markDirty(); renderItems(); recompute(); } }, "×")),
    ));
  });
  renderCarry();
}

function renderCarry() {
  const coins = ["cp", "sp", "ep", "gp", "pp"].reduce((s, c) => s + (state[c] || 0), 0) / 50;
  const total = state.items.reduce((s, it) => s + itemWeight(it) * (it.quantity ?? 1), 0) + coins;
  const cap = (state.str || 0) * 15;
  const c = explain($("#carry"), carryCalc);
  c.textContent = `Carrying ${round2(total)} lb of ${cap} lb`;
  c.classList.toggle("over", total > cap);
}

function addItem() {
  const input = $("#item-add");
  const name = input.value.trim();
  if (!name) return;
  const ref = refItems.get(lc(name));
  state.items.push({ name: ref?.name || name, quantity: 1, weight: null, equipped: false, attuned: false, notes: "" });
  input.value = "";
  markDirty(); renderItems();
}

// ---------------------------------------------------------------- spells

// Casting classes with their ability and caster progression.
function casters() {
  const out = [];
  for (const c of state.classes) {
    const ref = classRef(c.class);
    const sub = subclassRef(c);
    const ability = ref?.spellcasting_ability || sub?.spellcasting_ability;
    const progression = ref?.caster_progression || sub?.caster_progression;
    if (!ability || !progression) continue;
    out.push({ ...c, ability, progression, listClass: ref?.spellcasting_ability ? c.class : "Wizard" });
  }
  return out;
}

// Half casters: the importer stores a class's "half" progression (rounded
// up, spellcasting from level 1) as "half-up" and a subclass's as "1/2".
const HALF_CASTER = new Set(["half-up", "1/2"]);

function spellSlots() {
  const cs = casters();
  const slotCasters = cs.filter((c) => c.progression !== "pact");
  const rows = [];
  let casterLevel = 0;
  const single = slotCasters.length === 1;
  for (const c of slotCasters) {
    // Single class: its own table. Multiclass Spellcaster: all levels of
    // full casters, half of Paladin/Ranger levels (round up), a third of
    // third-caster levels (round down).
    let n, how;
    if (c.progression === "full") { n = c.level; how = "full caster"; }
    else if (HALF_CASTER.has(c.progression)) { n = Math.ceil(c.level / 2); how = "half, rounded up"; }
    else if (single) { n = c.level >= 3 ? Math.ceil(c.level / 3) : 0; how = "third, rounded up"; }
    else { n = Math.floor(c.level / 3); how = "third, rounded down"; }
    rows.push([`${c.class} ${c.level} (${how})`, n]);
    casterLevel += n;
  }
  const slots = casterLevel ? CASTER_SLOTS[Math.min(casterLevel, 20) - 1] : [];
  const warlock = cs.find((c) => c.progression === "pact");
  let pact = null;
  if (warlock) {
    const l = warlock.level;
    pact = { count: l >= 17 ? 4 : l >= 11 ? 3 : l >= 2 ? 2 : 1, level: Math.min(5, Math.ceil(l / 2)), warlockLevel: l };
  }
  return { slots, pact, casterLevel, rows };
}

function renderSpellcasting() {
  const pb = profBonus();
  const cs = casters();
  const box = $("#spellcasting");
  box.replaceChildren();
  if (!cs.length) {
    box.append(h("p", { class: "empty-note" }, "No spellcasting class. You can still track spells from feats or species below."));
  } else {
    box.append(h("div", { class: "spellcasting" }, cs.map((c) => {
      const m = abilityMod(c.ability);
      const ab = ABILITY_NAMES[c.ability];
      const ref = classRef(c.class);
      const maxPrepared = ref?.prepared_spells?.[c.level - 1];
      const maxCantrips = ref?.cantrips?.[c.level - 1];
      const mine = state.spells.filter((sp) => sp.class === c.class);
      const leveled = (sp) => (refSpells.get(lc(sp.name))?.level ?? 1) > 0;
      const counted = mine.filter((sp) => sp.prepared && !sp.always_prepared && leveled(sp));
      const always = mine.filter((sp) => sp.always_prepared && leveled(sp));
      const cantrips = mine.filter((sp) => refSpells.get(lc(sp.name))?.level === 0);
      const cell = (value, label, calc, over) => explain(h("div", { class: over ? "over" : null }, h("b", {}, value), h("span", {}, label)), calc);
      return h("div", { class: "caster" },
        explain(h("h3", {}, c.class), `${c.class} spellcasting, ${c.level >= 1 ? `level ${c.level}` : ""}. Hover each number for the math.`),
        cell(ab.slice(0, 3), "ability", `${c.class}s cast with ${ab}. Spells from other sources (feats, species) say which ability they use.`),
        cell(8 + pb + m, "save DC", () => ({
          title: `${c.class} spell save DC`, formula: `8 + proficiency bonus + ${ab} modifier`,
          rows: [["Base", 8], ["Proficiency bonus", signed(pb)], [`${ab} modifier`, signed(m)]], total: 8 + pb + m,
          notes: ["Creatures resisting your spells roll a saving throw against this number."],
        })),
        cell(signed(pb + m - d20Penalty()), "attack", () => ({
          title: `${c.class} spell attack`, formula: `proficiency bonus + ${ab} modifier`,
          rows: [["Proficiency bonus", signed(pb)], [`${ab} modifier`, signed(m)], ...exhaustionRows()], total: signed(pb + m - d20Penalty()),
        })),
        maxCantrips ? cell(`${cantrips.length}/${maxCantrips}`, "cantrips", () => ({
          title: "Cantrips known", formula: `${c.class} table at level ${c.level}`,
          rows: cantrips.map((sp) => [sp.name, "1"]), total: `${cantrips.length} of ${maxCantrips}`,
        }), cantrips.length > maxCantrips) : null,
        maxPrepared ? cell(`${counted.length}/${maxPrepared}`, "prepared", () => ({
          title: "Prepared spells", formula: `${c.class} table at level ${c.level}: ${maxPrepared}`,
          rows: counted.map((sp) => [sp.name, "1"]), total: `${counted.length} of ${maxPrepared}`,
          notes: [always.length ? `Always prepared, not counted: ${always.map((sp) => sp.name).join(", ")}.` : null,
            "Cantrips and spells with another source don't count either. Change prepared spells on a long rest."],
        }), counted.length > maxPrepared) : null,
      );
    })));
  }
  if (cs.length && armorStatus().unproficient) {
    box.append(h("p", { class: "warn-line" }, "You can't cast spells while wearing armor you aren't trained with."));
  }
  if (prepCasters().length) {
    box.append(h("p", { class: "prep-open" }, h("button", { type: "button", class: "small", onclick: () => openPrepare(),
      "data-help": "Choose prepared spells from your class list (or spellbook): the limit, what you have, how often you cast each, and what you could swap in." }, "Prepare spells…")));
  }

  const { slots, pact, casterLevel, rows } = spellSlots();
  const grid = h("div", { class: "slot-grid" });
  slots.forEach((n, i) => {
    const lvl = i + 1;
    const used = Math.min(state.spell_slots[lvl] || 0, n);
    grid.append(explain(h("div", { class: "slot" }, `${ordinal(lvl)} level`,
      pips(n, used, (u) => { state.spell_slots[lvl] = u; markDirty(); renderSpellcasting(); renderSpellList(); }, "Spent slots")), () => ({
      title: `${ordinal(lvl)}-level slots`, formula: "caster level → Spellcaster table", rows,
      total: `caster level ${casterLevel}: ${n} slot${n > 1 ? "s" : ""}`, totalLabel: "Result",
      notes: [`${n - used} left. Click a circle to mark slots spent; a long rest restores them.`],
    })));
  });
  if (pact) {
    const used = Math.min(state.spell_slots[0] || 0, pact.count);
    grid.append(explain(h("div", { class: "slot" }, `Pact · ${ordinal(pact.level)} level`,
      pips(pact.count, used, (u) => { state.spell_slots[0] = u; markDirty(); renderSpellcasting(); }, "Spent pact slots")), () => ({
      title: "Pact Magic slots", formula: `Warlock table at level ${pact.warlockLevel}`,
      rows: [["Slots", pact.count], ["Slot level", pact.level]],
      notes: ["All pact slots are the same level. They come back on a short or long rest."],
    })));
  }
  $("#slots").replaceChildren(grid.children.length ? grid : h("p", { class: "empty-note" }, "No spell slots."));

  // New spells default to the first casting class until another source is picked.
  const classSel = $("#spell-add-class");
  const prev = classSel.dataset.chosen ? classSel.value : cs[0]?.class || "";
  renderSelect(classSel, cs.map((c) => c.class), prev, "Other source");
  updateSpellOptions();
}

function updateSpellOptions() {
  const cls = $("#spell-add-class").value;
  const listClass = casters().find((c) => c.class === cls)?.listClass;
  const spells = (REF.spells || []).filter((s) => !listClass || (s.classes || []).includes(listClass));
  $("#spell-options").replaceChildren(...spells.map((s) =>
    h("option", { value: s.name }, `${s.level ? ordinal(s.level) + " level" : "Cantrip"} ${s.school}`)));
}

function renderSpellList() {
  const box = $("#spell-list");
  box.replaceChildren();
  const groups = new Map();
  state.spells.forEach((sp, i) => {
    const ref = refSpells.get(lc(sp.name));
    const lvl = ref ? ref.level : 99;
    if (!groups.has(lvl)) groups.set(lvl, []);
    groups.get(lvl).push({ sp, ref, i });
  });
  if (!groups.size) box.append(h("p", { class: "empty-note" }, "No spells yet."));
  for (const lvl of [...groups.keys()].sort((a, b) => a - b)) {
    const title = lvl === 0 ? "Cantrips" : lvl === 99 ? "Other" : `${ordinal(lvl)} level`;
    box.append(h("div", { class: "spell-level" }, explain(h("h3", {}, title),
      lvl === 0 ? "Cantrips: cast at will, no slot needed. Damage cantrips get stronger at levels 5, 11 and 17."
        : lvl === 99 ? "Spells that aren't in the rules reference."
        : `${title} spells need a ${title} slot or higher.`), groups.get(lvl).map(({ sp, ref, i }) =>
      h("div", { class: "spell-row" },
        lvl === 0 ? h("span") : preparedDot(sp),
        h("span", {},
          explain(h("button", { type: "button", class: "link", onclick: () => openRef("spells", sp.name) }, sp.name), () => spellSummary(sp)),
          ref?.concentration ? explain(h("span", { class: "badge" }, "C"), "Concentration: ends if you cast another concentration spell, or fail a Constitution save when damaged (DC 10 or half the damage taken, rounded down, whichever is higher; at most DC 30).") : null,
          ref?.ritual ? explain(h("span", { class: "badge" }, "R"), "Ritual: can be cast without a slot by taking 10 extra minutes.") : null),
        explain(h("span", { class: "meta" }, ref ? [ref.school, ref.casting_time, ref.range, ref.duration].join(" · ") : "Not in the rules reference",
          sp.class ? ` · ${sp.class}` : "", sp.notes ? ` · ${sp.notes}` : ""),
          "School · casting time · range · duration · the class it's cast through · your notes."),
        (sp.prepared || sp.always_prepared) ? castButton(sp, ref) : h("span"),
        h("button", { type: "button", class: "icon", "aria-label": `Remove ${sp.name}`, "data-help": `Remove ${sp.name}.`,
          onclick: () => { state.spells.splice(i, 1); markDirty(); renderSpellList(); } }, "×"),
      ))));
  }
}

// Prepared state cycles: not prepared → prepared → always prepared (from a
// feature such as oath spells; not counted against the class limit).
function preparedDot(sp) {
  const state_ = sp.always_prepared ? "always" : sp.prepared ? "prepared" : "none";
  const titles = { none: "Not prepared", prepared: "Prepared", always: "Always prepared (doesn't count against the limit)" };
  return h("button", {
    type: "button", class: "dot" + (state_ === "always" ? " expert" : state_ === "prepared" ? " on" : ""),
    "aria-label": `${sp.name}: ${titles[state_]}`, "data-help": `${titles[state_]}. Click to cycle: not prepared → prepared → always prepared.`,
    onclick: () => {
      if (state_ === "none") { sp.prepared = true; sp.always_prepared = false; }
      else if (state_ === "prepared") { sp.prepared = true; sp.always_prepared = true; }
      else { sp.prepared = false; sp.always_prepared = false; }
      markDirty(); renderSpellList(); renderSpellcasting();
    },
  });
}

function addSpell() {
  const input = $("#spell-add");
  const name = input.value.trim();
  if (!name) return;
  const ref = refSpells.get(lc(name));
  state.spells.push({ name: ref?.name || name, class: $("#spell-add-class").value, prepared: false, always_prepared: false, notes: "" });
  input.value = "";
  markDirty(); renderSpellList();
}

// ---------------------------------------------------------------- reference drawer

const DRAWER_META = {
  spells: (r) => [["Level", r.level ? `${ordinal(r.level)}-level ${lc(r.school)}` : `${r.school} cantrip`],
    ["Casting time", r.casting_time], ["Range", r.range], ["Components", r.components], ["Duration", r.duration],
    ["Classes", (r.classes || []).join(", ")]],
  items: (r) => [["Type", r.type_name], ["Cost", r.value_cp != null ? formatCost(r.value_cp) : null],
    ["Weight", r.weight != null ? `${r.weight} lb` : null],
    ["Damage", r.damage ? `${r.damage} ${r.damage_type || ""}${r.damage_versatile ? ` (versatile ${r.damage_versatile})` : ""}` : null],
    ["Properties", (r.properties || []).map((p) => PROPERTY_NAMES[p] || p).join(", ")], ["Range", r.range],
    ["Mastery", r.mastery], ["Armor class", r.ac], ["Strength", r.strength_req],
    ["Stealth", r.stealth_disadvantage ? "Disadvantage" : null]],
  feats: (r) => [["Category", r.category && `${r.category} feat${r.repeatable ? " (repeatable)" : ""}`],
    ["Prerequisite", r.prerequisite], ["Ability", r.ability_text]],
  optional_features: (r) => [["Type", r.kind], ["Prerequisite", r.prerequisite]],
  species: (r) => [["Creature type", r.creature_type], ["Size", r.size.split("/").map((s) => SIZES[s] || s).join(" or ")],
    ["Speed", r.speed && `${r.speed} ft`], ["Darkvision", r.darkvision && `${r.darkvision} ft`]],
  backgrounds: (r) => [["Ability scores", (r.abilities || []).map((a) => ABILITY_NAMES[a]).join(", ")],
    ["Origin feat", r.feat], ["Skills", (r.skills || []).join(", ")], ["Tools", (r.tools || []).join(", ")]],
  classes: (r) => [["Hit die", r.hit_die && `d${r.hit_die}`], ["Saving throws", (r.saves || []).map((s) => ABILITY_NAMES[s]).join(", ")],
    ["Armor training", (r.armor || []).join(", ")], ["Weapons", (r.weapons || []).join(", ")]],
  skills: (r) => [["Ability", ABILITY_NAMES[r.ability]]],
};
const KIND_LABELS = { spells: "Spell", items: "Item", feats: "Feat", optional_features: "Class option", species: "Species",
  classes: "Class", skills: "Skill", backgrounds: "Background", conditions: "Condition", weapon_masteries: "Weapon mastery", languages: "Language" };

function formatCost(cp) {
  if (cp >= 100 && cp % 100 === 0) return `${cp / 100} gp`;
  if (cp >= 10 && cp % 10 === 0) return `${cp / 10} sp`;
  return `${cp} cp`;
}

async function openRef(kind, name) {
  if (!name) return;
  const drawer = $("#drawer");
  $("#drawer-kind").textContent = KIND_LABELS[kind] || kind;
  $("#drawer-title").textContent = name;
  $("#drawer-meta").replaceChildren();
  $("#drawer-body").innerHTML = "<p class=\"empty-note\">Loading…</p>";
  drawer.hidden = false;
  const row = await fetchRef(kind, name);
  if (!row) {
    $("#drawer-body").innerHTML = "<p class=\"empty-note\">Not in the rules reference.</p>";
    return;
  }
  $("#drawer-title").textContent = row.name;
  const meta = (DRAWER_META[kind]?.(row) || []).filter(([, v]) => v != null && v !== "");
  if (row.source) meta.push(["Source", row.source]);
  $("#drawer-meta").replaceChildren(...meta.map(([k, v]) => h("div", {}, h("b", {}, k + ": "), String(v))));
  let text = row.text;
  if (kind === "classes") text = "Class and subclass features are listed on the Features page, and the ones you use in play on the Combat page.";
  $("#drawer-body").innerHTML = `<div class="rules">${rulesHTML(text)}</div>`;
}

// ---------------------------------------------------------------- rests

// Long rest (SRD 5.2.1): all HP, all spent Hit Dice, spell slots, one exhaustion level.
function longRest(extra = []) {
  state.current_hp = state.max_hp;
  state.temp_hp = 0;
  state.death_successes = 0;
  state.death_failures = 0;
  state.spell_slots = {};
  state.hit_dice_used = {};
  state.resources.forEach((r) => { if (r.reset !== "none") r.used = 0; });
  if (state.exhaustion > 0) state.exhaustion -= 1;
  state.effects = [];
  state.casts = [];
  state.combat_round = 0;
  state.long_rests = (state.long_rests || 0) + 1;
  markDirty(); renderAll();
  toast("Long rest: HP, Hit Dice, spell slots and resources restored" + (state.exhaustion ? "; one exhaustion level removed" : "") + (extra.length ? `; ${extra.join("; ")}.` : "."));
}

function shortRest(extra = []) {
  state.resources.forEach((r) => {
    if (r.reset === "short") r.used = 0;
    else if (r.reset === "short-one" && r.used > 0) r.used -= 1; // e.g. Channel Divinity
  });
  delete state.spell_slots[0];
  // An hour passes: only effects with more than 600 rounds left (Mage Armor) survive.
  state.effects = state.effects.filter((x) => x.rounds_left > 600).map((x) => ({ ...x, rounds_left: x.rounds_left - 600 }));
  state.combat_round = 0;
  markDirty(); renderAll();
  toast(`Short rest done: short-rest uses and pact slots are back${extra.length ? `; ${extra.join("; ")}` : ""}.`);
}

// ---------------------------------------------------------------- rests

// ---------------------------------------------------------------- rest rules

// Limited uses that come from features, per the SRD 5.2.1: how many you get
// at your level and when they come back. Rests follow them, and the
// Resources page offers to add missing ones or fix a wrong maximum or reset.
// reset: "long" (all on a long rest), "short" (all on a short or long rest),
// "short-one" (one on a short rest, all on a long rest).
const steps = (lvl, table) => table.reduce((v, [at, n]) => (lvl >= at ? n : v), 0);
const modMin1 = (ab) => () => Math.max(1, abilityMod(ab));
const REST_RULES = [
  // Classes
  { feature: "Rage", cls: "Barbarian", max: (l) => steps(l, [[1, 2], [3, 3], [6, 4], [12, 5], [17, 6]]), reset: "short-one" },
  { feature: "Bardic Inspiration", cls: "Bard", max: modMin1("cha"), reset: (l) => (l >= 5 ? "short" : "long"), note: (l) => (l >= 5 ? "Font of Inspiration (Bard 5): all back on a short rest too." : "") },
  { feature: "Channel Divinity", cls: "Cleric", max: (l) => steps(l, [[2, 2], [6, 3], [18, 4]]), reset: "short-one" },
  { feature: "Divine Intervention", cls: "Cleric", max: () => 1, reset: "long" },
  { feature: "Wild Shape", cls: "Druid", max: (l) => steps(l, [[2, 2], [6, 3], [17, 4]]), reset: "short-one" },
  { feature: "Second Wind", cls: "Fighter", max: (l) => steps(l, [[1, 2], [4, 3], [10, 4]]), reset: "short-one" },
  { feature: "Action Surge", cls: "Fighter", max: (l) => steps(l, [[2, 1], [17, 2]]), reset: "short" },
  { feature: "Indomitable", cls: "Fighter", max: (l) => steps(l, [[9, 1], [13, 2], [17, 3]]), reset: "long" },
  { feature: "Monk's Focus", cls: "Monk", name: "Focus Points", max: (l) => l, reset: "short" },
  { feature: "Uncanny Metabolism", cls: "Monk", max: () => 1, reset: "long" },
  { feature: "Lay on Hands", cls: "Paladin", name: "Lay on Hands (HP pool)", max: (l) => 5 * l, reset: "long" },
  { feature: "Paladin's Smite", cls: "Paladin", name: "Free Divine Smite", max: () => 1, reset: "long" },
  { feature: "Faithful Steed", cls: "Paladin", name: "Free Find Steed", max: () => 1, reset: "long" },
  { feature: "Channel Divinity", cls: "Paladin", max: (l) => steps(l, [[3, 2], [11, 3]]), reset: "short-one" },
  { feature: "Favored Enemy", cls: "Ranger", name: "Free Hunter's Mark", max: (l) => steps(l, [[1, 2], [5, 3], [9, 4], [13, 5], [17, 6]]), reset: "long" },
  { feature: "Tireless", cls: "Ranger", max: modMin1("wis"), reset: "long" },
  { feature: "Nature's Veil", cls: "Ranger", max: modMin1("wis"), reset: "long" },
  { feature: "Stroke of Luck", cls: "Rogue", max: () => 1, reset: "short" },
  { feature: "Innate Sorcery", cls: "Sorcerer", max: () => 2, reset: "long" },
  { feature: "Font of Magic", cls: "Sorcerer", name: "Sorcery Points", max: (l) => l, reset: "long" },
  { feature: "Sorcerous Restoration", cls: "Sorcerer", max: () => 1, reset: "long", special: "Regain Sorcery Points on a short rest (in the Rest dialog)." },
  { feature: "Magical Cunning", cls: "Warlock", max: () => 1, reset: "long" },
  { feature: "Arcane Recovery", cls: "Wizard", max: () => 1, reset: "long", special: "Recover spell slots on a short rest (in the Rest dialog)." },
  // Species
  { feature: "Breath Weapon", max: () => profBonus(), reset: "long" },
  { feature: "Stonecunning", max: () => profBonus(), reset: "long" },
  { feature: "Giant Ancestry", max: () => profBonus(), reset: "long" },
  { feature: "Adrenaline Rush", max: () => profBonus(), reset: "short" },
  // Feats
  { feature: "Boon of Fate", max: () => 1, reset: "short" },
];

const RESET_TEXT = { long: "all back on a long rest", short: "all back on a short or long rest", "short-one": "one back on a short rest, all on a long rest", none: "doesn't recharge" };
const hasFeature = (name) => allFeatures().some((f) => lc(f.name) === lc(name) || lc(f.name).startsWith(lc(name) + " ("));

// The uses your features give you now: [{ name, max, reset, from, note, special }].
function expectedUses() {
  const out = [];
  for (const r of REST_RULES) {
    const lvl = r.cls ? classLevel(r.cls) : totalLevel();
    if (r.cls && !lvl) continue;
    if (!hasFeature(r.feature)) continue;
    const max = r.max(lvl);
    if (!max) continue;
    const name = r.name || r.feature;
    if (out.some((x) => x.name === name)) continue; // Channel Divinity from two classes: the first wins
    out.push({ name, max, reset: typeof r.reset === "function" ? r.reset(lvl) : r.reset, from: r.cls ? `${r.cls} ${lvl}` : r.feature, note: r.note?.(lvl) || "", special: r.special || "" });
  }
  // Free casts written in a spell's notes: "1 free cast per long rest".
  for (const sp of state.spells) {
    const m = String(sp.notes || "").match(/\b(\d+|one|a) free casts? per (long|short) rest/i);
    if (!m) continue;
    const name = `Free ${sp.name}`;
    if (out.some((x) => lc(x.name) === lc(name))) continue;
    out.push({ name, max: /^\d+$/.test(m[1]) ? Number(m[1]) : 1, reset: lc(m[2]) === "short" ? "short" : "long", from: `${sp.name}'s notes`, note: "", special: "" });
  }
  return out;
}

// Each expected use next to what's tracked: missing, wrong max, wrong reset.
function useChecks() {
  return expectedUses().map((e) => {
    const r = state.resources.find((x) => lc(x.name) === lc(e.name)) || resourceFor(e.name);
    const issues = [];
    if (r && r.max !== e.max) issues.push(`max ${r.max} → ${e.max}`);
    if (r && r.reset !== e.reset) issues.push(`recharge: ${RESET_TEXT[r.reset] || r.reset} → ${RESET_TEXT[e.reset]}`);
    return { ...e, res: r, status: !r ? "missing" : issues.length ? "wrong" : "ok", issues };
  });
}

function applyUseCheck(c) {
  if (c.status === "missing") state.resources.push({ name: c.name, max: c.max, used: 0, reset: c.reset });
  else if (c.status === "wrong") { c.res.max = c.max; c.res.used = Math.min(c.res.used, c.max); c.res.reset = c.reset; }
}

function renderUseChecks() {
  const box = $("#use-checks");
  if (!box) return;
  const checks = useChecks();
  const todo = checks.filter((c) => c.status !== "ok");
  const sync = () => { markDirty(); renderResources(); renderActions(); };
  box.replaceChildren(...[
    h("div", { class: "section-head" },
      h("h2", {}, explain(h("span", {}, "From your features"), "Limited uses your class, species and feats give you at your level, by the SRD 5.2.1, and when they come back. Rests use the recharge rule of each tracked use.")),
      todo.length > 1 ? h("button", { type: "button", class: "small primary", onclick: () => { todo.forEach(applyUseCheck); labelEdit("Fixed uses from features"); sync(); toast(`Updated ${todo.length} uses from your features.`); },
        "data-help": "Add every missing use and fix every wrong maximum or recharge below." }, `Fix all (${todo.length})`) : null),
    checks.length ? h("div", { class: "use-checks" }, checks.map((c) => h("div", { class: `use-check ${c.status}` },
      explain(h("span", { class: "uc-name" }, c.name), `${c.name}: from ${c.from}.${c.note ? ` ${c.note}` : ""}${c.special ? ` ${c.special}` : ""}`),
      explain(h("span", { class: "uc-rule" }, `${c.max} · ${RESET_TEXT[c.reset]}`), "What the rules give you now. It changes as you level up (or with your proficiency bonus or ability modifier)."),
      c.status === "ok" ? explain(h("span", { class: "uc-ok" }, "✓ tracked"), `Tracked as "${c.res.name}" with the right maximum and recharge.`)
        : explain(h("span", { class: "uc-issue" }, c.status === "missing" ? "not tracked" : c.issues.join("; ")), c.status === "missing" ? "No resource tracks this yet." : `"${c.res.name}" doesn't match the rules: ${c.issues.join("; ")}.`),
      c.status === "ok" ? h("span") : h("button", { type: "button", class: "small", onclick: () => { applyUseCheck(c); sync(); },
        "data-help": c.status === "missing" ? `Track ${c.name}: ${c.max}, ${RESET_TEXT[c.reset]}.` : `Set "${c.res.name}" to ${c.max}, ${RESET_TEXT[c.reset]}.` }, c.status === "missing" ? "Add" : "Fix"))))
      : h("p", { class: "empty-note" }, "None of your features have limited uses."),
  ].filter(Boolean));
}

// Feature-specific things a rest does or lets you do, beyond tracked uses.
// Returns [{ label, text, control?, apply? }]; apply runs when the rest is taken.
function restFeatureEvents(kind, view) {
  const out = [];
  const spentSlots = () => spellSlots().slots.map((n, i) => ({ lvl: i + 1, spent: Math.min(state.spell_slots[i + 1] || 0, n) })).filter((x) => x.spent > 0);
  if (kind === "short") {
    // Wizard: Arcane Recovery. Slots worth up to half your Wizard level (rounded up), none 6th+, once per long rest.
    const wiz = classLevel("Wizard");
    const ar = resourceFor("Arcane Recovery");
    if (wiz && hasFeature("Arcane Recovery") && ar && ar.used >= ar.max) {
      out.push({ label: "Arcane Recovery", text: "Already used since your last long rest." });
    } else if (wiz && hasFeature("Arcane Recovery")) {
      const budget = Math.ceil(wiz / 2);
      view.arcane ||= {};
      const used = Object.entries(view.arcane).reduce((t, [l, n]) => t + Number(l) * n, 0);
      out.push({ label: "Arcane Recovery", text: `Recover spent slots totalling up to ${budget} level${budget > 1 ? "s" : ""} (none 6th or higher). Once per long rest.`,
        control: spentSlots().filter((x) => x.lvl <= 5).length
          ? h("div", { class: "rest-pick" }, spentSlots().filter((x) => x.lvl <= 5).map((x) => {
            const n = view.arcane[x.lvl] || 0;
            return h("span", { class: "rest-pick-row" }, `${ordinal(x.lvl)}: ${n}/${x.spent}`,
              h("button", { type: "button", class: "small", disabled: !n || undefined, "data-help": `Recover one fewer ${ordinal(x.lvl)}-level slot.`, onclick: () => { view.arcane[x.lvl] = n - 1; renderRest(); } }, "−"),
              h("button", { type: "button", class: "small", disabled: n >= x.spent || used + x.lvl > budget || undefined, "data-help": `Recover one more ${ordinal(x.lvl)}-level slot (${x.lvl} of your ${budget}).`, onclick: () => { view.arcane[x.lvl] = n + 1; renderRest(); } }, "+"));
          }), h("span", { class: "muted" }, ` ${used} of ${budget} used`))
          : h("span", { class: "muted" }, "No spent slots to recover."),
        apply: () => {
          const total = Object.values(view.arcane).reduce((a, b) => a + b, 0);
          if (!total) return null;
          for (const [l, n] of Object.entries(view.arcane)) state.spell_slots[l] = Math.max(0, (state.spell_slots[l] || 0) - n);
          if (ar) ar.used = Math.min(ar.max, ar.used + 1);
          return `Arcane Recovery: ${total} slot${total > 1 ? "s" : ""} back`;
        } });
    }
    // Sorcerer 5: Sorcerous Restoration, up to half your Sorcerer level (rounded down), once per long rest.
    const sorc = classLevel("Sorcerer");
    const sr = resourceFor("Sorcerous Restoration");
    const sp = resourceFor("Sorcery Points");
    if (sorc >= 5 && sr && sr.used >= sr.max) {
      out.push({ label: "Sorcerous Restoration", text: "Already used since your last long rest." });
    } else if (sorc >= 5 && sp && sp.used > 0) {
      const back = Math.min(sp.used, Math.floor(sorc / 2));
      view.sorcerous ??= true;
      out.push({ label: "Sorcerous Restoration", text: `Regain ${back} Sorcery Point${back > 1 ? "s" : ""} (up to half your Sorcerer level). Once per long rest.`,
        control: h("label", { class: "rest-toggle", "data-help": "Use it on this rest." }, h("input", { type: "checkbox", checked: view.sorcerous, onchange: (e) => { view.sorcerous = e.target.checked; } }), " use it"),
        apply: () => { if (!view.sorcerous) return null; sp.used -= back; if (sr) sr.used = Math.min(sr.max, sr.used + 1); return `Sorcerous Restoration: +${back} Sorcery Points`; } });
    }
    // Ranger 10: Tireless also eases exhaustion on a short rest.
    if (classLevel("Ranger") >= 10 && hasFeature("Tireless") && state.exhaustion > 0) {
      out.push({ label: "Tireless", text: `Exhaustion ${state.exhaustion} → ${state.exhaustion - 1}.`, apply: () => { state.exhaustion -= 1; return "Tireless: one exhaustion level removed"; } });
    }
  } else {
    // Human: Resourceful gives Heroic Inspiration on every long rest.
    if (hasFeature("Resourceful")) {
      out.push({ label: "Resourceful", text: state.inspiration ? "Heroic Inspiration (you already have it)." : "You gain Heroic Inspiration.", apply: () => { if (state.inspiration) return null; state.inspiration = true; return "Resourceful: Heroic Inspiration"; } });
    }
  }
  // "Whenever you finish a Long Rest, you can..." choices from your features.
  const word = kind === "long" ? "Long" : "Short";
  // Features handled above never show up again as generic reminders.
  const seen = new Set([...out.map((x) => x.label), "Arcane Recovery", "Sorcerous Restoration", "Tireless", "Resourceful"]);
  for (const f of allFeatures()) {
    if (seen.has(f.name)) continue;
    const m = String(f.text || "").match(new RegExp(`(?:Whenever|When|As) you finish a ${word} Rest, you can ([^.]+)\\.`)) ||
      (kind === "long" ? null : String(f.text || "").match(/(?:Whenever|When|As) you finish a Short or Long Rest, you can ([^.]+)\./));
    if (m) { seen.add(f.name); out.push({ label: f.name, text: `You can ${m[1]}.`, reminder: true }); }
  }
  return out;
}

// The Rest dialog: what a short or long rest gives back, before you take it.
// A short rest is where Hit Dice are spent; Cancel gives back any spent here.
let restView = null; // { kind, snapshot, log }

function openRest(kind) {
  let dlg = $("#rest-dialog");
  if (!dlg) {
    dlg = h("dialog", { id: "rest-dialog", class: "odds-dialog rest-dialog", "aria-label": "Rest" });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) cancelRest(); });
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); cancelRest(); });
    dlg.addEventListener("close", () => { hideTip(); document.body.append($("#tip")); });
    document.body.append(dlg);
  }
  restView = { kind, log: [], features: {}, prepare: kind === "long" && prepCasters().some((c) => c.rule.onRest && c.rule.any), snapshot: { current_hp: state.current_hp, hit_dice_used: { ...state.hit_dice_used } } };
  renderRest();
  if (!dlg.open) { dlg.showModal(); dlg.append($("#tip")); }
}

function cancelRest() {
  if (restView?.log.length) {
    state.current_hp = restView.snapshot.current_hp;
    state.hit_dice_used = restView.snapshot.hit_dice_used;
    markDirty(); fillFields(); renderHPBar(); renderHitDice();
    toast("Rest cancelled: the Hit Dice spent in it are back.");
  }
  restView = null;
  $("#rest-dialog")?.close();
}

function finishRest() {
  const kind = restView.kind;
  const done = restFeatureEvents(kind, restView.features).map((e) => e.apply?.()).filter(Boolean);
  const prepare = kind === "long" && restView.prepare;
  restView = null;
  $("#rest-dialog").close();
  labelEdit(kind === "long" ? "Long rest" : "Short rest");
  kind === "long" ? longRest(done) : shortRest(done);
  if (prepare) openPrepare(true);
}

// What each kind of rest restores, from the sheet as it is now.
function restGains(kind) {
  const out = [];
  const max = state.max_hp || 0, cur = state.current_hp || 0;
  const pools = hitDicePools();
  const { slots, pact } = spellSlots();
  const slotsSpent = slots.reduce((n, c, i) => n + Math.min(state.spell_slots[i + 1] || 0, c), 0);
  const pactSpent = pact ? Math.min(state.spell_slots[0] || 0, pact.count) : 0;
  const ending = kind === "long" ? state.effects.map((x) => x.name) : state.effects.filter((x) => !(x.rounds_left > 600)).map((x) => x.name);
  if (kind === "long") {
    out.push(["Hit points", cur < max ? `${cur} → ${max} (+${max - cur})` : "already full"]);
    if (state.temp_hp) out.push(["Temporary HP", `${state.temp_hp} → 0`]);
    const hdSpent = pools.reduce((n, p) => n + p.used, 0);
    out.push(["Hit Dice", hdSpent ? `all back (+${hdSpent})` : "none spent"]);
    out.push(["Spell slots", slotsSpent + pactSpent ? `all back (+${slotsSpent + pactSpent})` : "none spent"]);
    const res = state.resources.filter((r) => r.used > 0 && r.reset !== "none");
    out.push(["Limited uses", res.length ? res.map((r) => `${r.name.replace(/ \(.*\)$/, "")} +${r.used}`).join(", ") : "none spent"]);
    if (state.exhaustion) out.push(["Exhaustion", `level ${state.exhaustion} → ${state.exhaustion - 1}`]);
    if (state.death_successes || state.death_failures) out.push(["Death saves", "reset"]);
    if (state.casts.length) out.push(["Cast log", `cleared (${state.casts.length})`]);
  } else {
    const res = state.resources.filter((r) => r.used > 0 && (r.reset === "short" || r.reset === "short-one"));
    out.push(["Limited uses", res.length ? res.map((r) => `${r.name.replace(/ \(.*\)$/, "")} +${r.reset === "short" ? r.used : 1}`).join(", ") : "nothing short-rest is spent"]);
    if (pact) out.push(["Pact slots", pactSpent ? `all back (+${pactSpent})` : "none spent"]);
    if (slotsSpent) out.push(["Spell slots", `${slotsSpent} spent stay spent until a long rest`]);
    out.push(["Hit points", cur < max ? `${cur} / ${max}: spend Hit Dice below to heal` : "already full"]);
  }
  out.push(["Effects", ending.length ? `${ending.join(", ")} end${ending.length === 1 ? "s" : ""}${kind === "short" && state.effects.length > ending.length ? `; ${state.effects.filter((x) => !ending.includes(x.name)).map((x) => x.name).join(", ")} lasts` : ""}` : "none active"]);
  return out;
}

function renderRest() {
  const dlg = $("#rest-dialog");
  if (!dlg || !restView) return;
  const kind = restView.kind;
  const long = kind === "long";
  const pools = hitDicePools();
  const con = abilityMod("con");
  const hdRows = long ? [] : pools.map((p) => {
    const left = p.total - p.used;
    const own = h("input", { type: "number", min: "1", max: String(p.die), placeholder: `1–${p.die}`, "aria-label": `Your d${p.die} roll`,
      "data-help": `Rolled a real d${p.die}? Type what it shows, then Use (Enter).` });
    const use = (rolled) => {
      if (state.current_hp >= state.max_hp) { toast("You're already at full HP."); return; }
      restView.log.push(spendHitDie(p.die, rolled, { quiet: true }));
      renderRest();
    };
    own.addEventListener("keydown", (e) => { if (e.key === "Enter") { const v = parseInt(own.value, 10); if (v >= 1 && v <= p.die) use(v); } });
    return h("div", { class: "rest-hd" },
      explain(h("span", {}, h("b", {}, `d${p.die}`), ` ${left} of ${p.total} left`), () => hitDiceCalc(p)),
      h("button", { type: "button", class: "small primary", disabled: !left || undefined, onclick: () => use(null),
        "data-help": `Roll d${p.die} ${signed(con)} and heal that much (average ${oneDp((p.die + 1) / 2 + con)}).` }, "Roll one"),
      own,
      h("button", { type: "button", class: "small", disabled: !left || undefined, "data-help": "Spend one with the number you rolled.",
        onclick: () => { const v = parseInt(own.value, 10); if (v >= 1 && v <= p.die) use(v); else own.focus(); } }, "Use"));
  });
  const max = state.max_hp || 0, cur = state.current_hp || 0;
  dlg.replaceChildren(...[
    h("div", { class: "odds-head" },
      h("h2", {}, long ? "Long rest (8 hours)" : "Short rest (1 hour)"),
      h("button", { type: "button", class: "icon", "aria-label": "Cancel", "data-help": "Cancel (Esc): nothing changes, and Hit Dice spent here come back.", onclick: cancelRest }, "×")),
    h("div", { class: "target-pick", role: "radiogroup", "aria-label": "Kind of rest" },
      [["short", "Short rest"], ["long", "Long rest"]].map(([k, label]) => h("button", { type: "button", role: "radio", class: "target-opt" + (kind === k ? " on" : ""),
        "aria-checked": String(kind === k), "data-help": k === "long" ? "8 hours, at most one per day: everything comes back." : "1 hour: spend Hit Dice, and short-rest uses come back.",
        onclick: () => { restView.kind = k; renderRest(); } }, label))),
    h("p", { class: "muted" }, long
      ? "Sleep or light activity for 8 hours. It's interrupted by an hour of walking, fighting or casting; you can only benefit from one long rest a day, and you need at least 1 HP to start one."
      : "An hour of light activity: eating, reading, tending wounds. You can take more than one a day."),
    h("h3", {}, "What comes back"),
    h("table", { class: "rest-gains" }, h("tbody", {}, restGains(kind).map(([k, v]) => h("tr", {}, h("th", {}, k), h("td", {}, v))))),
    ...(() => {
      const ev = restFeatureEvents(kind, restView.features);
      if (!ev.length) return [];
      return [h("h3", {}, explain(h("span", {}, "Class, species & feats"), "What your own features do on this rest, and choices they let you make.")),
        h("div", { class: "rest-features" }, ev.map((e) => h("div", { class: "rest-feature" + (e.reminder ? " reminder" : "") },
          explain(h("b", {}, e.label), e.reminder ? `${e.label}: a choice you can make on this rest. The sheet doesn't track it; change it on the relevant page.` : `${e.label}: applied when you finish the rest.`),
          h("span", {}, e.text), e.control || null)))];
    })(),
    long ? null : h("h3", {}, explain(h("span", {}, `Spend Hit Dice · HP ${cur} / ${max}`), "Spend any number, one at a time: each heals its roll + your Constitution modifier (at least 0).")),
    long ? null : (hdRows.length ? h("div", { class: "rest-hds" }, hdRows) : h("p", { class: "empty-note" }, "No Hit Dice: add a class first.")),
    restView.log.length ? h("ul", { class: "rest-log" }, restView.log.map((m) => h("li", {}, m))) : null,
    long && prepCasters().some((c) => c.rule.onRest) ? h("label", { class: "rest-prepare", "data-help": "After the rest, open the list of spells you can prepare: what you have, how often you've cast each, and what you could swap in." },
      h("input", { type: "checkbox", ...(restView.prepare ? { checked: "" } : {}), onchange: (e) => { restView.prepare = e.target.checked; } }),
      ` Change prepared spells afterwards (${prepCasters().filter((c) => c.rule.onRest).map((c) => `${c.class}: ${c.rule.short}`).join("; ")})`) : null,
    h("div", { class: "rest-actions" },
      h("button", { type: "button", class: "primary", onclick: finishRest, "data-help": long ? "Take the long rest: everything above comes back." : "End the short rest: the uses above come back." }, long ? "Take long rest" : "Finish short rest"),
      h("button", { type: "button", onclick: cancelRest, "data-help": "Close without resting. Hit Dice spent here come back." }, "Cancel")),
    $("#tip"),
  ].filter(Boolean));
}

// ---------------------------------------------------------------- save

function download(filename, type, text) {
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: filename });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

const fileBase = () => (state.name || "character").replace(/[\\/:*?"<>|]+/g, "_");

// "2026-12-06 15:04:05" in local time.
function localNow() {
  const d = new Date(), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// A sheet's file name: "mira-thornfield.html".
const sheetFilename = (name) => `${lc(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "character"}.html`;

const clock = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

// This page with the character, its rules data and its history embedded:
// what Save writes. JSON escapes "<", so nothing in it can close the
// <script> it sits in.
function standalonePage(history = HISTORY) {
  const embed = (page, id, value) => {
    const json = JSON.stringify(value ?? null).replace(/</g, "\\u003c");
    // "</" + "script>": written whole, it would end this script once inlined.
    return page.replace(new RegExp(`(<script id="${id}" type="application/json">)[\\s\\S]*?(${"</" + "script>"})`), (_, open, close) => open + json + close);
  };
  let page = embed(PRISTINE, "character-data", state);
  page = embed(page, "rules-data", RULES);
  page = embed(page, "history-data", History.toFile(history));
  return page.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHTML(state.name || "Character")} — Tome</title>`);
}

// Browsers without file access (Firefox, Safari): download a new copy.
function saveStandalone(history = nextHistory()) {
  download(sheetFilename(state.name), "text/html", standalonePage(history));
  committed(history);
  markClean(`Downloaded ${clock()}`);
  toast("This browser can't write to the file directly, so a new copy went to your downloads. Chrome, Edge and Brave save in place.", 7000);
}

// ---- the standalone file saves itself in place (File System Access API).
// The file handle is remembered per character in IndexedDB, so after the
// first Save (which asks which file to write) saves are silent.
let fileHandle;
const fileKey = () => `sheet-${state.id}`;

function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("tome", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("files");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      try {
        const tx = open.result.transaction("files", mode);
        const req = fn(tx.objectStore("files"));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
      } catch (err) { reject(err); }
    };
  });
}
const rememberedFile = () => idb("readonly", (st) => st.get(fileKey())).catch(() => null);
const rememberFile = (handle) => idb("readwrite", (st) => st.put(handle, fileKey())).catch(() => null);

function setSaveTarget(text, help) {
  const el = $("#save-target");
  if (!el) return;
  el.textContent = text;
  el.hidden = !text;
  el.dataset.help = help || text;
}

// The history with this save in it (labelled with what happened, if
// anything did: "Long rest"), and making it the history once written.
let pendingLabel = "";
function nextHistory() {
  pendingLabel = saveLabel;
  return History.record(HISTORY, state, saveLabel, new Date(), BEFORE);
}
function committed(history) {
  HISTORY = history;
  if (saveLabel === pendingLabel) saveLabel = "";
}

async function saveToFile({ auto = false } = {}) {
  if (!window.showSaveFilePicker) { if (!auto) { state.updated_at = localNow(); saveStandalone(); } return; }
  if (saving) return;
  saving = true;
  try {
    if (fileHandle === undefined) fileHandle = await rememberedFile();
    if (!fileHandle) {
      if (auto) return;
      fileHandle = await window.showSaveFilePicker({
        suggestedName: sheetFilename(state.name), startIn: "documents", id: "tome",
        types: [{ description: "Tome character sheet", accept: { "text/html": [".html"] } }],
      });
      await rememberFile(fileHandle);
    }
    let perm = await fileHandle.queryPermission({ mode: "readwrite" });
    if (perm !== "granted") {
      if (auto) { setSaveTarget(`Click Save to keep saving to ${fileHandle.name}`, "The browser asks once per visit before this page may write to its file. Click Save (or Ctrl+S) and allow it; autosave takes over after that."); return; }
      perm = await fileHandle.requestPermission({ mode: "readwrite" });
      if (perm !== "granted") throw new Error("the browser didn't allow writing to the file");
    }
    const gen = editGen;
    state.updated_at = localNow();
    const history = nextHistory();
    const out = await fileHandle.createWritable();
    await out.write(standalonePage(history));
    await out.close();
    committed(history);
    if (editGen === gen) markClean(`Saved ${clock()}`);
    setSaveTarget(`→ ${fileHandle.name}`, `Saved in place to ${fileHandle.name}${autosaveWanted() ? ", automatically after each change" : ""}.`);
  } catch (err) {
    if (err.name === "AbortError") return; // picker cancelled
    toast(`Couldn't save to the file: ${err.message}. Downloading a copy instead.`, 8000);
    saveStandalone();
  } finally {
    saving = false;
    if (dirty && !auto) scheduleAutosave();
  }
}

function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  if (!autosaveWanted() || typeof state === "undefined" || !state) return;
  autosaveTimer = setTimeout(() => { if (dirty) save({ auto: true }); }, AUTOSAVE_MS);
}

// Save writes the page into its own file. Autosave saves without
// re-rendering, so whatever you're typing in isn't disturbed.
function save({ auto = false } = {}) {
  return saveToFile({ auto });
}


// ---------------------------------------------------------------- what if
// Run compute() against a scratch copy of the character, changed by
// change(copy). Nothing is saved or drawn; the real character is back
// before this returns, even if compute throws.
function hypothetically(change, compute) {
  const real = state;
  state = JSON.parse(JSON.stringify({ ...real, portrait: "" }));
  try {
    change(state);
    return compute();
  } finally {
    state = real;
  }
}

// ---------------------------------------------------------------- undo & history
// Undo works on whole-sheet snapshots. Edits less than UNDO_BURST_MS apart
// (typing, a run of clicks) are one step; a labelled action ("Long rest")
// is always its own step, and its label goes with the next save so the
// History panel can show it.
const UNDO_MAX = 100, UNDO_BURST_MS = 1000;
const undoStack = [], redoStack = [];
let undoBase = null, lastEditAt = 0, nextLabel = "", saveLabel = "", applyingUndo = false;

const snapState = (label = "") => ({ json: JSON.stringify(state, (k, v) => (k === "portrait" ? undefined : v)), portrait: state.portrait, label });

// Call before an action's markDirty() to make it its own undo step with a name.
function labelEdit(label) { nextLabel = label; }

function recordUndo() {
  if (applyingUndo || !undoBase) return;
  const now = Date.now(), label = nextLabel;
  nextLabel = "";
  if (label) saveLabel = label;
  if (label || now - lastEditAt > UNDO_BURST_MS) {
    undoStack.push(undoBase);
    if (undoStack.length > UNDO_MAX) undoStack.shift();
    redoStack.length = 0;
    undoBase = snapState(label);
  } else undoBase = snapState(undoBase.label);
  lastEditAt = label ? 0 : now; // the edit after a labelled action starts a new step
  updateUndoButtons();
}

// Swap in a whole character. record: make it an undo step (a restore);
// otherwise it's undo/redo moving along the stack.
function replaceState(next, record) {
  const prev = state;
  state = next;
  state.id = prev.id;
  if (record) markDirty();
  else { applyingUndo = true; try { markDirty(); } finally { applyingUndo = false; } }
  renderAll();
  if (["classes", "species", "lineage", "background"].some((k) => JSON.stringify(prev[k]) !== JSON.stringify(state[k]))) { loadClassFeatures(); loadOriginTexts(); }
  return prev;
}

function applySnapshot(snap) {
  const next = normalize(JSON.parse(snap.json));
  next.portrait = snap.portrait;
  return replaceState(next, false);
}

function undo() {
  if (!undoStack.length) return;
  const cur = snapState(undoBase.label);
  const was = JSON.parse(cur.json);
  const prev = undoStack.pop();
  redoStack.push(cur);
  applySnapshot(prev);
  undoBase = prev; lastEditAt = 0;
  toast(`Undid ${cur.label || describeChanges(diffStates(JSON.parse(prev.json), was)) || "the last change"}. Ctrl+Shift+Z redoes it.`);
  updateUndoButtons();
}

function redo() {
  if (!redoStack.length) return;
  const before = JSON.parse(undoBase.json);
  const next = redoStack.pop();
  undoStack.push(snapState(undoBase.label));
  applySnapshot(next);
  undoBase = next; lastEditAt = 0;
  toast(`Redid ${next.label || describeChanges(diffStates(before, JSON.parse(next.json))) || "the change"}.`);
  updateUndoButtons();
}

function updateUndoButtons() {
  const u = $("#btn-undo"), r = $("#btn-redo");
  if (!u) return;
  u.disabled = !undoStack.length;
  r.disabled = !redoStack.length;
  u.dataset.help = undoStack.length ? `Undo ${undoBase?.label || "your last change"} (Ctrl+Z). ${undoStack.length} step${undoStack.length > 1 ? "s" : ""} back available in this visit; the History panel goes further back.` : "Nothing to undo yet in this visit. History has earlier saved versions.";
  r.dataset.help = redoStack.length ? "Redo what you just undid (Ctrl+Shift+Z or Ctrl+Y)." : "Nothing to redo.";
}

// What changed between two characters, as [{field, from, to, added, removed, changed}];
// the same shape History records use.
function diffStates(a, b) {
  const out = [];
  const short = (v) => { const t = String(v ?? "").replace(/\s+/g, " "); return t.length > 40 ? t.slice(0, 39) + "…" : t; };
  const keyOf = (e) => (typeof e === "string" ? e : e && (e.name || e.class || e.skill));
  for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
    if (["id", "updated_at", "portrait"].includes(k)) continue;
    const x = a?.[k], y = b?.[k];
    if (JSON.stringify(x) === JSON.stringify(y)) continue;
    if (Array.isArray(x) || Array.isArray(y)) {
      const xs = x || [], ys = y || [];
      if ([...xs, ...ys].every(keyOf)) {
        const xm = new Map(xs.map((e) => [keyOf(e), JSON.stringify(e)])), ym = new Map(ys.map((e) => [keyOf(e), JSON.stringify(e)]));
        out.push({ field: k, added: [...ym.keys()].filter((n) => !xm.has(n)), removed: [...xm.keys()].filter((n) => !ym.has(n)), changed: [...ym.keys()].filter((n) => xm.has(n) && xm.get(n) !== ym.get(n)) });
      } else out.push({ field: k, from: String(xs.length), to: String(ys.length) });
    } else if ((x && typeof x === "object") || (y && typeof y === "object")) {
      const xo = x || {}, yo = y || {};
      out.push({ field: k, changed: [...new Set([...Object.keys(xo), ...Object.keys(yo)])].filter((n) => JSON.stringify(xo[n]) !== JSON.stringify(yo[n])) });
    } else if (!(x == null || x === "") || !(y == null || y === "")) out.push({ field: k, from: short(x), to: short(y) });
  }
  return out;
}

const FIELD_LABELS = {
  current_hp: "HP", temp_hp: "Temp HP", max_hp: "Max HP", spell_slots: "Spell slots", hit_dice_used: "Hit Dice", resources: "Limited uses",
  effects: "Effects", casts: "Spells cast", combat_round: "Combat round", death_successes: "Death save successes", death_failures: "Death save failures",
  inspiration: "Heroic Inspiration", exhaustion: "Exhaustion", ability_origins: "Ability scores", classes: "Classes", items: "Inventory",
  spells: "Spells", features: "Features", proficiencies: "Proficiencies", skills: "Skills", saves: "Saving throws", ac_bonus: "AC bonus",
  initiative_bonus: "Initiative bonus", str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma",
  cp: "CP", sp: "SP", ep: "EP", gp: "GP", pp: "PP", xp: "XP",
};
const PROSE_FIELDS = new Set(["notes", "backstory", "personality", "ideals", "bonds", "flaws", "appearance"]);
const ORD = (n) => (n === "0" ? "pact" : ordinal(Number(n)));

function changeText(c) {
  const label = FIELD_LABELS[c.field] || cap(c.field.replace(/_/g, " "));
  if (PROSE_FIELDS.has(c.field)) return `${label} edited`;
  if (c.added || c.removed || (c.changed && !("from" in c))) {
    if (c.field === "spell_slots") return `${label} (${c.changed.map(ORD).join(", ")})`;
    if (c.field === "hit_dice_used") return `${label} (${c.changed.map((d) => "d" + d).join(", ")})`;
    const names = [...(c.added || []).map((n) => "+" + n), ...(c.removed || []).map((n) => "−" + n), ...(c.changed || [])];
    if (!names.length) return label;
    return `${label}: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` +${names.length - 3} more` : ""}`;
  }
  if (c.from === "true" || c.from === "false" || c.to === "true" || c.to === "false") return `${label} ${c.to === "true" ? "on" : "off"}`;
  return `${label} ${c.from || "—"} → ${c.to || "—"}`;
}

// ---------------------------------------------------------------- settings
// Preferences kept in this browser (localStorage), applied on load.
const SETTINGS = {
  scheme: { key: "tome-scheme", def: "" }, // "", "light" or "dark"
  odds: { key: "tome-odds", def: "on" },   // d20 odds bars
};
const setting = (name) => { try { return localStorage.getItem(SETTINGS[name].key) ?? SETTINGS[name].def; } catch { return SETTINGS[name].def; } };
function setSetting(name, value) {
  try { localStorage.setItem(SETTINGS[name].key, value); } catch {}
  applySettings();
}
function applySettings() {
  const scheme = setting("scheme");
  if (scheme) document.documentElement.dataset.scheme = scheme; else document.documentElement.removeAttribute("data-scheme");
  document.body.classList.toggle("hide-odds", setting("odds") === "off");
}

// A dialog in the house style; content goes in .dialog-body (the dialog
// also borrows #tip while open).
function simpleDialog(id, title) {
  let dlg = $("#" + id);
  if (!dlg) {
    dlg = h("dialog", { id, class: "odds-dialog", "aria-label": title });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", () => { hideTip(); document.body.append($("#tip")); });
    dlg.append(h("div", { class: "dialog-body" }));
    document.body.append(dlg);
  }
  const head = h("div", { class: "odds-head" }, h("h2", {}, title),
    h("button", { type: "button", class: "small", "data-help": "Close (Esc).", onclick: () => dlg.close() }, "×"));
  return { body: dlg.querySelector(".dialog-body"), head, show: () => { if (!dlg.open) { dlg.showModal(); dlg.append($("#tip")); } } };
}

function openSettings() {
  $$("dialog[open]").forEach((d) => d.close());
  const { body, head, show } = simpleDialog("settings-dialog", "Settings");
  const auto = h("input", { type: "checkbox", id: "set-autosave" });
  auto.checked = autosaveWanted();
  auto.addEventListener("change", () => { const top = $("#autosave"); top.checked = auto.checked; top.dispatchEvent(new Event("change")); });
  const scheme = setting("scheme");
  const radio = (value, text, help) => h("label", { "data-help": help },
    h("input", { type: "radio", name: "set-scheme", value, ...(scheme === value ? { checked: "" } : {}), onchange: () => setSetting("scheme", value) }), text);
  const odds = h("input", { type: "checkbox", id: "set-odds" });
  odds.checked = setting("odds") !== "off";
  odds.addEventListener("change", () => setSetting("odds", odds.checked ? "on" : "off"));
  body.replaceChildren(head,
    h("p", { class: "hint" }, "Kept in this browser, for sheet files opened from this folder."),
    h("div", { class: "settings-list" },
      h("div", { class: "setting" }, h("label", { for: "set-autosave", "data-help": "Save automatically a moment after each change." }, auto, "Autosave"),
        h("p", { class: "hint" }, "Save a moment after each change. The same as the Autosave box in the top bar.")),
      h("div", { class: "setting" }, h("span", { class: "setting-name" }, "Colours"),
        h("div", { class: "scheme-choice", role: "radiogroup", "aria-label": "Colours" },
          radio("", "Match the system", "Light or dark, following your computer's setting."),
          radio("light", "Light", "Always light."), radio("dark", "Dark", "Always dark.")),
        h("p", { class: "hint" }, "Each character's accent colour comes from their main class.")),
      h("div", { class: "setting" }, h("label", { for: "set-odds", "data-help": "Show the chance-of-success bars beside rolls." }, odds, "Odds bars"),
        h("p", { class: "hint" }, "The small bars beside rolls showing the chance of each target number. Click one for the odds popup."))),
    h("p", {}, h("button", { type: "button", class: "small", "data-help": "Every keyboard shortcut on the sheet.", onclick: openShortcuts }, "Keyboard shortcuts")));
  show();
}

const SHORTCUTS = [
  ["Anywhere on the sheet", [
    [["Ctrl", "S"], "Save"],
    [["Ctrl", "Z"], "Undo (outside text fields)"],
    [["Ctrl", "Shift", "Z"], "Redo; Ctrl+Y works too"],
    [["/"], "Search the sheet; Ctrl+K works too"],
    [["?"], "Ask a question"],
    [["Esc"], "Close a popup, panel or dialog"],
  ]],
  ["Page list", [
    [["↑", "↓"], "Previous or next page"],
  ]],
  ["Search and Ask", [
    [["↑", "↓"], "Move through search results; in Ask, recall earlier questions"],
    [["Enter"], "Open the search result, or ask"],
  ]],
  ["Fields", [
    [["Enter"], "In the HP amount: take damage"],
    [["Shift", "Enter"], "In the HP amount: heal"],
    [["Enter"], "In an add box (features, items, spells): add it"],
  ]],
];

function openShortcuts() {
  $$("dialog[open]").forEach((d) => d.close());
  if ($("#ask-panel") && !$("#ask-panel").hidden) $("#ask-panel").hidden = true;
  const { body, head, show } = simpleDialog("shortcuts-dialog", "Keyboard shortcuts");
  const keys = (ks) => ks.flatMap((k, i) => (i ? [" + ", h("kbd", {}, k)] : [h("kbd", {}, k)]));
  body.replaceChildren(head, h("dl", { class: "shortcut-list" }, SHORTCUTS.flatMap(([group, rows]) => [
    h("h3", {}, group),
    ...rows.flatMap(([ks, what]) => [h("dt", {}, ...keys(ks)), h("dd", {}, what)]),
  ])), h("p", { class: "hint" }, "On a Mac, use ⌘ for Ctrl."));
  show();
}

function describeChanges(changes, max = 3) {
  const parts = changes.map(changeText);
  return parts.length > max ? `${parts.slice(0, max).join("; ")}; and ${parts.length - max} more` : parts.join("; ");
}

const whenText = (stamp) => {
  const [d, t] = String(stamp || "").split(" ");
  const today = localNow().slice(0, 10);
  const yest = new Date(Date.now() - 864e5);
  const y = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, "0")}-${String(yest.getDate()).padStart(2, "0")}`;
  return `${d === today ? "Today" : d === y ? "Yesterday" : d} ${String(t || "").slice(0, 5)}`;
};

async function openHistory() {
  let dlg = $("#history-dialog");
  if (!dlg) {
    dlg = h("dialog", { id: "history-dialog", class: "odds-dialog history-dialog", "aria-label": "History" });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", () => { hideTip(); document.body.append($("#tip")); });
    dlg.append(h("div", { class: "history-body" }));
    document.body.append(dlg);
  }
  // Content goes in .history-body: the dialog also holds the borrowed #tip.
  const body = dlg.querySelector(".history-body");
  const head = h("div", { class: "odds-head" }, h("h2", {}, `History · ${state.name}`),
    h("button", { type: "button", class: "small", "data-help": "Close (Esc).", onclick: () => dlg.close() }, "×"));
  if (!dlg.open) { dlg.showModal(); dlg.append($("#tip")); }
  const versions = HISTORY;
  body.replaceChildren(...[head,
    h("p", { class: "hint" }, "Every save is kept here: edits a few minutes apart are one entry, and rests and restores get their own. Restoring is undoable: what you have now stays in the history. Portraits aren't kept."),
    h("p", { class: "hint" }, `This file keeps its last ${History.MAX_VERSIONS} versions.`),
    dirty ? h("p", { class: "hint warn" }, "You have unsaved changes; restoring replaces them (Undo brings them back).") : null,
    versions.length ? h("ol", { class: "history-list" }, versions.map((v, i) => h("li", { class: "history-row" },
      explain(h("span", { class: "hist-when" }, whenText(v.saved_at)), v.started_at !== v.saved_at ? `Edits saved from ${v.started_at} to ${v.saved_at}.` : `Saved ${v.saved_at}.`),
      h("span", { class: "hist-what" },
        v.label ? h("b", {}, v.label) : null,
        h("span", { class: "muted" }, v.changes.length ? describeChanges(v.changes, 4) : v.label ? "" : "No changes")),
      i === 0 && !dirty ? explain(h("span", { class: "hist-current" }, "current"), "This is what the sheet shows now.")
        : h("button", { type: "button", class: "small", "data-help": `Put the sheet back the way it was at ${whenText(v.saved_at)}. Undo (Ctrl+Z) brings back what you have now.`, onclick: () => restoreVersion(v) }, "Restore"))))
      : h("p", { class: "muted" }, "No saved versions yet. They start with the next save."),
  ].filter(Boolean));
}

async function restoreVersion(v) {
  const kept = HISTORY.find((x) => x.version === v.version);
  if (!kept) { toast("That version isn't in this file any more."); return; }
  const old = normalize({ ...JSON.parse(JSON.stringify(kept.data)), id: state.id });
  old.portrait = state.portrait;
  labelEdit(`Restored the ${whenText(v.saved_at).replace(/^Today /, "")} version${v.label ? ` (${v.label})` : ""}`);
  replaceState(old, true);
  $("#history-dialog")?.close();
  toast(`Restored the sheet as it was ${whenText(v.saved_at).replace(/^(Today|Yesterday)/, (w) => w.toLowerCase())}. Undo (Ctrl+Z) brings back what you had.`, 6000);
  save();
}

// ---------------------------------------------------------------- actions page
// Everything the character can do on a turn, with the roll each one needs,
// built from the sheet: weapons, spells, class/species/feat features (sorted
// by the action type their rules text names), checks, saves and other rolls.

const cap = (s) => String(s || "").charAt(0).toUpperCase() + String(s || "").slice(1);

// SRD 5.2.1 basic actions. `skills` are the checks the action usually calls for.
const BASIC_ACTIONS = [
  { name: "Dash", desc: "Gain extra movement equal to your Speed for the rest of the turn.", effect: () => `+${effectiveSpeed().speed} ft of movement` },
  { name: "Disengage", desc: "Your movement doesn't provoke Opportunity Attacks for the rest of the turn.", effect: () => "move away safely" },
  { name: "Dodge", desc: "Until the start of your next turn, attack rolls against you have Disadvantage if you can see the attacker, and you have Advantage on Dexterity saving throws. You lose the benefit if you're Incapacitated or your Speed is 0.", effect: () => "attacks against you at Disadvantage" },
  { name: "Help", desc: "Either help an ally with an ability check (they have Advantage on their next check with a skill or tool you're proficient in), or distract an enemy within 5 ft of you (the next attack roll an ally makes against it has Advantage).", effect: () => "give an ally Advantage" },
  { name: "Hide", skills: ["Stealth"], desc: "While Heavily Obscured or behind Three-Quarters or Total Cover, and out of any enemy's line of sight, make a Dexterity (Stealth) check against DC 15. On a success you have the Invisible condition; your check total is the DC for a Wisdom (Perception) check to find you.", effect: () => "DC 15 → Invisible" },
  { name: "Influence", skills: ["Persuasion", "Deception", "Intimidation", "Performance", "Animal Handling"], desc: "Try to change a creature's attitude: a Charisma (Deception, Intimidation, Performance or Persuasion) or Wisdom (Animal Handling) check. A hesitant creature needs DC 15 or its Intelligence score, whichever is higher.", effect: () => "DC usually 15" },
  { name: "Magic", desc: "Cast a spell with a casting time of an action, use a magic item, or use a magical feature that takes the Magic action. Your spells are listed below.", effect: () => "see Spells below" },
  { name: "Ready", desc: "Choose a trigger and an action you'll take in response. When the trigger happens before your next turn, you can take that action with your Reaction. A readied spell needs Concentration until it's released, and its slot is spent even if you never release it.", effect: () => "uses your Reaction later" },
  { name: "Search", skills: ["Perception", "Insight", "Medicine", "Survival"], desc: "Look for something that isn't obvious: a Wisdom (Insight, Medicine, Perception or Survival) check against a DC the DM sets.", effect: () => "DM sets the DC" },
  { name: "Study", skills: ["Investigation", "Arcana", "History", "Nature", "Religion"], desc: "Recall or work out information: an Intelligence (Arcana, History, Investigation, Nature or Religion) check against a DC the DM sets.", effect: () => "DM sets the DC" },
  { name: "Utilize", desc: "Use a nonmagical object that needs an action, such as pulling a lever, lighting a torch or picking a lock with Thieves' Tools.", effect: () => "use an object" },
];

// Which part of a turn a feature's rules text says it uses. The first match
// in the text wins, so "As a Bonus Action…" beats a later mention of an action.
const ECONOMY_PATTERNS = [
  ["bonus", /\b(?:as|take|use) (?:a|your|the) Bonus Action\b|\bBonus Action to\b/i],
  ["reaction", /\b(?:take|use|as) (?:a|your) Reaction\b|\bReaction to\b/i],
  ["attack", /\bwhen you take the Attack action\b|\bpart of the Attack action\b|\binstead of (?:one of )?(?:your|the) attacks?\b|\breplace one of the attacks\b/i],
  ["hit", /\b(?:when|after|once per turn when) you hit\b|\bwhen you (?:deal|roll) damage\b/i],
  ["action", /\b(?:take|as) (?:the|a|an) (?:Magic |Utilize )?action\b|\bas an action\b/i],
];

function featureEconomy(text) {
  let best = null;
  for (const [kind, re] of ECONOMY_PATTERNS) {
    const m = re.exec(text || "");
    if (m && (!best || m.index < best.index)) best = { kind, index: m.index };
  }
  return best;
}

// The sentence (or two) around where the action type is named.
function triggerText(text, index) {
  const t = String(text || "");
  const dot = t.lastIndexOf(". ", index);
  const start = Math.max(dot < 0 ? 0 : dot + 2, t.lastIndexOf("\n", index) + 1);
  const rest = t.slice(start).replace(/\s+/g, " ");
  return (rest.match(/^.{20,240}?[.!?](?=\s|$)/)?.[0] || rest.slice(0, 240)).trim();
}

// Species text is one block of "Trait. text" paragraphs; split it into traits.
function splitTraits(text, source) {
  const traits = [];
  for (const para of String(text || "").split(/\n{2,}/)) {
    const m = para.match(/^([A-Z][\w' -]{2,40})\. (.*)$/s);
    if (m) traits.push({ name: m[1], text: m[2], source });
    else if (traits.length) traits.at(-1).text += "\n\n" + para;
  }
  return traits;
}

// Every feature the character has, with its rules text.
function allFeatures() {
  const out = [];
  for (const cls of state.classes.filter((c) => c.class)) {
    for (const f of classFeatures) {
      if (f.class !== cls.class || f.level > cls.level) continue;
      if (f.subclass ? f.subclass !== cls.subclass : f.name === "Subclass Feature") continue;
      out.push({ name: f.name, text: f.text, source: `${f.subclass || f.class} ${f.level}` });
    }
  }
  const { species, lineage } = originTexts;
  if (species) out.push(...splitTraits(species.text, species.name));
  if (lineage) out.push(...splitTraits(lineage.text, lineage.name));
  for (const f of state.features) out.push({ name: f.name, text: f.text, source: f.source === "feat" || refFeats.has(lc(f.name.replace(/ \(.*\)$/, ""))) ? "feat" : f.source || "feature" });
  return out;
}

// A tracked resource for a feature or spell ("Free Healing Word", "Lay on Hands (HP pool)").
function resourceFor(name) {
  return state.resources.find((r) => r.name && (lc(r.name).includes(lc(name)) || lc(name).includes(lc(r.name.replace(/ \(.*\)$/, "")))));
}

function usesChip(name) {
  const r = resourceFor(name);
  if (!r) return null;
  const left = r.max - r.used;
  return explain(h("span", { class: "uses" + (left <= 0 ? " empty" : "") }, `${left}/${r.max} left`),
    `Tracked as "${r.name}" on the Resources page: ${left} of ${r.max} left. ${{ short: "Recharges on a short or long rest.", "short-one": "Regains one use on a short rest, all on a long rest.", long: "Recharges on a long rest." }[r.reset] || "Recharges manually."}`);
}

const SKILL_ABILITY = () => new Map(refSkills.map((s) => [s.name, s.ability]));


// Spells: which ability they're cast with, and what they roll.
function spellAbility(sp) {
  const c = casters().find((x) => x.class === sp.class);
  if (c) return { ability: c.ability, why: `${c.class} spellcasting ability` };
  const m = String(sp.notes || "").match(/\b(INT|WIS|CHA|Intelligence|Wisdom|Charisma)\b/i);
  if (m) return { ability: lc(m[1]).slice(0, 3), why: "named in the spell's notes" };
  const first = casters()[0];
  if (first) return { ability: first.ability, why: `assumed: your ${first.class} spellcasting ability (name the ability in the spell's notes to change it)` };
  const best = ["int", "wis", "cha"].sort((a, b) => abilityMod(b) - abilityMod(a))[0];
  return { ability: best, why: "assumed: your best mental ability (name the ability in the spell's notes to change it)" };
}

function spellEconomy(ref) {
  const t = lc(ref?.casting_time);
  if (t.startsWith("1 bonus action")) return "bonus";
  if (t.startsWith("1 reaction")) return "reaction";
  if (t.startsWith("1 action")) return "action";
  return "longer";
}

function spellRoll(sp) {
  const ref = refSpells.get(lc(sp.name));
  if (!ref) return null;
  const { ability, why } = spellAbility(sp);
  const m = abilityMod(ability), pb = profBonus();
  const abName = ABILITY_NAMES[ability];
  const dc = 8 + pb + m, atk = pb + m - d20Penalty();
  let dice = ref.dice;
  let diceWhy = dice ? "from the spell's description, at its base level" : null;
  if (ref.level === 0 && ref.scaling) {
    const lvl = Math.max(totalLevel(), 1);
    const step = Object.entries(ref.scaling).filter(([k]) => lvl >= Number(k)).sort((a, b) => Number(a[0]) - Number(b[0])).at(-1);
    if (step) { dice = step[1]; diceWhy = `cantrip damage at character level ${lvl} (grows at 5, 11 and 17)`; }
  }
  let roll = null, rollCalc = null;
  if (ref.attack) {
    roll = `d20 ${signed(atk)}${effectDice("attackDice")} vs AC`;
    rollCalc = { title: `${ref.name}: spell attack`, formula: `proficiency bonus + ${abName} modifier`,
      rows: [["Proficiency bonus", signed(pb)], [`${abName} modifier`, signed(m)], ...exhaustionRows(), ...effectDiceRows("attackDice")], total: signed(atk) + effectDice("attackDice"),
      notes: [`${ref.attack === "M" ? "Melee" : "Ranged"} spell attack. ${abName}: ${why}.`] };
  } else if (ref.saves?.length) {
    roll = `${ref.saves.map((x) => cap(x).slice(0, 3)).join("/")} save, DC ${dc}`;
    rollCalc = { title: `${ref.name}: saving throw`, formula: `the target rolls a ${ref.saves.map(cap).join(" or ")} save against 8 + proficiency bonus + ${abName} modifier`,
      rows: [["Base", 8], ["Proficiency bonus", signed(pb)], [`${abName} modifier`, signed(m)]], total: dc, totalLabel: "DC",
      notes: [`You don't roll; the target does. ${abName}: ${why}.`] };
  }
  let effect = null, effectCalc = null;
  if (ref.heals && dice) {
    effect = `heals ${dice}${signed(m)}`;
    effectCalc = { title: `${ref.name}: healing`, rows: [["Dice", dice], [`${abName} modifier`, signed(m)]], notes: [diceWhy, "Higher-level slots usually add dice; open the spell for details."] };
  } else if (ref.damage_types?.length && dice) {
    effect = `${dice} ${ref.damage_types.join("/")}`;
    effectCalc = { title: `${ref.name}: damage`, rows: [["Dice", dice], ["Type", ref.damage_types.join(" or ")]], notes: [diceWhy, ref.saves?.length ? "Many save spells still deal half damage on a success; check the spell." : null, ref.level > 0 ? "Higher-level slots usually add dice; open the spell for details." : null] };
  } else if (ref.summary) {
    effect = ref.summary.length > 90 ? ref.summary.slice(0, 87) + "…" : ref.summary;
    effectCalc = { title: ref.name, notes: [ref.summary,
      ref.conditions?.length ? `Can cause: ${ref.conditions.map(cap).join(", ")}.` : null,
      dice ? `Uses ${dice}; open the spell for how.` : null, "Click the name for the full spell."] };
  }
  const d20 = ref.attack ? { bonus: atk, dice: effectDice("attackDice"), attack: true } : null;
  return { ref, roll, rollCalc, effect, effectCalc, d20 };
}

function spellSummary(sp) {
  const r = spellRoll(sp);
  if (!r) return "Not in the rules reference. Click to look it up anyway.";
  const { ref } = r;
  return {
    title: ref.name,
    formula: `${ref.level ? `${ordinal(ref.level)}-level` : "cantrip"} ${lc(ref.school)}${ref.concentration ? ", concentration" : ""}${ref.ritual ? ", ritual" : ""}`,
    rows: [["Casting time", ref.casting_time.replace(/,.*/, "")], ["Range", ref.range], ["Duration", ref.duration],
      r.roll ? ["Roll", r.roll] : null, r.effect ? ["Effect", r.effect] : null].filter(Boolean),
    notes: ["Click for the full spell."],
  };
}

// Spells the character can cast right now: cantrips and prepared spells.
function castableSpells() {
  return state.spells.filter((sp) => {
    const ref = refSpells.get(lc(sp.name));
    return ref && (ref.level === 0 || sp.prepared || sp.always_prepared);
  });
}

function slotChip(sp, ref) {
  if (ref.level === 0) return explain(h("span", { class: "uses" }, "at will"), "Cantrips don't use spell slots: cast them as often as you like.");
  const left = slotsLeftFrom(ref.level);
  const free = resourceFor(sp.name);
  const out = [explain(h("span", { class: "uses" + (left ? "" : " empty") }, `${ordinal(ref.level)}+ slot · ${left} left`),
    `Uses a spell slot of ${ordinal(ref.level)} level or higher; you have ${left} such slot${left === 1 ? "" : "s"} left. A higher slot usually makes it stronger. ${ref.ritual ? "As a ritual it takes 10 minutes longer and needs no slot." : ""}`)];
  if (free) out.push(usesChip(sp.name));
  return out;
}

// One row: name | roll | effect | uses.
function actRow({ name, tag, tagHelp, desc, open, roll, rollCalc, effect, effectCalc, extra, d20 }) {
  const nameEl = open
    ? h("button", { type: "button", class: "link", onclick: open }, name)
    : h("span", {}, name);
  if (desc) explain(nameEl, desc);
  const asNode = (v, calc) => (v == null ? null : v instanceof Node || Array.isArray(v) ? v : explain(h("span", {}, v), calc || desc || String(v)));
  return h("div", { class: "act-row" },
    h("div", { class: "act-name" }, nameEl, tag ? explain(h("span", { class: "act-tag" }, tag), tagHelp || `From ${tag}.`) : null),
    h("div", { class: "act-roll" + (d20 ? " has-d20" : "") }, asNode(roll, rollCalc) ?? explain(h("span", { class: "muted" }, "no roll"), "Nothing to roll: it just happens."),
      d20 ? d20Widget({ what: name, ...d20 }) : null),
    h("div", { class: "act-effect" }, asNode(effect, effectCalc)),
    h("div", { class: "act-uses" }, extra || null));
}

function poolChip(text) {
  const pool = state.resources.map((r) => r.name.replace(/ \(.*\)$/, "")).find((n) => n && String(text || "").includes(n));
  return pool ? usesChip(pool) : null;
}

// The resource a feature spends: its own, a pool its text names, or the pool
// of a feature that lists it as an option (Sacred Weapon -> Channel Divinity).
function featurePool(name) {
  const own = resourceFor(name);
  if (own) return own;
  const f = allFeatures().find((x) => lc(x.name) === lc(name));
  const named = state.resources.find((r) => r.name && (f?.text || "").includes(r.name.replace(/ \(.*\)$/, "")));
  if (named) return named;
  const features = allFeatures();
  return state.resources.find((r) => {
    const owner = features.find((x) => lc(x.name) === lc(r.name.replace(/ \(.*\)$/, "")));
    return owner && lc(owner.name) !== lc(name) && (owner.text || "").includes(name);
  }) || null;
}

// A feature that another feature names as one of its options spends that
// feature's pool: Channel Divinity lists Divine Sense, so Divine Sense uses it.
function optionPoolChip(name) {
  const features = allFeatures();
  for (const r of state.resources) {
    const base = r.name.replace(/ \(.*\)$/, "");
    const owner = features.find((x) => lc(x.name) === lc(base));
    if (owner && lc(owner.name) !== lc(name) && (owner.text || "").includes(name)) return usesChip(base);
  }
  return null;
}

function featureRow(f, econ) {
  const trigger = triggerText(f.text, econ.index);
  const dice = trigger.match(/\b\d*d\d+\b/)?.[0];
  return actRow({
    name: f.name, tag: f.source, tagHelp: `Comes from ${f.source}.`,
    desc: () => ({ title: f.name, notes: [trigger, "Click to read the whole feature."] }),
    open: () => openText(f.name, f.source, f.text),
    roll: dice ? `${dice}` : null, rollCalc: dice ? `The feature rolls ${dice}: "${trigger}"` : null,
    effect: trigger.length > 110 ? trigger.slice(0, 107) + "…" : trigger, effectCalc: trigger,
    // Its own resource, or a pool its text spends ("expend one use of your Channel Divinity").
    extra: usesChip(f.name) || poolChip(f.text) || optionPoolChip(f.name),
  });
}

function actCard(title, help, rows, empty) {
  return h("div", { class: "card" },
    h("h2", {}, explain(h("span", {}, title), help)),
    rows.length ? h("div", { class: "act-list" }, rows) : h("p", { class: "empty-note" }, empty));
}

function renderActions() {
  const box = $("#actions");
  if (!box) return;
  const pb = profBonus();
  const features = allFeatures().map((f) => ({ f, econ: featureEconomy(f.text) })).filter((x) => x.econ);
  const byKind = (kind) => features.filter((x) => x.econ.kind === kind).map(({ f, econ }) => featureRow(f, econ));
  const spells = castableSpells().map((sp) => ({ sp, r: spellRoll(sp) }));
  const spellRows = (kind) => spells.filter(({ r }) => spellEconomy(r.ref) === kind).map(({ sp, r }) => actRow({
    name: r.ref.name, tag: r.ref.level ? `${ordinal(r.ref.level)}-level spell` : "cantrip",
    tagHelp: r.ref.level ? `A ${ordinal(r.ref.level)}-level spell${sp.class ? ` (${sp.class})` : ""}.` : "A cantrip: no spell slot needed.",
    desc: () => spellSummary(sp), open: () => openRef("spells", r.ref.name),
    roll: r.roll, rollCalc: r.rollCalc, effect: r.effect, effectCalc: r.effectCalc, d20: r.d20,
    extra: [castButton(sp, r.ref), r.ref.concentration ? explain(h("span", { class: "badge" }, "C"), "Concentration: casting another concentration spell ends it, and taking damage calls for a Constitution save (DC 10 or half the damage taken, rounded down, whichever is higher; at most DC 30).") : null, ...[slotChip(sp, r.ref)].flat()],
  }));

  // Attacks, and the Attack action's other options.
  const attacks = attackRows();
  const extraAttacks = allFeatures().filter((f) => /^(Extra Attack|Two Extra Attacks|Three Extra Attacks)$/.test(f.name)).length;
  const attackCount = 1 + extraAttacks;
  const atkScale = d20Scale(attacks.map((a) => a.hit), attacks[0]?.dice || "");
  const attackRowsOut = attacks.map((a) => actRow({
    name: a.name, tag: a.unarmed ? "always available" : a.tag, tagHelp: a.unarmed ? "Everyone can make unarmed strikes." : a.tagHelp,
    desc: a.about, open: a.info,
    roll: `d20 ${signed(a.hit)}${a.dice || ""} vs AC`, rollCalc: a.hitCalc, effect: a.dmg, effectCalc: a.dmgCalc,
    d20: { ...atkScale, bonus: a.hit, dice: a.dice || "", attack: true, mode: attackMode(a), onOpen: () => openOdds(a, attackCount) },
    extra: [a.mastery ? masteryButton(a.mastery) : null, a.notes.length ? h("span", { class: "props" }, noteSpans(a.notes)) : null],
  }));
  const unarmed = attacks.find((a) => a.unarmed);
  const dcCalc = { title: "Grapple or Shove save DC", formula: "8 + Strength modifier + proficiency bonus",
    rows: [["Base", 8], ["Strength modifier", signed(abilityMod("str"))], ["Proficiency bonus", signed(pb)]], total: unarmed.dc };
  attackRowsOut.push(
    actRow({ name: "Grapple", tag: "unarmed strike", tagHelp: "An unarmed strike option.", desc: "Instead of damage, one creature no more than one size larger than you, within reach, makes a Strength or Dexterity save (its choice). On a failure it has the Grappled condition: Speed 0, and you can drag it along at half speed. You need a free hand.",
      roll: `target Str/Dex save, DC ${unarmed.dc}`, rollCalc: dcCalc, effect: "Grappled", effectCalc: "Grappled: the creature's Speed is 0. It can use an action to escape with an Athletics or Acrobatics check against the same DC." }),
    actRow({ name: "Shove", tag: "unarmed strike", tagHelp: "An unarmed strike option.", desc: "Instead of damage, one creature no more than one size larger than you, within reach, makes a Strength or Dexterity save (its choice). On a failure you push it 5 ft away or knock it Prone.",
      roll: `target Str/Dex save, DC ${unarmed.dc}`, rollCalc: dcCalc, effect: "push 5 ft or Prone" }),
  );
  attackRowsOut.push(...byKind("attack"));

  // The Actions card: the Attack action first (pointing to the card above), then the basics.
  const actionRows = [
    actRow({ name: "Attack", desc: `Make ${attackCount === 1 ? "one attack" : `${attackCount} attacks (Extra Attack)`} with a weapon or an unarmed strike. You can move between attacks.`,
      roll: "see Attacks", rollCalc: "Each attack's roll is listed in the Attacks section above.", effect: `${attackCount} attack${attackCount > 1 ? "s" : ""}`,
      effectCalc: attackCount > 1 ? `Extra Attack lets you attack ${attackCount} times when you take the Attack action.` : "One attack per Attack action until a feature such as Extra Attack gives more." }),
    ...BASIC_ACTIONS.map((a) => actRow({
      name: a.name, tag: "anyone", tagHelp: "A basic action every creature can take.", desc: a.desc,
      roll: a.skills ? explain(h("span", { class: "muted" }, `${a.skills.length > 1 ? "a skill" : a.skills[0]} check`),
        `${a.skills.join(", ")}: modifiers are on the Skills & saves page.`) : null, effect: a.effect(), effectCalc: a.desc,
    })),
    ...byKind("action"),
    ...spellRows("action"),
  ];
  const potions = state.items.filter((it) => /potion/i.test(it.name));
  const bonusRows = [
    ...byKind("bonus"),
    ...spellRows("bonus"),
    ...potions.map((it) => actRow({ name: `Drink ${it.name}`, tag: "item", desc: "Drinking a potion or giving one to a creature within 5 ft is a Bonus Action.", open: () => openRef("items", it.name),
      effect: /healing/i.test(it.name) ? "heal (see potion)" : "see item", extra: explain(h("span", { class: "uses" }, `×${it.quantity ?? 1}`), "How many you carry.") })),
  ];
  const lightWeapons = equippedRefs().filter((e) => e.ref?.type === "M" && (e.ref.properties || []).includes("L"));
  if (lightWeapons.length >= 2) {
    bonusRows.push(actRow({ name: "Off-hand attack", tag: "Light weapons", desc: PROPERTY_HELP.L, roll: "see Attacks", effect: "no ability modifier to damage" }));
  }
  const melee = attacks.filter((a) => a.melee && !a.unarmed);
  const best = melee.sort((a, b) => b.hit - a.hit)[0] || unarmed;
  const reactionRows = [
    actRow({ name: "Opportunity Attack", tag: "anyone", tagHelp: "Every creature can make one.", desc: "When a creature you can see leaves your reach, make one melee attack against it with a weapon or an unarmed strike, just before it leaves. Disengage, teleporting and being moved by others don't provoke it.",
      roll: `d20 ${signed(best.hit)}${best.dice || ""} vs AC`, rollCalc: best.hitCalc, effect: `${best.dmg} (${best.name})`, effectCalc: best.dmgCalc,
      d20: { bonus: best.hit, dice: best.dice || "", attack: true } }),
    actRow({ name: "Readied action", tag: "anyone", desc: "If you took the Ready action, your Reaction carries it out when its trigger happens.", effect: "see Ready" }),
    ...byKind("reaction"),
    ...spellRows("reaction"),
  ];
  const hitRows = [
    ...byKind("hit"),
    ...attacks.filter((a) => a.mastery).map((a) => actRow({ name: `${a.mastery} (${a.name})`, tag: "weapon mastery", tagHelp: "Weapon Mastery: you can use this property because you chose this weapon.",
      desc: MASTERY_HELP[a.mastery], open: () => openRef("weapon_masteries", a.mastery), effect: (MASTERY_HELP[a.mastery] || "").replace(/^\w+: /, ""), effectCalc: MASTERY_HELP[a.mastery] })),
  ];

  // Turn overview.
  const chip = (label, value, help) => explain(h("div", { class: "turn-chip" }, h("b", {}, value), h("span", {}, label)), help);
  const turn = h("div", { class: "card" },
    h("h2", {}, explain(h("span", {}, "On your turn"), "A round is about 6 seconds. On your turn you can move and take one action; some features and spells add a Bonus Action, and you get one Reaction per round.")),
    h("div", { class: "turn" },
      chip("movement", `${effectiveSpeed().speed} ft`, () => ({ ...effectiveSpeed().calc, notes: ["Split it up before and after your action as you like. Difficult terrain costs double; standing up from Prone costs half your Speed."] })),
      chip("action", "1", "One action: Attack, a spell with a casting time of an action, or one of the basic actions below."),
      chip("bonus action", bonusRows.length ? "1" : "—", bonusRows.length ? "One Bonus Action, but only for something that says it uses one (listed below)." : "You only get a Bonus Action if a feature or spell gives you something to do with it. Nothing does yet."),
      chip("reaction", "1 / round", "One Reaction per round, even on other creatures' turns. It comes back at the start of your turn."),
      castableSpells().some((sp) => refSpells.get(lc(sp.name))?.level > 0)
        ? chip("spell slot", "1 / turn", "You can expend only one spell slot per turn to cast spells. A slotted Divine Smite and a slotted spell can't share a turn, though a cantrip or a free cast (from a feature, without a slot) still can.")
        : null,
      chip("free", "1 object", "Interact with one object for free during your move or action: draw or stow a weapon, open a door, pick up an item. Talking is free too."),
    ),
    unarmed && armorStatus().unproficient ? h("p", { class: "warn-line" }, "Armor without training: Disadvantage on Strength and Dexterity rolls, and no spellcasting.") : null);

  // Ability checks, saves and other rolls.
  // Plain ability and tool checks live on the Skills & saves page.
  $("#plain-checks")?.replaceChildren(
    h("h2", {}, explain(h("span", {}, "Plain ability checks"), "For checks no skill covers (forcing a door is Strength, for instance): d20 + the ability modifier. The DM sets the DC (5 very easy, 10 easy, 15 medium, 20 hard, 25 very hard, 30 nearly impossible).")),
    h("div", { class: "roll-list" }, ABILITIES.map((a) => {
      const v = abilityMod(a) - d20Penalty();
      const rr = rollReasons("check", a);
      return explain(h("span", { class: "roll" + (rr.mode !== "normal" ? ` ${rr.mode}` : "") }, `${ABILITY_NAMES[a]} ${signed(v)}`), () => ({
        title: `${ABILITY_NAMES[a]} check`, formula: `d20 + ${ABILITY_NAMES[a]} modifier (no skill)`,
        rows: [[`${ABILITY_NAMES[a]} modifier`, signed(abilityMod(a))], ...exhaustionRows()], total: signed(v),
        notes: ["For checks no skill covers. With a skill, use the skill's modifier above.", ...modeNotes(rr)] }));
    })),
    state.proficiencies.some((p) => p.kind === "tool")
      ? h("div", { class: "roll-list tools" }, explain(h("b", {}, "Tools:"), "With a tool you're proficient with, add your proficiency bonus to the check. The ability depends on the task."),
        state.proficiencies.filter((p) => p.kind === "tool").map((p) => explain(h("span", { class: "roll" }, `${p.name} ${signed(pb)} + ability`),
          `${p.name}: d20 + the ability the DM picks for the task + proficiency bonus (${signed(pb)}).`)))
      : null);

  const saves = h("div", { class: "card" },
    h("h2", {}, explain(h("span", {}, "Death and concentration"), "Two saves with their own rules. Your six saving throws are on the Skills & saves page and beside HP on Combat.")),
    h("div", { class: "act-list" },
      actRow({ name: "Death saving throw", desc: "At 0 HP, roll at the start of each of your turns. Three successes and you're stable; three failures and you die.", roll: "d20, 10 or higher", d20: { bonus: 0 },
        rollCalc: "A plain d20 with no modifiers (unless a feature adds one). 10+ is a success, 9 or lower a failure. A 1 is two failures; a 20 means you regain 1 HP.", effect: "track beside HP on the Combat page" }),
      actRow({ name: "Concentration", desc: "When you take damage while concentrating on a spell, make a Constitution save or the spell ends.", roll: `Con save ${signed(saveBonus("con"))}${effectDice("saveDice")}`, rollCalc: () => saveCalc("con"),
        d20: { bonus: saveBonus("con"), dice: effectDice("saveDice"), mode: rollReasons("save", "con").mode },
        effect: "DC 10 or ½ damage (round down)", effectCalc: { title: "Concentration save DC", formula: "the higher of 10 and half the damage taken, rounded down (at most 30)",
          notes: ["Example: 25 damage → DC 12; 15 damage → DC 10. Each source of damage is a separate save.", "Being Incapacitated or dying also ends concentration."] } }),
    ));

  const con = abilityMod("con");
  const pools = hitDicePools();
  const other = h("div", { class: "card" },
    h("h2", {}, explain(h("span", {}, "Other rolls"), "Rolls that come up outside the action economy.")),
    h("div", { class: "act-list" },
      actRow({ name: "Initiative", desc: "Rolled at the start of combat to decide turn order.", roll: `d20 ${signed(initiative())}`, rollCalc: initiativeCalc, effect: "highest goes first", d20: { bonus: initiative(), mode: rollReasons("initiative", "dex").mode } }),
      ...pools.map((p) => actRow({ name: `Hit Die (d${p.die})`, tag: "short rest", tagHelp: "Spent during a short rest.", desc: "During a short rest, spend Hit Dice one at a time to heal.",
        roll: `d${p.die} ${signed(con)}`, rollCalc: () => hitDiceCalc(p), effect: "regain that many HP", extra: explain(h("span", { class: "uses" }, `${p.total - p.used}/${p.total} left`), () => hitDiceCalc(p)) })),
      actRow({ name: "Long jump", desc: "With a 10 ft running start, you can long jump up to your Strength score in feet; standing, half that. Each foot costs a foot of movement.",
        effect: `${state.str || 0} ft running, ${Math.floor((state.str || 0) / 2)} ft standing`, effectCalc: { title: "Long jump", formula: "Strength score in feet (half from standing)", rows: [["Strength score", state.str || 0]] } }),
      actRow({ name: "High jump", desc: "With a 10 ft running start, you can jump 3 + your Strength modifier feet up; standing, half that.",
        effect: `${Math.max(0, 3 + abilityMod("str"))} ft running, ${Math.floor(Math.max(0, 3 + abilityMod("str")) / 2)} ft standing`,
        effectCalc: { title: "High jump", formula: "3 + Strength modifier in feet (half from standing)", rows: [["Base", 3], ["Strength modifier", signed(abilityMod("str"))]] } }),
      actRow({ name: "Hold breath", desc: "How long you can go without air before you start suffocating.", effect: `${Math.max(1, 1 + con)} minute${Math.max(1, 1 + con) > 1 ? "s" : ""}`,
        effectCalc: { title: "Holding your breath", formula: "1 + Constitution modifier minutes (minimum 30 seconds)", rows: [["Base", 1], ["Constitution modifier", signed(con)]] } }),
    ));

  const longer = spells.filter(({ r }) => spellEconomy(r.ref) === "longer");
  const unprepared = state.spells.filter((sp) => !castableSpells().includes(sp));
  const otherSpells = h("div", { class: "card" },
    h("h2", {}, explain(h("span", {}, "Spells with longer casting times"), "Spells that take a minute or more, cast outside combat.")),
    longer.length ? h("div", { class: "act-list" }, longer.map(({ sp, r }) => actRow({ name: r.ref.name, tag: r.ref.casting_time, desc: () => spellSummary(sp), open: () => openRef("spells", r.ref.name),
      roll: r.roll, rollCalc: r.rollCalc, effect: r.effect, effectCalc: r.effectCalc, d20: r.d20, extra: [castButton(sp, r.ref), ...[slotChip(sp, r.ref)].flat()] }))) : h("p", { class: "empty-note" }, "None prepared."),
    unprepared.length ? explain(h("p", { class: "hint" }, `Not prepared (so not listed): ${unprepared.map((sp) => sp.name).join(", ")}.`),
      "Only cantrips and prepared spells can be cast. Change prepared spells on the Spells page; most casters can swap them on a long rest.") : null);

  box.replaceChildren(
    turn,
    renderEffectsCard(),
    renderConditionsCard(),
    actCard("Attacks", `Each attack: roll d20 + the attack bonus against the target's AC; on a hit, roll damage. A natural 20 is a critical hit (roll the damage dice twice); a natural 1 always misses.${attackCount > 1 ? ` You make ${attackCount} attacks per Attack action.` : ""}`, attackRowsOut, "No attacks."),
    actCard("Actions", "One action on each of your turns.", actionRows, "No actions."),
    actCard("Bonus actions", "Only things that say they use a Bonus Action. One per turn, and you choose when to take it.", bonusRows, "Nothing gives you a Bonus Action yet."),
    actCard("Reactions", "One per round, triggered by something that happens, possibly on someone else's turn.", reactionRows, "No reactions."),
    actCard("When you hit", "Riders that trigger when you hit or deal damage, not separate actions.", hitRows, "No on-hit effects."));
  $("#rolls")?.replaceChildren(saves, other, otherSpells);
  renderCombatStatus();
  renderConcCheck();
  renderSlotCard();
  renderQuickUses();
  renderRestCard();
}

function renderRestCard() {
  const box = $("#rest-card");
  if (!box) return;
  const pools = hitDicePools();
  box.replaceChildren(
    h("div", { class: "section-head" },
      h("h2", {}, explain(h("span", {}, "Rest"), "Short rest (1 hour): spend Hit Dice to heal; short-rest uses come back. Long rest (8 hours): everything comes back. Each opens a summary first.")),
      h("div", { class: "rest-btns" },
        h("button", { type: "button", class: "small", onclick: () => openRest("short"), "data-help": "See what a short rest gives back and spend Hit Dice." }, "Short rest…"),
        h("button", { type: "button", class: "small", onclick: () => openRest("long"), "data-help": "See what a long rest gives back, then take it." }, "Long rest…"))),
    pools.length ? explain(h("p", { class: "muted rest-hd-line" }, "Hit Dice: ", pools.map((p) => `${p.total - p.used}/${p.total} d${p.die}`).join(", ")),
      "Hit Dice left to spend on a short rest. A long rest restores all of them.") : null);
}

// ---------------------------------------------------------------- attack odds

// Exact odds for an attack: a d20 (a natural 1 always misses, a natural 20
// always hits and is a critical hit) + the attack bonus + bonus dice (Bless),
// against the target's AC. The AC is unknown, so it's a probability
// distribution: a prior from the usual AC of monsters at your level, updated
// with Bayes' rule by the hits and misses you log ("hit with 17": AC ≤ 17).

let acLog = []; // [{ total, hit }] for the current target; not saved

// "1d8+2 bludgeoning + 1d4 radiant (…two-handed)" -> { dice: [[1, 8], [1, 4]], flat: 2 }
function parseDice(str) {
  const text = String(str || "").replace(/\(.*?\)/g, "").replace(/−/g, "-");
  const out = { dice: [], flat: 0 };
  for (const m of text.matchAll(/([+-]?)\s*(\d+)(?:d(\d+))?/g)) {
    if (m[3]) out.dice.push([Number(m[2]), Number(m[3])]);
    else out.flat += (m[1] === "-" ? -1 : 1) * Number(m[2]);
  }
  return out;
}

// Distribution of the sum of some dice: Map(total -> probability).
function diceDist(dice) {
  let dist = new Map([[0, 1]]);
  for (const [n, m] of dice) {
    for (let i = 0; i < n; i++) {
      const next = new Map();
      for (const [v, p] of dist) for (let f = 1; f <= m; f++) next.set(v + f, (next.get(v + f) || 0) + p / m);
      dist = next;
    }
  }
  return dist;
}

// Chance of each d20 face: normal, Advantage (higher of two) or Disadvantage (lower).
const d20Weights = (mode) => Array.from({ length: 20 }, (_, i) => {
  const r = i + 1;
  return mode === "adv" ? (r * r - (r - 1) * (r - 1)) / 400 : mode === "dis" ? ((21 - r) ** 2 - (20 - r) ** 2) / 400 : 1 / 20;
});

function hitOdds(bonus, extraDice, ac, mode) {
  const w = d20Weights(mode);
  const extra = diceDist(extraDice);
  let hit = 0;
  for (let r = 2; r <= 19; r++) for (const [v, p] of extra) if (r + bonus + v >= ac) hit += w[r - 1] * p;
  return { hit: hit + w[19], crit: w[19] };
}

// Typical monster AC for a challenge rating (the DMG's rule of thumb).
const typicalAC = (cr) => (cr <= 3 ? 13 : cr <= 4 ? 14 : cr <= 7 ? 15 : cr <= 9 ? 16 : cr <= 12 ? 17 : cr <= 16 ? 18 : 19);

// Prior over the target's AC (foes around your level), times what the log rules out.
function acBelief() {
  const mean = typicalAC(Math.max(1, totalLevel()));
  const prior = new Map();
  for (let ac = 8; ac <= 25; ac++) prior.set(ac, Math.exp(-((ac - mean) ** 2) / (2 * 2 * 2)));
  const post = new Map();
  for (const [ac, p] of prior) post.set(ac, acLog.every((o) => (o.hit ? ac <= o.total : ac > o.total)) ? p : 0);
  let sum = [...post.values()].reduce((a, b) => a + b, 0);
  const conflict = sum === 0;
  const dist = conflict ? prior : post;
  if (conflict) sum = [...prior.values()].reduce((a, b) => a + b, 0);
  for (const [ac, p] of dist) dist.set(ac, p / sum);
  // Most likely AC and the range holding ~80% of the belief.
  const sorted = [...dist].sort((a, b) => b[1] - a[1]);
  const likely = sorted[0][0];
  let acc = 0, lo = 99, hi = 0;
  for (const [ac, p] of sorted) { if (acc >= 0.8) break; acc += p; lo = Math.min(lo, ac); hi = Math.max(hi, ac); }
  return { dist, likely, lo, hi, mean, conflict };
}

function attackOdds(a, mode = "normal", belief = acBelief()) {
  const extra = parseDice(a.dice).dice;
  let hit = 0, crit = 0;
  for (const [ac, p] of belief.dist) {
    if (p < 1e-6) continue;
    const o = hitOdds(a.hit, extra, ac, mode);
    hit += p * o.hit; crit += p * o.crit;
  }
  const d = parseDice(a.dmg);
  const diceAvg = d.dice.reduce((t, [n, m]) => t + (n * (m + 1)) / 2, 0);
  const avg = Math.max(1, diceAvg + d.flat);
  const min = Math.max(1, d.dice.reduce((t, [n]) => t + n, 0) + d.flat);
  const max = Math.max(1, d.dice.reduce((t, [n, m]) => t + n * m, 0) + d.flat);
  const critAvg = avg + diceAvg;
  return { hit, crit, avg, min, max, critAvg, perSwing: (hit - crit) * avg + crit * critAvg };
}

const pct = (x) => `${Math.round(x * 100)}%`;
const oneDp = (x) => (Math.round(x * 10) / 10).toString();
// 0.62 -> "about 6 in 10"; 0.25 -> "about 1 in 4".
function inWords(x) {
  if (x >= 0.97) return "almost always";
  if (x <= 0.03) return "almost never";
  const nice = [[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [1, 5], [1, 6], [1, 10]];
  for (const [n, d] of nice) if (Math.abs(x - n / d) < 0.02) return `about ${n} in ${d}`;
  return `about ${Math.round(x * 10)} in 10`;
}

// The d20 widget beside every roll: a histogram of the possible totals
// (a flat block of 20 equal bars for d20 + a bonus; rounded edges once dice
// like Bless's 1d4 are added), marked every 5 points with the chance of
// reaching each mark. Attack rolls count a natural 1 as a miss and a
// natural 20 as a hit.
const SVG_NS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function d20Stats({ bonus, dice = "", attack = false, mode = "normal" }) {
  const extra = Array.isArray(dice) ? dice : parseDice(dice).dice;
  const w = d20Weights(mode);
  const dist = new Map();
  for (let r = 1; r <= 20; r++) for (const [v, p] of diceDist(extra)) dist.set(r + bonus + v, (dist.get(r + bonus + v) || 0) + w[r - 1] * p);
  const totals = [...dist.keys()].sort((a, b) => a - b);
  const min = totals[0], max = totals.at(-1);
  const reach = (t) => (attack ? hitOdds(bonus, extra, t, mode).hit : totals.filter((x) => x >= t).reduce((sum, x) => sum + dist.get(x), 0));
  const marks = [];
  for (let t = Math.floor(min / 5) * 5 + 5; t <= max; t += 5) marks.push({ t, p: reach(t) });
  return { dist, totals, min, max, marks, extra, reach, avg: 10.5 + bonus + extra.reduce((a, [n, m]) => a + (n * (m + 1)) / 2, 0) };
}

function d20Widget(opts) {
  const { bonus, attack = false, mode = "normal", onOpen = null, what = "this roll" } = opts;
  const st = d20Stats(opts);
  // Lists pass a shared scale (lo..hi) so marks line up from row to row.
  const lo = opts.lo ?? st.min, hi = opts.hi ?? st.max;
  const W = 124, H = 16, span = hi - lo + 1, bw = W / span;
  const peak = Math.max(...st.dist.values());
  const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true", class: "d20w-bars" });
  for (const t of st.totals) {
    const band = st.marks.filter((m) => m.t <= t).length;
    const hgt = Math.max(2, (st.dist.get(t) / peak) * (H - 1));
    svg.append(svgEl("rect", { x: ((t - lo) * bw + 0.5).toFixed(2), y: (H - hgt).toFixed(2), width: Math.max(0.8, bw - 1).toFixed(2), height: hgt.toFixed(2), class: `band${Math.min(band, 4)}` }));
  }
  for (const m of st.marks) svg.append(svgEl("line", { x1: ((m.t - lo) * bw).toFixed(2), x2: ((m.t - lo) * bw).toFixed(2), y1: 0, y2: H, class: "tick" }));
  const labels = h("span", { class: "d20w-labels" }, st.marks.map((m) =>
    h("span", { class: "d20w-mark", style: `left: ${(((m.t - lo) / span) * 100).toFixed(1)}%` }, h("span", { class: "d20w-t" }, `${m.t}+`), h("b", {}, pct(m.p)))));
  const el = h(onOpen ? "button" : "span", { class: "d20w" + (mode !== "normal" ? ` ${mode}` : ""), ...(onOpen ? { type: "button", onclick: onOpen, "aria-label": `Odds for ${what}` } : {}) }, svg, labels);
  return explain(el, () => ({
    title: `${what}: d20 ${signed(bonus)}${st.extra.map(([n, m]) => ` + ${n}d${m}`).join("")}${mode === "adv" ? " with Advantage" : mode === "dis" ? " with Disadvantage" : ""}`,
    formula: st.extra.length || mode !== "normal" ? `totals ${st.min}–${st.max}, about ${oneDp(st.avg)} on average` : `every total from ${st.min} to ${st.max} is equally likely (1 in 20 each)`,
    rows: st.marks.map((m) => [`${m.t} or more`, `${pct(m.p)} · ${inWords(m.p)}`]),
    notes: [
      attack ? "A natural 1 always misses and a natural 20 always hits (and is a critical hit)." : "Compare your total with the DC: meet or beat it to succeed. DCs: 10 easy, 15 medium, 20 hard.",
      mode === "dis" ? "Disadvantage: roll two d20s and keep the lower." : mode === "adv" ? "Advantage: roll two d20s and keep the higher." : null,
      onOpen ? "Click for the odds in plain words, and to work out the target's AC." : null],
  }));
}

let oddsView = null; // { a, attacksPerTurn, mode }

function openOdds(a, attacksPerTurn) {
  let dlg = $("#odds-dialog");
  if (!dlg) {
    dlg = h("dialog", { id: "odds-dialog", class: "odds-dialog", "aria-label": "Attack odds" });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    // A modal dialog sits above everything, so the tooltip moves inside it while open.
    dlg.addEventListener("close", () => { hideTip(); document.body.append($("#tip")); });
    document.body.append(dlg);
  }
  oddsView = { name: a.name, attacksPerTurn, mode: oddsView?.name === a.name ? oddsView.mode : attackMode(a) };
  renderOdds();
  if (!dlg.open) { dlg.showModal(); dlg.append($("#tip")); }
}

function renderOdds() {
  const dlg = $("#odds-dialog");
  if (!dlg || !oddsView) return;
  const tip = $("#tip");
  const a = attackRows().find((x) => x.name === oddsView.name);
  if (!a) { dlg.close(); return; }
  const mode = oddsView.mode;
  const b = acBelief();
  const o = attackOdds(a, mode, b);
  const extra = parseDice(a.dice).dice;
  const need = b.likely - a.hit;
  const n = oddsView.attacksPerTurn;
  const modeWord = { normal: "", adv: " with Advantage", dis: " with Disadvantage" }[mode];
  const p = (...kids) => h("p", {}, ...kids);
  const acWords = acLog.length
    ? (b.conflict
      ? "Your logged rolls contradict each other (a hit with a lower total than a miss), so they're ignored. Check them, or start a new target."
      : `From your ${acLog.length} logged roll${acLog.length > 1 ? "s" : ""}, its AC is most likely ${b.likely}${b.lo !== b.hi ? ` (probably ${b.lo}–${b.hi})` : ""}.`)
    : `You don't know its AC yet, so this assumes a typical foe for a level ${totalLevel()} party: AC about ${b.mean}, usually ${b.lo}–${b.hi}.`;

  const modes = h("div", { class: "target-pick", role: "radiogroup", "aria-label": "Roll mode" },
    [["normal", "Normal"], ["adv", "Advantage"], ["dis", "Disadvantage"]].map(([k, label]) =>
      h("button", { type: "button", role: "radio", class: "target-opt" + (mode === k ? " on" : ""), "aria-checked": String(mode === k),
        "data-help": { normal: "Roll one d20.", adv: "Roll two d20s and keep the higher (attacking a Prone target in melee, an unseen attacker...).", dis: "Roll two d20s and keep the lower (long range, a Prone attacker, armor you aren't trained with...)." }[k],
        onclick: () => { oddsView.mode = k; renderOdds(); } }, label)));

  const table = h("table", { class: "odds-table" },
    h("thead", {}, h("tr", {}, h("th", {}, "Target AC"), ...[10, 12, 14, 16, 18, 20].map((ac) => h("th", { class: ac === b.likely || ac === b.likely - 1 ? "likely" : "" }, ac)))),
    h("tbody", {},
      h("tr", {}, h("th", {}, "Hit chance"), ...[10, 12, 14, 16, 18, 20].map((ac) => h("td", {}, pct(hitOdds(a.hit, extra, ac, mode).hit)))),
      h("tr", {}, h("th", {}, "Damage / swing"), ...[10, 12, 14, 16, 18, 20].map((ac) => {
        const x = hitOdds(a.hit, extra, ac, mode);
        return h("td", {}, oneDp((x.hit - x.crit) * o.avg + x.crit * o.critAvg));
      }))));

  const totalIn = h("input", { type: "number", min: "1", max: "60", placeholder: "total", "aria-label": "Attack roll total", "data-help": "The total you rolled (d20 + modifiers), then say whether it hit." });
  const log = (hit) => {
    const total = parseInt(totalIn.value, 10);
    if (!total) { totalIn.focus(); return; }
    acLog.push({ total, hit });
    renderOdds(); renderActions();
    $("#odds-dialog input")?.focus();
  };
  totalIn.addEventListener("keydown", (e) => { if (e.key === "Enter") log(!e.shiftKey); });

  dlg.replaceChildren(...[
    h("div", { class: "odds-head" },
      h("h2", {}, `${a.name}: the odds`),
      h("button", { type: "button", class: "icon", "aria-label": "Close", "data-help": "Close (Esc).", onclick: () => dlg.close() }, "×")),
    modes,
    h("div", { class: "odds-big" },
      h("span", { class: "odds-pct" }, pct(o.hit)),
      h("span", {}, h("b", {}, `You hit ${inWords(o.hit)}`), ` swings${modeWord}.`, h("br"), h("span", { class: "muted" }, acWords))),
    h("div", { class: "odds-bar", style: `--p: ${o.hit * 100}%; --c: ${o.crit * 100}%`, "data-help": "Green: hits. Bright: critical hits. Grey: misses." }),
    h("h3", {}, "What you need on the die"),
    p(`Your attack is d20 ${signed(a.hit)}${a.dice || ""}. Against AC ${b.likely} you need to roll `,
      h("b", {}, need <= 2 ? "anything but a 1" : need >= 20 ? "a natural 20" : `${need} or higher`),
      extra.length ? ` (a little lower with ${a.dice.replace(/^ \+ /, "")}, which adds ${oneDp(extra.reduce((t, [k, m]) => t + (k * (m + 1)) / 2, 0))} on average)` : "",
      ". A natural 20 always hits; a natural 1 always misses."),
    h("h3", {}, "Damage"),
    p(`On a hit: `, h("b", {}, `${oneDp(o.avg)} on average`), ` (${o.min}–${o.max}). A critical hit (natural 20, ${pct(o.crit)} of swings${modeWord}) rolls the dice twice: `, h("b", {}, `${oneDp(o.critAvg)} on average`), "."),
    p(`Counting misses, each swing is worth `, h("b", {}, `about ${oneDp(o.perSwing)} damage`),
      n > 1 ? `; with ${n} attacks per Attack action, about ${oneDp(o.perSwing * n)} a turn.` : ". That's your damage per Attack action."),
    mode === "normal" ? p(h("span", { class: "muted" }, `With Advantage: ${pct(attackOdds(a, "adv", b).hit)}. With Disadvantage: ${pct(attackOdds(a, "dis", b).hit)}.`)) : null,
    table,
    h("h3", {}, "Learn its AC"),
    p(h("span", { class: "muted" }, "Log each attack against this target: a hit with 17 means its AC is 17 or less, a miss with 12 means it's above 12. The sheet narrows the range (Bayes' rule) and every attack's odds update. Ignore natural 1s and 20s: they tell you nothing.")),
    h("div", { class: "odds-log" }, totalIn,
      h("button", { type: "button", class: "small", onclick: () => log(true), "data-help": "This total hit (Enter)." }, "It hit"),
      h("button", { type: "button", class: "small", onclick: () => log(false), "data-help": "This total missed (Shift+Enter)." }, "It missed"),
      acLog.length ? h("button", { type: "button", class: "small danger-quiet", onclick: () => { acLog = []; renderOdds(); renderActions(); }, "data-help": "Forget the logged rolls: a new target. Ending combat does this too." }, "New target") : null),
    tip,
    acLog.length ? h("div", { class: "roll-list" }, acLog.map((x, i) => h("button", { type: "button", class: "roll log-" + (x.hit ? "hit" : "miss"),
      "data-help": `${x.hit ? "Hit" : "Missed"} with ${x.total}: AC ${x.hit ? `≤ ${x.total}` : `> ${x.total}`}. Click to remove.`,
      onclick: () => { acLog.splice(i, 1); renderOdds(); renderActions(); } }, `${x.hit ? "hit" : "miss"} ${x.total} ×`))) : null,
  ].filter(Boolean));
}

// ---------------------------------------------------------------- casting

// Casting a spell from the sheet spends its slot (or a free cast), logs it in
// state.casts until the next long rest, and switches on its active effect.
// Slot levels: 1-9; 0 = a Warlock pact slot; -1 = no slot (free cast, ritual).

// Ways to cast a leveled spell right now, cheapest first.
function castOptions(sp, ref) {
  const out = [];
  const free = resourceFor(sp.name);
  if (free && free.max - free.used > 0) {
    out.push({ label: `${free.name} (${free.max - free.used} left, no slot)`, level: -1, resource: free.name });
  }
  const { slots, pact } = spellSlots();
  slots.forEach((n, i) => {
    const lvl = i + 1;
    if (lvl < ref.level || !n) return;
    const left = n - Math.min(state.spell_slots[lvl] || 0, n);
    if (left > 0) out.push({ label: `${ordinal(lvl)}-level slot (${left} left)${lvl > ref.level ? " · upcast" : ""}`, level: lvl });
  });
  if (pact && pact.level >= ref.level) {
    const left = pact.count - Math.min(state.spell_slots[0] || 0, pact.count);
    if (left > 0) out.push({ label: `Pact slot, ${ordinal(pact.level)} level (${left} left)`, level: 0 });
  }
  if (ref.ritual) out.push({ label: "As a ritual (+10 minutes, no slot)", level: -1, ritual: true });
  return out;
}

const castLabel = (c) => c.resource ? c.resource : c.slot_level > 0 ? `${ordinal(c.slot_level)}-level slot` : c.slot_level === 0 ? "pact slot" : "no slot";

function castSpell(sp, ref, opt, target = "me", who = "") {
  const round = state.combat_round || 0;
  const notes = [];
  if (opt.level >= 0 && round > 0 && state.casts.some((c) => c.round === round && c.slot_level >= 0)) {
    notes.push("You already spent a spell slot this round. Rule: one slot per turn (a Reaction spell on someone else's turn is fine).");
  }
  if (opt.level > 0) state.spell_slots[opt.level] = (state.spell_slots[opt.level] || 0) + 1;
  else if (opt.level === 0) state.spell_slots[0] = (state.spell_slots[0] || 0) + 1;
  else if (opt.resource) { const r = state.resources.find((x) => x.name === opt.resource); if (r) r.used += 1; }
  state.casts.push({ spell: ref.name, slot_level: opt.level, resource: opt.resource || "", round });
  sp.times_cast = (sp.times_cast || 0) + 1;
  sp.last_cast = (state.long_rests || 0) + 1;
  const fx = EFFECTS.find((e) => lc(e.name) === lc(ref.name));
  if (fx && !effectActive(fx.name)) {
    const dropped = toggleEffect(fx.name, { quiet: true, target: fx.targets ? target : "me", who: fx.targets && target !== "me" ? who.trim() : "" });
    notes.unshift(`${fx.name} is ${fx.targets ? targetText(fx.name) : "on"}${effectInfo(fx).rounds ? ` for ${roundsText(effectInfo(fx).rounds)}` : ""}${fx.targets && target === "other" ? " (your numbers don't change)" : ""}.`, ...dropped);
  }
  toast(`Cast ${ref.name} with ${opt.ritual ? "a ritual" : castLabel({ slot_level: opt.level, resource: opt.resource })}. ${notes.join(" ")}`, notes.length > 1 ? 7000 : 4500);
  markDirty(); renderSpellcasting(); renderResources(); renderSpellList(); recompute();
}

// Undo the last cast: give the slot or use back and switch its effect off.
function undoCast() {
  const c = state.casts.pop();
  if (!c) return;
  const sp = state.spells.find((x) => lc(x.name) === lc(c.spell));
  if (sp?.times_cast) sp.times_cast -= 1;
  if (c.slot_level >= 0) state.spell_slots[c.slot_level] = Math.max(0, (state.spell_slots[c.slot_level] || 0) - 1);
  if (c.resource) { const r = state.resources.find((x) => x.name === c.resource); if (r) r.used = Math.max(0, r.used - 1); }
  if (effectActive(c.spell)) state.effects = state.effects.filter((x) => x.name !== c.spell);
  toast(`Undid ${c.spell}: ${castLabel(c)} given back.`);
  markDirty(); renderSpellcasting(); renderResources(); renderSpellList(); recompute();
}

// ---------------------------------------------------------------- preparing spells
// SRD 5.2.1 rules for changing prepared spells, by class (from each class's
// Spellcasting feature). onRest: on a long rest; any: as many as you like.
const PREP_RULES = {
  Cleric: { onRest: true, any: true, short: "any number", text: "After a long rest, change any number of prepared spells, from the whole Cleric list." },
  Druid: { onRest: true, any: true, short: "any number", text: "After a long rest, change any number of prepared spells, from the whole Druid list." },
  Wizard: { onRest: true, any: true, book: true, short: "any number, from your spellbook", text: "After a long rest, change any number of prepared spells, from the spells in your spellbook." },
  Paladin: { onRest: true, short: "swap one", text: "After a long rest, you can replace one prepared spell with another Paladin spell you have slots for." },
  Ranger: { onRest: true, short: "swap one", text: "After a long rest, you can replace one prepared spell with another Ranger spell you have slots for." },
};
const LEVEL_RULE = { short: "when you gain a level", text: "You can replace one spell when you gain a level in this class, not on a rest." };

function prepCasters() {
  return casters().map((c) => ({ ...c, rule: PREP_RULES[c.class] || LEVEL_RULE, max: classRef(c.class)?.prepared_spells?.[c.level - 1] || 0 }))
    .filter((c) => c.max > 0);
}

// How much a spell gets used, from the Cast button's counts.
function spellUse(sp) {
  const n = sp.times_cast || 0;
  if (!n) return { text: "not cast yet", stale: (state.long_rests || 0) >= 3 };
  const ago = (state.long_rests || 0) + 1 - (sp.last_cast || 0);
  return { text: `cast ${n}× · last ${ago <= 0 ? "since the last long rest" : ago === 1 ? "before the last long rest" : `${ago} long rests ago`}`, stale: ago >= 3 };
}

let prepView = null;

function openPrepare(afterRest = false) {
  $$("dialog[open]").forEach((d) => d.close());
  const cs = prepCasters();
  if (!cs.length) { toast("No class here prepares spells."); return; }
  const leveled = (name) => (refSpells.get(lc(name))?.level ?? 1) > 0;
  prepView = {
    afterRest,
    picks: Object.fromEntries(cs.map((c) => [c.class, new Set(state.spells.filter((sp) => sp.class === c.class && sp.prepared && !sp.always_prepared && leveled(sp.name)).map((sp) => sp.name))])),
  };
  prepView.start = Object.fromEntries(Object.entries(prepView.picks).map(([k, v]) => [k, new Set(v)]));
  const { show } = simpleDialog("prepare-dialog", "Prepare spells");
  renderPrepare();
  show();
}

function renderPrepare() {
  const dlg = $("#prepare-dialog");
  if (!dlg || !prepView) return;
  const body = dlg.querySelector(".dialog-body");
  const head = h("div", { class: "odds-head" }, h("h2", {}, "Prepare spells"),
    h("button", { type: "button", class: "small", "data-help": "Close without changing anything (Esc).", onclick: () => dlg.close() }, "×"));
  const { slots, pact } = spellSlots();
  const maxLevel = Math.max(slots.length, pact?.level || 0);
  const sections = prepCasters().map((c) => {
    const picks = prepView.picks[c.class], start = prepView.start[c.class];
    const added = [...picks].filter((n) => !start.has(n)), dropped = [...start].filter((n) => !picks.has(n));
    const swaps = Math.min(added.length, dropped.length);
    const over = picks.size > c.max;
    const tooMany = !c.rule.any && (c.rule.onRest ? swaps > 1 : swaps > 0);
    const always = state.spells.filter((sp) => sp.class === c.class && sp.always_prepared && (refSpells.get(lc(sp.name))?.level ?? 1) > 0);
    const toggle = (name) => { picks.has(name) ? picks.delete(name) : picks.add(name); renderPrepare(); };
    const row = (name, on) => {
      const ref = refSpells.get(lc(name));
      const sp = state.spells.find((x) => lc(x.name) === lc(name));
      const use = sp ? spellUse(sp) : null;
      return h("li", { class: "prep-row" + (on ? " on" : "") },
        h("input", { type: "checkbox", ...(on ? { checked: "" } : {}), "aria-label": `Prepare ${name}`, "data-help": on ? `Prepared. Untick to drop ${name}.` : `Tick to prepare ${name}.`, onchange: () => toggle(name) }),
        explain(h("button", { type: "button", class: "link", onclick: () => openRef("spells", name) }, name), ref?.summary || "Click for the full spell."),
        h("span", { class: "prep-meta" }, ref ? `${ordinal(ref.level)} · ${ref.casting_time.split(",")[0]}${ref.concentration ? " · C" : ""}` : ""),
        use ? explain(h("span", { class: "prep-use" + (use.stale && on ? " stale" : "") }, use.text),
          use.stale && on ? "Not used lately: a candidate to swap out. Counts come from the Cast button." : "How often you've cast it with the Cast button, and how many long rests ago.") : h("span"));
    };
    const available = c.rule.book
      ? state.spells.filter((sp) => sp.class === c.class && !sp.always_prepared && (refSpells.get(lc(sp.name))?.level ?? 0) > 0).map((sp) => sp.name)
      : (REF.spells || []).filter((s) => s.level > 0 && s.level <= maxLevel && (s.classes || []).includes(c.listClass || c.class)).map((s) => s.name);
    const filter = prepView.filter?.[c.class] || "";
    const others = available.filter((n) => !picks.has(n) && !always.some((sp) => lc(sp.name) === lc(n)) && (!filter || lc(n).includes(lc(filter))));
    const status = [
      explain(h("b", { class: over ? "bad" : "" }, `${picks.size} of ${c.max} prepared`), `${c.class} level ${c.level}: ${c.max} prepared spells. Always-prepared spells and cantrips don't count.`),
      added.length || dropped.length ? h("span", {}, ` · ${[...dropped.map((n) => `−${n}`), ...added.map((n) => `+${n}`)].join(" ")}`) : null,
    ];
    return h("section", { class: "prep-class" },
      h("h3", {}, c.class),
      explain(h("p", { class: "hint" }, c.rule.text), "The SRD 5.2.1 rule for this class's Spellcasting feature."),
      h("p", { class: "prep-status" }, ...status),
      over ? h("p", { class: "hint warn" }, `That's more than ${c.max}: drop ${picks.size - c.max}.`) : null,
      tooMany ? h("p", { class: "hint warn" }, c.rule.onRest ? `The rules allow one swap per long rest; this is ${swaps}. Fine if you're setting up or your DM agrees.` : "The rules only allow this when you gain a level. Fine if you're levelling up or setting up.") : null,
      h("ul", { class: "prep-list" }, [...picks].sort().map((n) => row(n, true))),
      always.length ? explain(h("p", { class: "hint" }, `Always prepared (not counted): ${always.map((sp) => sp.name).join(", ")}.`), "From features such as oath or domain spells.") : null,
      h("details", { class: "prep-more", ...(picks.size < c.max || prepView.openMore?.[c.class] ? { open: "" } : {}),
        ontoggle: (e) => { (prepView.openMore ||= {})[c.class] = e.target.open; } },
        explain(h("summary", {}, c.rule.book ? `Others in your spellbook (${others.length})` : `Other ${c.listClass || c.class} spells up to ${ordinal(maxLevel)} level (${others.length})`),
          c.rule.book ? "Wizard spells on your sheet that aren't prepared: your spellbook." : `Spells you have slots for, from the ${c.listClass || c.class} list.`),
        c.rule.book ? null : h("input", { type: "search", class: "prep-filter", placeholder: "Filter…", value: filter, "aria-label": "Filter spells", "data-help": "Show only spells whose name contains this.",
          oninput: (e) => { (prepView.filter ||= {})[c.class] = e.target.value; const pos = e.target.selectionStart; renderPrepare(); const f = $("#prepare-dialog .prep-filter"); f?.focus(); f?.setSelectionRange(pos, pos); } }),
        h("ul", { class: "prep-list" }, others.map((n) => row(n, false)))));
  });
  const changed = Object.keys(prepView.picks).some((k) => prepView.picks[k].size !== prepView.start[k].size || [...prepView.picks[k]].some((n) => !prepView.start[k].has(n)));
  body.replaceChildren(...[head,
    prepView.afterRest ? h("p", { class: "hint" }, "Long rest done. Change your prepared spells now, or close this to keep them.") : null,
    ...sections,
    h("div", { class: "rest-actions" },
      h("button", { type: "button", class: "primary", ...(changed ? {} : { disabled: "" }), onclick: applyPrepare, "data-help": "Prepare these. One step: Undo (Ctrl+Z) puts the old ones back." }, "Prepare these"),
      h("button", { type: "button", onclick: () => dlg.close(), "data-help": "Keep the spells you had." }, "Cancel")),
    $("#tip")].filter(Boolean));
}

function applyPrepare() {
  const changes = [];
  for (const [cls, picks] of Object.entries(prepView.picks)) {
    for (const sp of state.spells.filter((x) => x.class === cls && !x.always_prepared && (refSpells.get(lc(x.name))?.level ?? 1) > 0)) {
      const on = picks.has(sp.name);
      if (on !== !!sp.prepared) changes.push(`${on ? "+" : "−"}${sp.name}`);
      sp.prepared = on;
    }
    for (const name of picks) {
      if (!state.spells.some((x) => x.class === cls && x.name === name)) {
        state.spells.push({ name, class: cls, prepared: true, always_prepared: false, notes: "", times_cast: 0, last_cast: 0 });
        changes.push(`+${name}`);
      }
    }
  }
  prepView = null;
  $("#prepare-dialog").close();
  labelEdit(`Prepared spells: ${changes.join(" ")}`);
  markDirty(); renderSpellcasting(); renderSpellList(); recompute();
  toast(`Prepared spells changed: ${changes.join(", ")}. Undo (Ctrl+Z) puts them back.`, 5000);
}

// A Cast button: one click when there's one way to cast it, a menu otherwise.
function castButton(sp, ref) {
  if (!ref || ref.level === 0) return null;
  const opts = castOptions(sp, ref);
  const btn = h("button", { type: "button", class: "small cast", disabled: !opts.length || undefined });
  btn.textContent = "Cast";
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    $$(".cast-menu").forEach((m) => m.remove());
    const options = castOptions(sp, ref);
    const real = options.filter((o) => !o.ritual);
    const fx = EFFECTS.find((x) => lc(x.name) === lc(ref.name) && x.targets);
    if (real.length === 1 && options.length === 1 && !fx) { castSpell(sp, ref, real[0]); return; }
    let target = "me", who = "";
    const pickBox = h("div", { class: "cast-target" });
    const drawPicker = () => fx && pickBox.replaceChildren(targetPicker(fx, target, (t) => { target = t; drawPicker(); pickBox.querySelector("input")?.focus(); }, who, (v) => { who = v; }));
    drawPicker();
    const menu = h("div", { class: "cast-menu", role: "menu" },
      fx ? pickBox : null,
      h("div", { class: "cast-menu-title" }, `Cast ${ref.name} with…`),
      options.map((o) => h("button", { type: "button", role: "menuitem", class: "cast-opt", onclick: () => { menu.remove(); castSpell(sp, ref, o, target, who); } }, o.label)));
    btn.after(menu);
    menu.querySelector(".cast-opt")?.focus();
    const close = (ev) => { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener("click", close); } };
    setTimeout(() => document.addEventListener("click", close));
    menu.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { menu.remove(); btn.focus(); } });
  });
  return explain(h("span", { class: "cast-wrap" }, btn), () => {
    const o = castOptions(sp, ref);
    return { title: `Cast ${ref.name}`, notes: [
      o.length ? `Spends ${o.length === 1 ? o[0].label : "a slot or free use you pick"} and logs it in Spell slots (Combat page), where Undo gives it back.` : `No ${ordinal(ref.level)}-level or higher slots left. A long rest restores them.`,
      EFFECTS.some((e) => lc(e.name) === lc(ref.name)) ? `It also switches on ${ref.name} in Active effects.` : null,
      EFFECTS.some((e) => lc(e.name) === lc(ref.name) && e.targets) ? "Pick who it's on first: on someone else it doesn't change your numbers." : null,
      "Rule: one spell slot per turn." ] };
  });
}

// The Spell slots card on the Combat page: slots left, and the cast log.
function renderSlotCard() {
  const box = $("#slot-card");
  if (!box) return;
  const { slots, pact } = spellSlots();
  const rows = [];
  const sync = () => { markDirty(); renderSpellcasting(); renderSpellList(); renderActions(); };
  slots.forEach((n, i) => {
    if (!n) return;
    const lvl = i + 1, used = Math.min(state.spell_slots[lvl] || 0, n);
    rows.push(h("div", { class: "slot-row" + (used >= n ? " empty" : "") },
      explain(h("span", { class: "slot-lvl" }, ordinal(lvl)), `${ordinal(lvl)}-level slots: ${n} at your level. Click a box to mark it spent or get it back.`),
      boxes(n, used, (u) => { state.spell_slots[lvl] = u; sync(); }, `${ordinal(lvl)}-level slot`),
      explain(h("span", { class: "slot-left" }, `${n - used}/${n}`), `${n - used} of ${n} ${ordinal(lvl)}-level slots left. A long rest restores them.`)));
  });
  if (pact) {
    const used = Math.min(state.spell_slots[0] || 0, pact.count);
    rows.push(h("div", { class: "slot-row" + (used >= pact.count ? " empty" : "") },
      explain(h("span", { class: "slot-lvl" }, `Pact`), `Pact Magic slots (${ordinal(pact.level)} level): back on a short or long rest.`),
      boxes(pact.count, used, (u) => { state.spell_slots[0] = u; sync(); }, "pact slot"),
      explain(h("span", { class: "slot-left" }, `${pact.count - used}/${pact.count}`), "Pact slots left.")));
  }
  const round = state.combat_round || 0;
  const slotThisRound = round > 0 && state.casts.some((c) => c.round === round && c.slot_level >= 0);
  const log = state.casts.slice(-8).reverse();
  box.replaceChildren(...[
    h("div", { class: "section-head" },
      h("h2", {}, explain(h("span", {}, "Spell slots"), "Spent slots stay marked until a long rest (pact slots: short rest). Cast buttons on your spells mark them for you.")),
      state.casts.length ? h("button", { type: "button", class: "small", onclick: undoCast }, "Undo last") : null),
    rows.length ? h("div", { class: "slot-rows" }, rows) : h("p", { class: "empty-note" }, "No spell slots at your level."),
    slotThisRound ? explain(h("p", { class: "effect-status warn" }, `Slot already spent in round ${round}: no more slotted spells this turn.`), "Rule: one spell slot per turn. Cantrips and free casts are still fine; a Reaction spell on another creature's turn is fine too.") : null,
    log.length ? h("div", { class: "cast-log" },
      explain(h("div", { class: "cast-log-head" }, `Cast since your long rest · ${state.casts.length}`), "Every spell cast with a Cast button since your last long rest, newest first. A long rest clears it."),
      log.map((c) => explain(h("div", { class: "cast-entry" }, h("b", {}, c.spell), " ", h("span", {}, castLabel(c)), c.round ? h("span", { class: "muted" }, ` · round ${c.round}`) : null),
        `${c.spell}: ${castLabel(c)}${c.round ? `, in round ${c.round}` : ", outside combat"}.`))) : null].filter(Boolean));
  // The Undo button's help depends on the last cast.
  const undo = box.querySelector(".section-head button");
  if (undo) explain(undo, () => `Undo ${state.casts.at(-1)?.spell}: give back its ${castLabel(state.casts.at(-1) || {})} and switch its effect off.`);
}

// Square slot boxes (pips, but bigger and square).
function boxes(total, used, onSet, what) {
  const row = h("span", { class: "slot-boxes" });
  for (let i = 0; i < total; i++) {
    row.append(h("button", { type: "button", class: "slot-box" + (i < used ? " on" : ""), "aria-label": `${what} ${i + 1} of ${total}${i < used ? ", spent" : ""}`,
      "data-help": i < used ? `Spent. Click to get this ${what} back (for a cast you didn't log, Undo last is better).` : `Available. Click to mark this ${what} spent without logging a spell.`,
      onclick: () => onSet(i < used ? i : i + 1) }));
  }
  return row;
}

// ---------------------------------------------------------------- combat side panel

// Round counter, concentration and saving throws: what you check between turns.
function renderCombatStatus() {
  const box = $("#combat-status");
  if (!box) return;
  const inCombat = (state.combat_round || 0) > 0;
  const conc = activeEffects().find(effectConcentration);
  const concLeft = conc ? effectState(conc.name)?.rounds_left : 0;
  box.replaceChildren(
    h("div", { class: "section-head" },
      h("h2", {}, explain(h("span", {}, inCombat ? `Round ${state.combat_round}` : "Not in combat"),
        inCombat ? "The current round of combat (about 6 seconds each; 10 rounds are a minute). Timed effects count down each round." : "Start combat to count rounds: timed effects then switch off when they run out.")),
      h("div", { class: "effect-clock" }, inCombat
        ? [h("button", { type: "button", class: "small primary", onclick: () => advanceTime(1), "data-help": "Start the next round: every timed effect loses a round, and ones that run out switch off. Dodge and Shield end now (they last until the start of your next turn)." }, "Next round"),
          h("button", { type: "button", class: "small danger-quiet", onclick: endCombat, "data-help": "Leave combat: Dodge, Shield and Rage end; longer effects keep the time they have left." }, "End")]
        : [h("button", { type: "button", class: "small primary", onclick: startCombat, "data-help": "Round 1: roll initiative. Effects then count down each round and switch off when they run out." }, "Start combat"),
          h("button", { type: "button", class: "small", onclick: () => advanceTime(10), "data-help": "One minute passes outside combat: timed effects lose 10 rounds." }, "+1 min"),
          h("button", { type: "button", class: "small", onclick: () => advanceTime(100), "data-help": "Ten minutes pass: Shield of Faith, Sacred Weapon and other 10-minute effects run out." }, "+10 min")])),
    explain(h("p", { class: "conc-line" + (conc ? " on" : "") },
      h("b", {}, "Concentration: "), conc ? `${conc.name} (${targetText(conc.name)})${concLeft ? ` · ${roundsText(concLeft)} left` : ""}` : "none"),
      conc ? `You're concentrating on ${conc.name}. When you take damage, make a Constitution save (${signed(saveBonus("con"))}${effectDice("saveDice")}): DC 10 or half the damage (rounded down), whichever is higher. The Damage button above reminds you of the DC.`
        : "Not concentrating on a spell. Switching on a concentration effect (C) shows it here."),
    h("div", { class: "roll-list saves-quick" }, ABILITIES.map((a) => explain(
      h("span", { class: "roll" + (rollReasons("save", a).fail.length ? " dis" : rollReasons("save", a).mode !== "normal" ? ` ${rollReasons("save", a).mode}` : "") + (state.saves.includes(a) ? " prof" : "") },
        `${abbr(a)} ${rollReasons("save", a).fail.length ? "fails" : signed(saveBonus(a)) + effectDice("saveDice")}`), () => saveCalc(a)))),
  );
}

// Limited uses (Channel Divinity, Lay on Hands...) as clickable circles or an
// amount, synced with the Resources page. Spell slots are in renderSlotCard.
function renderQuickUses() {
  const box = $("#quick-uses");
  if (!box) return;
  const rows = [];
  const sync = () => { markDirty(); renderResources(); renderActions(); };
  for (const r of state.resources.filter((x) => x.name && x.max > 0)) {
    const left = r.max - r.used;
    const reset = { short: "Recharges on a short or long rest.", "short-one": "One use back on a short rest, all on a long rest.", long: "Recharges on a long rest." }[r.reset] || "Recharges manually.";
    let control;
    if (r.max <= 10) {
      control = pips(r.max, r.used, (u) => { r.used = u; sync(); }, `${r.name} spent`);
    } else {
      // Pools like Lay on Hands: spend or regain an amount.
      const amount = h("input", { type: "number", min: "1", max: String(r.max), placeholder: "amt", "aria-label": `${r.name} amount`, "data-help": `How much of ${r.name} to spend or restore.` });
      const change = (sign) => {
        const n = parseInt(amount.value, 10) || 0;
        if (n <= 0) return;
        r.used = Math.max(0, Math.min(r.max, r.used + sign * n));
        sync();
      };
      control = h("span", { class: "pool" },
        explain(h("b", {}, `${left}/${r.max}`), `${left} of ${r.max} left. ${reset}`), amount,
        h("button", { type: "button", class: "small", onclick: () => change(1), "data-help": "Spend that much from the pool." }, "Spend"),
        h("button", { type: "button", class: "small", onclick: () => change(-1), "data-help": "Put that much back (a correction)." }, "+"));
    }
    rows.push(h("div", { class: "use-row" + (left <= 0 ? " empty" : "") }, explain(h("span", {}, r.name), `${r.name}: ${left} of ${r.max} left. ${reset} Edit it on the Resources page.`), control));
  }
  box.replaceChildren(...(rows.length ? rows : [h("p", { class: "empty-note" }, "No tracked uses. Add Channel Divinity, Rage and the like on the Resources page.")]));
}

// Drawer view for text the page already has (features from the sheet).
function openText(title, kind, text) {
  $("#drawer-kind").textContent = kind || "Feature";
  $("#drawer-title").textContent = title;
  $("#drawer-meta").replaceChildren();
  $("#drawer-body").innerHTML = `<div class="rules">${rulesHTML(text)}</div>`;
  $("#drawer").hidden = false;
}

// ---------------------------------------------------------------- senses & defenses

// Read from species, lineage and feature text: darkvision range, damage
// resistances and immunities, and Advantage on saves against conditions.
function defenses() {
  const out = { darkvision: 0, darkFrom: "", resist: [], immune: [], advantage: [] };
  const sp = refSpecies.get(lc(state.species));
  if (sp?.darkvision) { out.darkvision = sp.darkvision; out.darkFrom = sp.name; }
  for (const f of allFeatures()) {
    const t = f.text || "";
    const dv = t.match(/Darkvision with a range of (\d+) feet/i);
    if (dv && Number(dv[1]) > out.darkvision) { out.darkvision = Number(dv[1]); out.darkFrom = f.name; }
    for (const m of t.matchAll(/\bResistance to ([A-Z]\w+)(?: and ([A-Z]\w+))? damage/g)) {
      for (const type of [m[1], m[2]].filter(Boolean)) out.resist.push({ type, from: f.name });
    }
    for (const m of t.matchAll(/\bImmunity to (?:the )?([A-Z]\w+)/g)) out.immune.push({ type: m[1], from: f.name });
    for (const m of t.matchAll(/Advantage on saving throws (?:you make )?to (?:avoid or end|avoid|end) the ([A-Z]\w+) condition/g)) out.advantage.push({ type: m[1], from: f.name });
  }
  if (conditionOn("Petrified")) {
    out.resist.push({ type: "All damage", from: "Petrified" });
    out.immune.push({ type: "Poisoned", from: "Petrified" });
  }
  for (const e of myEffects()) {
    for (const type of e.resist || []) out.resist.push({ type, from: `${e.name} (active)` });
    for (const type of e.immune || []) out.immune.push({ type, from: `${e.name} (active)` });
  }
  const uniq = (list) => [...new Map(list.map((x) => [x.type, x])).values()];
  return { ...out, resist: uniq(out.resist), immune: uniq(out.immune), advantage: uniq(out.advantage) };
}

function renderDefenses() {
  const box = $("#defenses");
  if (!box) return;
  const d = defenses();
  const row = (label, value, help) => explain(h("div", { class: "def-row" }, h("span", { class: "def-label" }, label), h("span", {}, value)), help);
  const list = (items, verb) => items.length
    ? items.map((x, i) => [i ? ", " : "", explain(h("span", {}, x.type), `${verb} (from ${x.from}).`)]).flat()
    : h("span", { class: "muted" }, "none");
  box.replaceChildren(
    row("Darkvision", d.darkvision ? `${d.darkvision} ft` : h("span", { class: "muted" }, "none"),
      d.darkvision ? `From ${d.darkFrom}: within ${d.darkvision} ft you see in darkness as if it were dim light, and dim light as if bright, in shades of gray.` : "You need light to see. In darkness you are effectively Blinded."),
    row("Passive Perception", passiveScore("Perception", "wis"), "What you notice without rolling. Hover the number on the Skills & saves page for the math."),
    row("Resistances", list(d.resist, "Resistance: you take half damage of this type"), "Damage types you take half damage from."),
    row("Immunities", list(d.immune, "Immunity"), "Damage types or conditions that don't affect you."),
    row("Advantage on saves vs", list(d.advantage, "Advantage on saving throws to avoid or end this condition"), "Conditions you resist with Advantage on the saving throw."),
  );
}

// ---------------------------------------------------------------- theme and portrait

// The sheet takes the colors of the main class: the highest level, the
// first listed on a tie (see the [data-theme] rules in sheet.css).
function mainClass() {
  return state.classes.filter((c) => c.class).reduce((best, c) => (!best || (Number(c.level) || 0) > (Number(best.level) || 0) ? c : best), null);
}

function applyTheme() {
  const main = mainClass();
  document.body.dataset.theme = main ? lc(main.class) : "";
  $("#hero-meta").replaceChildren(...[
    state.title ? explain(h("span", {}, state.title), "Title or rank (Origin card below).") : null,
    state.deity ? explain(h("span", {}, `${state.title ? " · " : ""}Serves ${state.deity}`), "Deity (Origin card below).") : null,
  ].filter(Boolean));
}

const PORTRAIT_MAX = 900; // longest side in pixels after downscaling

// Read an image file, downscale it to PORTRAIT_MAX and re-encode it as JPEG
// so it fits in the sheet file.
function loadPortrait(file) {
  if (!file || !file.type.startsWith("image/")) { toast("That isn't an image file."); return; }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, PORTRAIT_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = h("canvas", { width: Math.round(img.naturalWidth * scale), height: Math.round(img.naturalHeight * scale) });
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    state.portrait = canvas.toDataURL("image/jpeg", 0.86);
    markDirty(); renderPortrait(); renderSummary();
    toast(`Portrait set (${canvas.width}×${canvas.height}, ${Math.round(state.portrait.length * 0.75 / 1024)} KB). Save to keep it.`);
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast("Couldn't read that image."); };
  img.src = url;
}

function choosePortrait() {
  const input = h("input", { type: "file", accept: "image/*", onchange: () => loadPortrait(input.files[0]) });
  input.click();
}

function showPortrait() {
  const dlg = h("dialog", { class: "lightbox", onclick: () => dlg.close(), onclose: () => dlg.remove() },
    h("img", { src: state.portrait, alt: `Portrait of ${state.name || "the character"}` }));
  document.body.append(dlg);
  dlg.showModal();
}

// A text prompt for an image generator, built from the sheet.
function portraitPrompt() {
  const cls = state.classes.filter((c) => c.class).map((c) => `${c.subclass ? `${c.subclass} ` : ""}${c.class}`).join(" / ");
  const gear = state.items.filter((it) => it.equipped).map((it) => it.notes ? `${it.name} (${it.notes})` : it.name);
  return [
    `Fantasy character portrait, painterly and realistic, dramatic natural light, three-quarter view, no text or lettering.`,
    `${state.name || "The character"}: a ${[state.species, state.lineage].filter(Boolean).join(" ")} ${cls || "adventurer"}${state.background ? `, formerly a ${lc(state.background)}` : ""}.`,
    state.title ? `Known as ${state.title}.` : "",
    state.deity ? `Devoted to ${state.deity}.` : "",
    state.appearance ? `Appearance: ${state.appearance.replace(/\s+/g, " ").trim()}` : "",
    gear.length ? `Equipment: ${gear.join("; ")}.` : "",
  ].filter(Boolean).join(" ");
}

async function copyPrompt() {
  const text = portraitPrompt();
  try {
    await navigator.clipboard.writeText(text);
    toast("Image prompt copied. Paste it into an image generator, then add the picture here.");
  } catch {
    openText("Portrait prompt", "Prompt", text);
  }
}

function renderPortrait() {
  const box = $("#portrait");
  if (!box) return;
  const has = !!state.portrait;
  const frame = h("button", {
    type: "button", class: "portrait-frame" + (has ? "" : " empty"),
    "data-help": has ? "Click to view full size. Drop or paste another image to replace it." : "Click to choose an image, or drop or paste one here. It is resized to fit and saved with the character.",
    onclick: () => (has ? showPortrait() : choosePortrait()),
    ondragover: (e) => { e.preventDefault(); frame.classList.add("drop"); },
    ondragleave: () => frame.classList.remove("drop"),
    ondrop: (e) => { e.preventDefault(); frame.classList.remove("drop"); loadPortrait(e.dataTransfer.files[0]); },
  }, has ? h("img", { src: state.portrait, alt: `Portrait of ${state.name || "the character"}` }) : "Add a portrait\n(click, drop or paste)");
  box.replaceChildren(frame, h("div", { class: "portrait-actions" },
    h("button", { type: "button", class: "small", onclick: choosePortrait, "data-help": "Pick an image file. Large images are scaled down (longest side 900 px) and stored as JPEG." }, has ? "Replace" : "Choose image"),
    explain(h("button", { type: "button", class: "small", onclick: copyPrompt }, "Copy prompt"), () => ({ title: "Image prompt",
      notes: ["Copies a description built from the sheet (species, class, title, deity, Appearance on the Story page, equipped gear) to paste into an image generator.", portraitPrompt()] })),
    has ? h("button", { type: "button", class: "small danger-quiet", onclick: () => { state.portrait = ""; markDirty(); renderPortrait(); renderSummary(); }, "data-help": "Remove the portrait (Save to make it permanent)." }, "Remove") : null));
}

// ---------------------------------------------------------------- summary bar

// The numbers you need every turn, on every page. Each one opens its page.
function renderSummary() {
  const box = $("#summary");
  if (!box) return;
  const item = (page, label, value, calc, cls = "") => explain(h("button", {
    type: "button", class: `sum-item ${cls}`, onclick: () => showPage(page),
  }, h("span", { class: "sum-value" }, value), h("span", { class: "sum-label" }, label)), calc);
  const max = state.max_hp || 0, cur = state.current_hp || 0;
  const pct = max ? Math.max(0, Math.min(1, cur / max)) : 0;
  const hp = item("combat", "Hit points", h("span", {}, `${cur}`, state.temp_hp ? h("small", {}, ` +${state.temp_hp}`) : null, h("small", {}, ` / ${max}`)), hpSummaryCalc, "hp");
  hp.append(h("span", { class: "sum-bar" }, h("span", { style: `width:${pct * 100}%;background:${hpColor(pct)}` })));
  const items = [
    explain(h("button", { type: "button", class: "sum-name", onclick: () => showPage("character") },
      state.portrait ? h("img", { class: "sum-avatar", src: state.portrait, alt: "" }) : null,
      h("span", { class: "sum-name-text" },
        h("span", { class: "sum-title" }, state.name || "Unnamed"),
        h("span", { class: "sum-label" }, $("#class-line")?.textContent.split(" · Next")[0] || ""))), levelCalc),
    hp,
    item("combat", "Armor class", computeAC().ac, () => computeAC().calc),
    item("combat", "Initiative", signed(initiative()), initiativeCalc),
    item("combat", "Speed", `${effectiveSpeed().speed} ft`, () => effectiveSpeed().calc),
    item("abilities", "Proficiency", signed(profBonus()), profCalc),
    item("skills", "Passive Perc.", passiveScore("Perception", "wis"), () => passiveCalc("Perception", "wis")),
  ];
  const caster = casters()[0];
  if (caster) {
    const m = abilityMod(caster.ability), pb = profBonus();
    items.push(item("spells", "Spell DC", 8 + pb + m, () => ({
      title: `${caster.class} spell save DC`, formula: `8 + proficiency bonus + ${ABILITY_NAMES[caster.ability]} modifier`,
      rows: [["Base", 8], ["Proficiency bonus", signed(pb)], [`${ABILITY_NAMES[caster.ability]} modifier`, signed(m)]], total: 8 + pb + m,
      notes: [`Spell attack: ${signed(pb + m - d20Penalty())}.`],
    })));
  }
  const pools = hitDicePools();
  if (pools.length) {
    items.push(item("rolls", "Hit dice", pools.map((p) => `${p.total - p.used}d${p.die}`).join(" "), () => ({
      title: "Hit Dice left", rows: pools.map((p) => [`d${p.die}`, `${p.total - p.used} of ${p.total}`]),
      notes: [`Spend them on a short rest: each heals the roll + Con (${signed(abilityMod("con"))}).`],
    })));
  }
  if (state.combat_round > 0) {
    items.push(item("combat", "Combat", `Round ${state.combat_round}`, "In combat. Next round and End are on the Combat page, below HP and AC; timed effects count down each round.", "flag"));
  }
  const conds = conditionsInPlay();
  if (conds.length) {
    items.push(item("combat", conds.length === 1 ? "Condition" : "Conditions", conds.filter((c) => !c.from || c.from === "at 0 HP").map((c) => c.name).join(", "), () => ({
      title: "Conditions", rows: conds.map((c) => [condLabel(c), ""]), notes: conds.map((c) => `${c.name}: ${c.text}`),
    }), "flag bad"));
  }
  const fx = activeEffects();
  if (fx.length) {
    items.push(item("combat", "Active", fx.map((e) => e.name + (onMe(e) ? "" : " (ally)")).join(", "), () => ({
      title: "Active effects", rows: fx.map((e) => [e.name, `${activeLabel(e.name)}: ${onMe(e) ? effectSummary(e) : "not counted on your sheet"}${effectState(e.name)?.rounds_left ? ` · ${roundsText(effectState(e.name).rounds_left)} left` : ""}${shouldBeOff(e).length ? " · should be off" : ""}`]),
      notes: ["Effects on you are already included in the numbers on the sheet. Switch them off on the Combat page."] }), fx.some((e) => shouldBeOff(e).length) ? "bad" : "flag"));
  }
  if (state.inspiration) items.push(item("abilities", "Inspiration", "★", "You have Heroic Inspiration: reroll any one die, then use the new roll.", "flag"));
  if (state.exhaustion) {
    items.push(item("combat", "Exhaustion", state.exhaustion, `Exhaustion level ${state.exhaustion}: −${d20Penalty()} to every d20 test and −${5 * state.exhaustion} ft speed, already applied to the numbers on the sheet. A long rest removes one level.`, "bad"));
  }
  box.replaceChildren(...items);
}

// ---------------------------------------------------------------- search

// Ripgrep-style live search over everything on the sheet (every page,
// field values, collapsed features, notes) and over the rules text.
//   fire bolt  every word must match   Fire  smart case   /\dd\d+/  regex

function parseQuery(q) {
  q = q.trim();
  if (!q) return null;
  let pats;
  if (q.length >= 2 && q.startsWith("/")) {
    const p = q.slice(1).replace(/\/$/, "");
    if (!p) return null;
    pats = [p];
  } else {
    pats = q.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  }
  const flags = /[A-Z]/.test(q.replace(/\\./g, "")) ? "" : "i";
  try {
    const all = pats.map((p) => new RegExp(p, flags));
    return { all, any: new RegExp(pats.map((p) => `(?:${p})`).join("|"), flags + "g") };
  } catch (e) {
    return { error: e.message.replace(/^Invalid regular expression: /, "") };
  }
}

const queryMatches = (q, ...texts) => q.all.every((re) => texts.some((t) => re.test(t)));

// The text around the first match on its line, about `width` characters.
function snippetOf(q, text, width = 110) {
  q.any.lastIndex = 0;
  const m = q.any.exec(text);
  const at0 = m ? m.index : 0;
  const start = text.lastIndexOf("\n", at0 - 1) + 1;
  const nl = text.indexOf("\n", at0);
  const line = text.slice(start, nl < 0 ? text.length : nl);
  const at = at0 - start;
  let from = 0;
  if (at > width / 2) { from = at - Math.floor(width / 3); while (from < at && line[from - 1] !== " ") from++; }
  const to = Math.min(line.length, from + width);
  return (from > 0 ? "…" : "") + line.slice(from, to).trim() + (to < line.length ? "…" : "");
}

// Text with every match wrapped in <mark>.
function highlight(q, text) {
  const out = [];
  let last = 0;
  q.any.lastIndex = 0;
  for (const m of text.matchAll(q.any)) {
    if (!m[0]) break;
    out.push(text.slice(last, m.index), h("mark", {}, m[0]));
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

// One searchable "line" per row-like element: a table row, an action, a
// skill, a paragraph of feature text. Smaller pieces belong to the closest one.
const SEARCH_ROW = "tr, li, summary, .act-row, .def-row, .effect-row, .ability, .pill, .turn-chip, .resource, .spell-row, " +
  ".class-row, .hd-row, .caster > div, .slot, .check-ability, .custom-feature, .feature-text p, .rules p, .stat, label, h2, h3, p, .class-line, .hero-meta";
let searchIndex = null; // [{ page, el, text, context, control, line }]

function buildSearchIndex() {
  const units = [];
  const pageNames = Object.fromEntries($$(".pages button").map((b) => [b.dataset.page, b.textContent.trim()]));
  for (const page of $$(".page")) {
    const name = page.id.replace("page-", "");
    const byEl = new Map();
    const add = (el, text) => {
      if (!text) return;
      if (!byEl.has(el)) byEl.set(el, []);
      byEl.get(el).push(text);
    };
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: (n) => (n.nodeType === 1 && n.matches("script, option, .sum-bar, .effect-switch, canvas") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    for (let n = walker.currentNode; n; n = walker.nextNode()) {
      if (n.nodeType === 3) {
        const t = n.textContent.replace(/\s+/g, " ").trim();
        if (t && n.parentElement) add(n.parentElement.closest(SEARCH_ROW) || n.parentElement, t);
      } else if (n.matches("textarea")) {
        // Long text fields: every line is its own result, like a file in rg.
        const label = n.closest("label")?.querySelector("span")?.textContent.trim() || n.getAttribute("aria-label") || "Text";
        let pos = 0;
        for (const line of n.value.split("\n")) {
          if (line.trim()) units.push({ page: name, pageName: pageNames[name], el: n, control: n, text: line.trim(), context: label, range: [pos, pos + line.length] });
          pos += line.length + 1;
        }
      } else if (n.matches("input:not([type=checkbox]):not([type=file]):not([type=hidden]), select")) {
        const v = n.matches("select") ? n.selectedOptions[0]?.textContent : n.value;
        if (v && v !== "—") add(n.closest(SEARCH_ROW) || n, String(v));
      }
    }
    for (const [el, parts] of byEl) {
      const text = [...new Set(parts)].join(" ");
      const card = el.closest(".card");
      const context = card?.querySelector("h2")?.firstChild?.textContent?.trim() || card?.querySelector("h2")?.textContent.trim() || "";
      units.push({ page: name, pageName: pageNames[name], el, text, context: context === text ? "" : context,
        control: el.matches("input, select") ? el : el.querySelector?.("input:not([type=checkbox]), select") || null });
    }
  }
  return units;
}

function searchSheet(q) {
  if (!searchIndex) searchIndex = buildSearchIndex();
  const hits = searchIndex.filter((u) => queryMatches(q, u.text));
  // Headings and names first, then by page order.
  return hits.sort((a, b) => (b.el.matches("h2, h3, summary, .act-row, .class-line") - a.el.matches("h2, h3, summary, .act-row, .class-line")));
}

// Rules: the file's rules texts, as search documents built on the first
// search (and again after the rules data changes).
let offlineDocs = null, offlineDocsFor = null;
const SEARCH_KINDS = new Set(["spells", "items", "feats", "species", "backgrounds", "conditions", "skills", "optional_features", "weapon_masteries", "languages"]);
async function searchRules(query, q) {
  if (offlineDocsFor !== OFFLINE) {
    offlineDocsFor = OFFLINE;
    offlineDocs = [
      ...Object.entries(OFFLINE.refs || {}).filter(([key]) => SEARCH_KINDS.has(key.split("/")[0]))
        .map(([key, row]) => ({ kind: key.split("/")[0], name: row.name, text: row.text || "" })),
      ...(OFFLINE.class_features || []).map((f) => ({ kind: "class_features", name: f.name, text: f.text || "", extra: `${f.class}${f.subclass ? ` (${f.subclass})` : ""} ${f.level}` })),
    ];
  }
  const hits = offlineDocs.filter((d) => queryMatches(q, d.name, d.text))
    .map((d) => ({ ...d, snippet: snippetOf(q, d.text, 140), score: q.all.filter((re) => re.test(d.name)).length }))
    .sort((a, b) => b.score - a.score || a.name.length - b.name.length);
  return { total: hits.length, hits: hits.slice(0, 40), local: true };
}

const searchUI = { results: [], active: -1, rules: null, timer: 0 };

function renderSearch(query) {
  const panel = $("#search-results");
  const input = $("#search");
  const q = parseQuery(query);
  if (!q) { closeSearch(false); return; }
  panel.hidden = false;
  input.setAttribute("aria-expanded", "true");
  if (q.error) {
    panel.replaceChildren(h("p", { class: "search-empty" }, `Regex error: ${q.error}`));
    return;
  }
  const sheetHits = searchSheet(q);
  const rules = searchUI.rules?.query === query ? searchUI.rules : null;
  const items = [];
  const row = (kind, label, ctx, text, open, name = null) => {
    const id = `sr-${items.length}`;
    items.push({ id, open });
    return h("div", { class: "search-row", id, role: "option", "aria-selected": "false",
      onmousedown: (e) => e.preventDefault(), onclick: () => { open(); closeSearch(true); },
      onmousemove: () => setSearchActive(items.findIndex((x) => x.id === id)) },
      h("span", { class: `search-tag ${kind}` }, label),
      h("span", { class: "search-text" }, ctx ? h("span", { class: "search-ctx" }, ctx) : null,
        name ? [h("b", {}, highlight(q, name)), text ? " — " : ""] : null, h("span", {}, highlight(q, text))));
  };
  const SHOW = 60;
  const sheetRows = sheetHits.slice(0, SHOW).map((u) => row("sheet", u.pageName, u.context, snippetOf(q, u.text, 120), () => jumpTo(u)));
  const sections = [
    h("div", { class: "search-head" }, `On the sheet · ${sheetHits.length}${sheetHits.length > SHOW ? ` (first ${SHOW})` : ""}`),
    ...(sheetRows.length ? sheetRows : [h("p", { class: "search-empty" }, "No matches on the sheet.")]),
    h("div", { class: "search-head" }, `Rules${rules ? ` · ${rules.total}${rules.total > rules.hits.length ? ` (first ${rules.hits.length})` : ""}` : ""}${rules?.local ? " · texts in this file" : ""}`),
  ];
  if (!rules) sections.push(h("p", { class: "search-empty" }, "Searching…"));
  else if (rules.error) sections.push(h("p", { class: "search-empty" }, rules.error));
  else if (!rules.hits.length) sections.push(h("p", { class: "search-empty" }, "No matches in the rules."));
  else {
    for (const r of rules.hits) {
      const label = r.kind === "class_features" ? "Feature" : KIND_LABELS[r.kind] || r.kind;
      sections.push(row("rules", label, r.extra || "", r.snippet || "",
        () => (r.kind === "class_features" ? openText(r.name, `Class feature · ${r.extra}`, r.text) : openRef(r.kind, r.name)), r.name));
    }
  }
  sections.push(h("div", { class: "search-foot" }, "↑↓ move · Enter open · Esc close · words match anywhere · Capitals = case-sensitive · /regex/"));
  panel.replaceChildren(...sections);
  searchUI.results = items;
  setSearchActive(items.length ? 0 : -1);
}

function setSearchActive(i) {
  const { results } = searchUI;
  if (searchUI.active >= 0) $(`#${results[searchUI.active]?.id}`)?.setAttribute("aria-selected", "false");
  searchUI.active = i;
  const el = i >= 0 ? $(`#${results[i].id}`) : null;
  el?.setAttribute("aria-selected", "true");
  el?.scrollIntoView({ block: "nearest" });
  $("#search").setAttribute("aria-activedescendant", el ? el.id : "");
}

function onSearchInput() {
  const query = $("#search").value;
  renderSearch(query);
  clearTimeout(searchUI.timer);
  const q = parseQuery(query);
  if (!q || q.error) return;
  searchUI.timer = setTimeout(async () => {
    try {
      searchUI.rules = { query, ...(await searchRules(query, q)) };
    } catch (e) {
      if (e.name === "AbortError") return;
      searchUI.rules = { query, error: `Rules search failed: ${e.message}` };
    }
    if ($("#search").value === query) {
      const keep = searchUI.active;
      renderSearch(query);
      if (keep > 0 && keep < searchUI.results.length) setSearchActive(keep);
    }
  }, 60);
}

function closeSearch(clear) {
  $("#search-results").hidden = true;
  $("#search").setAttribute("aria-expanded", "false");
  if (clear) { $("#search").value = ""; $("#search").blur(); }
}

// Go to a sheet result: open its page, unfold any feature around it,
// scroll to it and flash it. Pages that re-render (Actions) are re-indexed.
function jumpTo(u) {
  showPage(u.page);
  let el = u.el;
  if (!el.isConnected) {
    searchIndex = buildSearchIndex();
    el = searchIndex.find((x) => x.page === u.page && x.text === u.text)?.el;
    if (!el) return;
  }
  for (let d = el.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
  requestAnimationFrame(() => {
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.remove("search-flash");
    void el.offsetWidth; // restart the animation
    el.classList.add("search-flash");
    setTimeout(() => el.classList.remove("search-flash"), 2000);
    if (u.control) {
      u.control.focus({ preventScroll: true });
      if (u.range && u.control.setSelectionRange) u.control.setSelectionRange(...u.range);
    }
  });
}

function initSearch() {
  const input = $("#search");
  input.addEventListener("input", onSearchInput);
  input.addEventListener("focus", () => { searchIndex = null; if (input.value.trim()) onSearchInput(); });
  input.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== input) closeSearch(false); }, 120));
  input.addEventListener("keydown", (e) => {
    const n = searchUI.results.length;
    if (e.key === "ArrowDown" && n) { e.preventDefault(); setSearchActive((searchUI.active + 1) % n); }
    else if (e.key === "ArrowUp" && n) { e.preventDefault(); setSearchActive((searchUI.active - 1 + n) % n); }
    else if (e.key === "Enter" && searchUI.active >= 0 && !$("#search-results").hidden) {
      e.preventDefault();
      searchUI.results[searchUI.active].open();
      closeSearch(true);
    } else if (e.key === "Escape") { e.stopPropagation(); closeSearch(true); }
  });
  // The index is rebuilt after anything on the sheet changes.
  new MutationObserver(() => { searchIndex = null; }).observe($(".layout"), { childList: true, subtree: true, characterData: true });
  document.addEventListener("input", (e) => { if (e.target !== input) searchIndex = null; });
  // "/" or Ctrl+K from anywhere outside a text field.
  document.addEventListener("keydown", (e) => {
    const typing = e.target.closest?.("input, textarea, select, [contenteditable]");
    if ((e.key === "/" && !typing && !e.ctrlKey && !e.metaKey) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
      e.preventDefault();
      input.focus();
      input.select();
    }
  });
}

// ---------------------------------------------------------------- pages

// Pages that were merged into others (old links and saved tabs).
const PAGE_ALIASES = { actions: "combat", health: "combat" };

function showPage(name) {
  name = PAGE_ALIASES[name] || name;
  if (!$(`#page-${name}`)) name = "character";
  document.body.dataset.page = name;
  for (const b of $$(".pages button")) {
    b.setAttribute("aria-selected", String(b.dataset.page === name));
    if (b.dataset.page === name && b.parentElement.scrollWidth > b.parentElement.clientWidth) b.scrollIntoView({ block: "nearest", inline: "center" });
  }
  for (const p of $$(".page")) p.hidden = p.id !== `page-${name}`;
  localStorage.setItem("tome-page", name);
  if (name === "combat" || name === "rolls") renderActions(); // pips and toggles elsewhere don't trigger a full recompute
  if (location.hash.slice(1) !== name) history.replaceState(null, "", `#${name}`);
  hideTip();
  window.scrollTo({ top: 0 });
}

// ---------------------------------------------------------------- render all

// Everything derived from state that has no text inputs of its own.
function recompute() {
  for (const a of ABILITIES) {
    const m = $(`#mod-${a}`);
    if (m) m.textContent = signed(abilityMod(a));
  }
  $("#prof-bonus").textContent = signed(profBonus());
  renderClassLine();
  applyTheme();
  renderSaves();
  renderSkills();
  $("#ac").textContent = computeAC().ac;
  renderArmorWarnings();
  $("#initiative").textContent = signed(initiative());
  renderHPBar();
  renderHitDice();
  renderSpellcasting();
  renderCarry();
  renderSummary();
  renderActions();
  renderDefenses();
  updateOrigins();
}

function renderAll() {
  document.title = `${state.name || "Unnamed"} — Tome`;
  renderIdentityOptions();
  renderAbilities();
  renderOrigins();
  renderPortrait();
  renderCurrency();
  fillFields();
  renderClasses();
  renderProficiencies();
  renderDeathSaves();
  renderResources();
  renderCustomFeatures();
  renderItems();
  renderSpellList();
  renderJournal();
  recompute();
  renderAutoFeatures();
}

// A portrait is an image kept in the file (loadPortrait makes a JPEG data
// URL). Anything else, such as a web address in a sheet someone sent you, is
// dropped: opening a sheet never contacts a server.
const PORTRAIT = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/;

function normalize(c) {
  if (typeof c.portrait !== "string" || !PORTRAIT.test(c.portrait)) c.portrait = "";
  for (const k of ["classes", "saves", "conditions", "money_log", "journal", "skills", "proficiencies", "items", "spells", "resources", "features"]) c[k] ||= [];
  c.spell_slots ||= {};
  c.hit_dice_used ||= {};
  c.casts ||= [];
  c.effects = (c.effects || []).map((x) => (typeof x === "string" ? { name: x, rounds_left: 0 } : x));
  if (!c.ability_origins || Array.isArray(c.ability_origins)) c.ability_origins = {};
  return c;
}

// ---------------------------------------------------------------- init

function init() {
  state = normalize(state);
  BEFORE ||= JSON.parse(JSON.stringify(state));
  document.title = `${state.name || "Character"} — Tome`;
  $("#btn-export").addEventListener("click", (e) => {
    e.preventDefault();
    download(`${fileBase()}.json`, "application/json", JSON.stringify(state, null, 2));
  });
  $("#btn-export").title = "Download the current character as JSON";
  $("#btn-save").dataset.help = window.showSaveFilePicker
    ? "Save into this file (Ctrl+S). The first time, pick where it goes; after that it saves in place, and autosaves."
    : "Download an updated copy of this file (Ctrl+S). Chrome, Edge and Brave can save in place instead.";
  // The file this character was saved to before, if this browser remembers it.
  if (!fileHandle) rememberedFile().then((h) => { if (h && !fileHandle) { fileHandle = h; setSaveTarget(`→ ${h.name}`, `Saves go to ${h.name}. The browser may ask once per visit before writing.`); } });
  else setSaveTarget(`→ ${fileHandle.name}`, `Saves go to ${fileHandle.name}. The browser may ask once per visit before writing.`);
  $("#btn-rules").addEventListener("click", openRules);

  fillOptions();

  $("#btn-save").addEventListener("click", () => save());
  $("#btn-undo").addEventListener("click", undo);
  $("#btn-redo").addEventListener("click", redo);
  $("#btn-history").addEventListener("click", openHistory);
  const auto = $("#autosave");
  auto.checked = autosaveWanted();
  auto.addEventListener("change", () => { localStorage.setItem("tome-autosave", auto.checked ? "on" : "off"); if (auto.checked && dirty) scheduleAutosave(); });
  $("#btn-long-rest").addEventListener("click", () => openRest("long"));
  $("#btn-short-rest").addEventListener("click", () => openRest("short"));
  $("#btn-damage").addEventListener("click", () => changeHP("damage"));
  $("#btn-heal").addEventListener("click", () => changeHP("heal"));
  $("#hp-amount").addEventListener("keydown", (e) => { if (e.key === "Enter") changeHP(e.shiftKey ? "heal" : "damage"); });
  $("#btn-add-class").addEventListener("click", () => {
    state.classes.push({ class: "", subclass: "", level: 1 });
    markDirty(); renderClasses();
  });
  $("#btn-add-resource").addEventListener("click", () => {
    state.resources.push({ name: "", max: 1, used: 0, reset: "long" });
    markDirty(); renderResources();
    $$("#resources .r-name").at(-1)?.focus();
  });
  $("#btn-add-feature").addEventListener("click", addFeature);
  $("#feat-add").addEventListener("keydown", (e) => { if (e.key === "Enter") addFeature(); });
  $("#btn-add-item").addEventListener("click", addItem);
  $("#btn-buy").addEventListener("click", () => openTrade("buy"));
  $("#btn-sell").addEventListener("click", () => openTrade("sell"));
  $("#btn-loot").addEventListener("click", () => openTrade("loot"));
  $("#btn-new-session").addEventListener("click", newSession);
  $("#btn-journal-md").addEventListener("click", () => download(`${fileBase()} journal.md`, "text/markdown", journalMarkdown()));
  $("#item-add").addEventListener("keydown", (e) => { if (e.key === "Enter") addItem(); });
  $("#btn-add-spell").addEventListener("click", addSpell);
  $("#spell-add").addEventListener("keydown", (e) => { if (e.key === "Enter") addSpell(); });
  $("#spell-add-class").addEventListener("input", (e) => { e.target.dataset.chosen = "1"; updateSpellOptions(); });
  $("#drawer-close").addEventListener("click", () => { $("#drawer").hidden = true; });

  // Static explanations for the derived numbers that live in the HTML.
  explain($("#prof-bonus"), profCalc);
  explain($("#ac"), () => computeAC().calc);
  explain($("#initiative"), initiativeCalc);
  explain($("#speed-effective"), () => effectiveSpeed().calc);
  explain($("#max-hp-label"), hpCalc);
  initTips();
  initSearch();
  watchHPEdits();

  const nav = $$(".pages button");
  nav.forEach((b, i) => {
    b.addEventListener("click", () => showPage(b.dataset.page));
    b.addEventListener("keydown", (e) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = nav[(i + step + nav.length) % nav.length];
      next.focus(); showPage(next.dataset.page);
    });
  });
  showPage(location.hash.slice(1) || localStorage.getItem("tome-page") || "character");
  window.addEventListener("hashchange", () => showPage(location.hash.slice(1)));
  // #skills is a page, but also the id of the skills list: the browser
  // would scroll down to it when the page loads.
  window.addEventListener("load", () => { if ($(`#page-${PAGE_ALIASES[location.hash.slice(1)] || location.hash.slice(1)}`)) window.scrollTo({ top: 0 }); }, { once: true });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); save(); }
    // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y undo the sheet, except inside a text field
    // (which has its own undo) or while a dialog is open.
    const typing = e.target.closest?.("input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, select, [contenteditable]");
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !typing && !$("dialog[open]")) {
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redo(); }
    }
    if (e.key === "Escape") { $("#drawer").hidden = true; hideTip(); }
  });
  // Paste an image anywhere on the Character page to use it as the portrait.
  document.addEventListener("paste", (e) => {
    if ($("#page-character").hidden) return;
    const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith("image/"));
    if (file) { e.preventDefault(); loadPortrait(file); }
  });
  window.addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });

  applySettings();
  $("#btn-settings").addEventListener("click", openSettings);
  // Phones: the less used top-bar buttons live in the ⋯ menu.
  const more = $("#btn-more"), menu = $("#toolbar-more");
  const setMore = (open) => { menu.classList.toggle("open", open); more.setAttribute("aria-expanded", String(open)); };
  more.addEventListener("click", (e) => { e.stopPropagation(); hideTip(); setMore(!menu.classList.contains("open")); });
  menu.addEventListener("click", (e) => { if (e.target.closest("button, a")) setMore(false); });
  document.addEventListener("click", (e) => { if (!e.target.closest("#toolbar-more")) setMore(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMore(false); });
  renderAll();
  undoBase = snapState();
  updateUndoButtons();
  markClean(state.updated_at ? `Saved ${state.updated_at.slice(0, 16)}` : "Saved");
  loadClassFeatures();
  loadOriginTexts();
  renderAttribution();
  if (rulesProblem) toast(`This sheet's rules data failed a check, so it opened without it (${rulesProblem}). Choose the files again with ${RULES_BUTTON}.`, 12000);
  else if (REF.empty) toast(`This sheet has no rules data: add some with ${RULES_BUTTON}.`, 8000);
}

// The menus that offer rules items, feats and features by name.
function fillOptions() {
  $("#item-options").replaceChildren(...(REF.items || []).map((i) => h("option", { value: i.name }, i.type_name || "")));
  $("#feat-options").replaceChildren(
    ...(REF.feats || []).map((f) => h("option", { value: f.name }, `${f.category || ""} feat`)),
    ...(REF.optional_features || []).map((f) => h("option", { value: f.name }, f.kind || "")));
}

// The footer note for the rules data: each source's title and license, and
// the attribution its license requires.
function renderAttribution() {
  $("#attribution").replaceChildren(...SOURCES.map((s) => h("p", { class: "attribution" },
    `Rules data: ${s.title} (${s.license}).${s.attribution ? ` ${s.attribution}` : ""}`)));
}

// ---------------------------------------------------------------- rules data
// Reading data files the person picks (docs/data-format.md): every problem
// is shown, and nothing changes unless they all pass.

async function readRulesFiles(files) {
  const read = await Promise.all([...files].map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
  return Rules.load(read);
}

const problemList = (err) => (err instanceof Rules.LoadError
  ? h("div", { class: "rules-problems", role: "alert" },
    h("p", {}, h("b", {}, `${err.problems.length} problem${err.problems.length === 1 ? "" : "s"} in the data, so nothing was loaded:`)),
    h("ul", {}, err.problems.slice(0, 50).map((p) => h("li", {}, p))),
    err.problems.length > 50 ? h("p", { class: "muted" }, `… and ${err.problems.length - 50} more.`) : null)
  : h("p", { class: "rules-problems", role: "alert" }, `Couldn't read the files: ${err.message}`));

const sourceList = (sources) => h("ul", { class: "rules-sources" }, sources.map((s) =>
  h("li", {}, h("b", {}, s.title), s.version ? ` ${s.version}` : "", ` · ${s.license} · ${s.records} records`,
    s.file ? h("span", { class: "muted" }, ` (${s.file})`) : null)));

function openRules() {
  $$("dialog[open]").forEach((d) => d.close());
  const { body, head, show } = simpleDialog("rules-dialog", "Rules data");
  const out = h("div", {});
  const input = h("input", { type: "file", id: "rules-files", multiple: "", accept: ".json,.jsonl", "aria-label": "Rules data files" });
  input.addEventListener("change", async () => {
    if (!input.files.length) return;
    let data;
    try { data = await readRulesFiles(input.files); } catch (err) { out.replaceChildren(problemList(err)); return; }
    const gone = Rules.missing(data, state);
    const lost = Object.entries(gone).map(([what, names]) => `${what}: ${names.join(", ")}`);
    out.replaceChildren(
      sourceList(data.sources),
      lost.length ? h("div", { class: "hint warn" }, h("p", {}, "This character has things these files don't define. They stay on the sheet as your own entries, without rules text:"),
        h("ul", {}, lost.map((l) => h("li", {}, l)))) : null,
      h("p", {}, h("button", { type: "button", class: "primary small", id: "rules-use", onclick: () => {
        useRules(data);
        fillOptions();
        renderAttribution();
        labelEdit("Changed the rules data");
        markDirty();
        renderAll();
        loadClassFeatures();
        loadOriginTexts();
        $("#rules-dialog").close();
        toast(`Now using ${data.sources.map((s) => s.title).join(", ")}. Save to keep it in this file.`, 6000);
      } }, "Use these files")));
  });
  body.replaceChildren(head,
    h("p", { class: "hint" }, "Rules come from data files (.json or .jsonl, in Tome's own format), and this sheet keeps a copy of them. Choose new files to replace them all; the character itself doesn't change."),
    SOURCES.length ? sourceList(SOURCES.map((s) => ({ ...s, file: "" }))) : h("p", { class: "muted" }, "No rules data yet."),
    h("p", {}, h("label", { for: "rules-files" }, "Replace with: "), input),
    out);
  show();
}

// ---------------------------------------------------------------- start
// A blank page (no character in it) is the start screen: make a character
// from rules data files, or open a sheet file to carry on with it here.

// A new character as a sheet starts it.
function newCharacter(name) {
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return normalize({
    id, name: name.trim() || "New Character", player: "", title: "", alignment: "", deity: "", size: "",
    species: "", lineage: "", background: "", xp: 0, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10,
    max_hp: 0, current_hp: 0, temp_hp: 0, speed: 30, ac_bonus: 0, initiative_bonus: 0, inspiration: false,
    exhaustion: 0, death_successes: 0, death_failures: 0, combat_round: 0, long_rests: 0,
    cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, personality: "", ideals: "", bonds: "", flaws: "",
    appearance: "", backstory: "", notes: "", portrait: "", updated_at: "",
  });
}

// The three JSON documents of a sheet file.
function readSheetFile(text) {
  const doc = new DOMParser().parseFromString(text, "text/html");
  const get = (id) => { const el = doc.getElementById(id); return el ? JSON.parse(el.textContent || "null") : null; };
  const character = get("character-data");
  if (!character || typeof character !== "object") throw new Error("it isn't a Tome character sheet");
  return { character, rules: get("rules-data"), history: get("history-data") };
}

function startSheet({ character, rules, history = null, handle = null }) {
  state = character;
  useRules(rules);
  HISTORY = History.fromFile(history);
  if (handle) { fileHandle = handle; rememberFile(handle); }
  $("#start").hidden = true;
  document.body.classList.remove("index");
  $(".layout").append($("footer.legal"));
  for (const el of $$(".topbar, .layout")) el.hidden = false;
  init();
}

function showStart() {
  document.body.classList.add("index");
  for (const el of $$(".topbar, .layout")) el.hidden = true;
  const start = $("#start");
  const status = h("div", { id: "start-rules-status" });
  let chosen = null; // rules data from the files picked, once they pass
  const files = h("input", { type: "file", id: "start-rules", multiple: "", accept: ".json,.jsonl", "aria-label": "Rules data files" });
  files.addEventListener("change", async () => {
    chosen = null;
    if (!files.files.length) { status.replaceChildren(); return; }
    try { chosen = await readRulesFiles(files.files); } catch (err) { status.replaceChildren(problemList(err)); return; }
    status.replaceChildren(sourceList(chosen.sources));
  });
  const name = h("input", { id: "start-name", placeholder: "New character name", "aria-label": "New character name" });
  const create = () => startSheet({ character: newCharacter(name.value), rules: chosen });
  name.addEventListener("keydown", (e) => { if (e.key === "Enter") create(); });
  const openFile = async (file, handle = null) => {
    try {
      const sheet = readSheetFile(await file.text());
      // A sheet from before rules data was kept in the file: use the files picked here.
      const rules = sheet.rules ? Rules.check(sheet.rules) : chosen;
      startSheet({ ...sheet, rules, handle });
      if (!sheet.rules) toast(chosen ? "This sheet didn't keep its rules data: it now uses the files you picked. Save to keep them in it." : `This sheet didn't keep its rules data. Add some with ${RULES_BUTTON}.`, 8000);
    } catch (err) { toast(`Couldn't open ${file.name}: ${err instanceof Rules.LoadError ? err.problems[0] : err.message}`, 10000); }
  };
  const picker = h("input", { type: "file", id: "start-open-file", accept: ".html", hidden: "" });
  picker.addEventListener("change", () => { if (picker.files[0]) openFile(picker.files[0]); });
  const open = async () => {
    if (!window.showOpenFilePicker) { picker.click(); return; }
    try {
      const [handle] = await window.showOpenFilePicker({ id: "tome", startIn: "documents",
        types: [{ description: "Tome character sheet", accept: { "text/html": [".html"] } }] });
      // Saving writes this page, with its character, back into that file.
      openFile(await handle.getFile(), handle);
    } catch (err) { if (err.name !== "AbortError") toast(`Couldn't open the file: ${err.message}`, 8000); }
  };
  start.replaceChildren(
    h("h1", {}, "Tome"),
    h("p", { class: "lede" }, "5E-compatible character sheets"),
    h("section", { class: "card start-step" },
      h("h2", {}, "Rules data"),
      h("p", { class: "hint" }, "Choose the rules data files the character uses: .json or .jsonl in Tome's own format. The sheet keeps a copy, so you only do this once. You can skip it and add rules later."),
      files, status),
    h("section", { class: "card start-step" },
      h("h2", {}, "New character"),
      h("div", { class: "new-char" }, name, h("button", { type: "button", class: "primary", id: "start-create", onclick: create }, "Create"))),
    h("section", { class: "card start-step" },
      h("h2", {}, "Open a sheet"),
      h("p", { class: "hint" }, "Open a character's file to carry on with it in this version of Tome. Saving writes this version into it. " +
        "Open sheets other people send you this way, not directly: here only their data is read, never their code."),
      h("button", { type: "button", id: "start-open", onclick: open }, "Open a sheet file…"), picker),
    $("footer.legal"));
  start.hidden = false;
  renderAttribution();
  name.focus();
}

if (state) init();
else showStart();
