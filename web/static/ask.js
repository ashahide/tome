// ask.js: the Ask panel, bottom right. Questions about the character
// ("how many spell slots are left?", "what's my AC?", "what is Bless?")
// answered from the sheet's own calculations, with the working shown.
//
// No language model: Fuzzy.FuzzyIndex finds the things a question names
// (stats, skills, uses, spells, items, features, rules), a few patterns tell
// "how many" from "what is", and each kind of thing answers from the same
// functions the sheet uses for its numbers and tooltips. When a name is
// unclear it asks instead of guessing.
(() => {
  "use strict";
  const { FuzzyIndex, normalize } = window.Fuzzy;

  // ------------------------------------------------------------ entities

  const left = (max, used) => Math.max(0, (max || 0) - (used || 0));
  const plural = (n, word, many = word + "s") => `${n} ${n === 1 ? word : many}`;
  const stripParen = (s) => String(s || "").replace(/\s*\(.*\)\s*$/, "");
  const findEl = (sel, text) => [...document.querySelectorAll(sel)].find((el) => !text || el.textContent.includes(text));

  // Where a value lives on the sheet: [page, () => element].
  const at = (page, sel, text) => [page, () => findEl(sel, text)];

  function slotLevelOf(q) {
    const m = normalize(q).match(/\b(\d)\s*level\b|\blevel\s*(\d)\b/);
    return m ? Number(m[1] || m[2]) : null;
  }

  // Spell slots: per level, or one level when the question names it.
  function slotAnswer(q) {
    const { slots, pact } = spellSlots();
    const lvl = slotLevelOf(q);
    const rows = slots.map((n, i) => [`${ordinal(i + 1)} level`, `${left(n, Math.min(state.spell_slots[i + 1] || 0, n))} of ${n} left`]);
    if (pact) rows.push([`Pact slots (${ordinal(pact.level)} level)`, `${left(pact.count, state.spell_slots[0])} of ${pact.count} left`]);
    if (!rows.length) return { value: "None", lines: ["This character has no spell slots."] };
    if (lvl) {
      const n = slots[lvl - 1] || 0;
      const pactHere = pact && pact.level === lvl;
      if (!n && !pactHere) return { value: "None", lines: [`No ${ordinal(lvl)}-level slots${slots.length ? `: your highest is ${ordinal(slots.length)}` : ""}.`], show: at("combat", "#slot-card") };
      const l = n ? left(n, Math.min(state.spell_slots[lvl] || 0, n)) : 0;
      const p = pactHere ? left(pact.count, state.spell_slots[0]) : 0;
      return { value: `${l + p} left`, lines: [`${ordinal(lvl)}-level slots: ${l} of ${n} left${pactHere ? `, plus ${p} of ${pact.count} pact slots` : ""}.`, "Spent slots come back on a long rest" + (pact ? "; pact slots on a short rest too." : ".")],
        calc: { title: "Spell slots", rows }, show: at("combat", "#slot-card") };
    }
    const total = slots.reduce((t, n, i) => t + left(n, Math.min(state.spell_slots[i + 1] || 0, n)), 0) + (pact ? left(pact.count, state.spell_slots[0]) : 0);
    const all = slots.reduce((a, b) => a + b, 0) + (pact ? pact.count : 0);
    return { value: `${total} of ${all} left`, lines: rows.map(([k, v]) => `${k}: ${v}`), calc: { title: "Spell slots", rows }, show: at("combat", "#slot-card") };
  }

  const RESET_WORDS = { long: "all back on a long rest", short: "all back on a short or long rest", "short-one": "one back on a short rest, all on a long rest", none: "doesn't recharge" };

  function resourceAnswer(r) {
    const l = left(r.max, r.used);
    const pool = /pool/i.test(r.name);
    return {
      value: pool ? `${l} of ${r.max} HP` : `${l} of ${r.max} left`,
      lines: [`${r.name}: ${pool ? `${l} HP of healing left in the pool` : `${plural(l, "use")} left`} (${RESET_WORDS[r.reset] || "recharges manually"}).`],
      calc: { title: r.name, rows: [["Maximum", r.max], ["Used", r.used || 0]], total: l, totalLabel: "Left" },
      show: at("combat", "#quick-uses", stripParen(r.name)),
    };
  }

  const casterRows = (fn) => casters().map((c) => fn(c, abilityMod(c.ability), profBonus()));

  function stats() {
    const S = [];
    const add = (name, aliases, answer, extra = {}) => S.push({ name, aliases, type: "stat", weight: 0.03, answer, ...extra });
    add("Armor Class", ["ac", "armour class", "my armor class"], () => { const { ac, calc } = computeAC(); return { value: String(ac), calc, show: at("combat", "#ac") }; });
    add("Hit points", ["hp", "health", "current hp", "current hit points", "hit point"], () => ({
      value: `${state.current_hp || 0} / ${state.max_hp || 0}`,
      lines: [`${state.current_hp || 0} of ${state.max_hp || 0} HP${state.temp_hp ? `, plus ${state.temp_hp} temporary` : ""}.`],
      calc: hpSummaryCalc(), show: at("combat", "[data-field=current_hp]") }));
    add("Maximum hit points", ["max hp", "maximum hp", "hp max", "hit point maximum", "max hit points"], () => ({ value: String(state.max_hp || 0), calc: hpCalc(), show: at("combat", "#max-hp-label") }));
    add("Temporary hit points", ["temp hp", "temporary hp", "thp"], () => ({ value: String(state.temp_hp || 0), show: at("combat", "[data-field=temp_hp]") }));
    add("Speed", ["movement", "walking speed", "move speed"], () => { const s = effectiveSpeed(); return { value: `${s.speed} ft`, calc: s.calc, show: at("combat", "#speed-effective") }; });
    add("Initiative", ["init", "initiative bonus", "initiative modifier"], () => ({ value: signed(initiative()), calc: initiativeCalc(), show: at("combat", "#initiative") }));
    add("Proficiency bonus", ["proficiency", "prof bonus", "pb"], () => ({ value: signed(profBonus()), calc: profCalc(), show: at("abilities", "#prof-bonus") }));
    add("Character level", ["total level"], () => ({ value: String(totalLevel()), lines: state.classes.filter((c) => c.class).map((c) => `${c.class}${c.subclass ? ` (${c.subclass})` : ""} ${c.level}`), calc: levelCalc() }));
    add("Experience points", ["xp", "experience"], () => ({ value: `${(state.xp || 0).toLocaleString()} XP`, calc: levelCalc() }));
    add("Spell save DC", ["save dc", "spell dc", "dc"], () => {
      const rows = casterRows((c, m, pb) => [c.class, 8 + pb + m, `8 + ${pb} proficiency + ${m} ${ABILITY_NAMES[c.ability]}`]);
      if (!rows.length) return { value: "None", lines: ["This character doesn't cast spells from a class."] };
      return { value: rows.map((r) => (rows.length > 1 ? `${r[0]} ${r[1]}` : String(r[1]))).join(" · "), lines: rows.map((r) => `${r[0]}: DC ${r[1]} (${r[2]})`),
        calc: { title: "Spell save DC", formula: "8 + proficiency bonus + spellcasting ability modifier", rows: rows.map((r) => [r[0], r[1]]) } };
    });
    add("Spell attack bonus", ["spell attack", "spell attack modifier", "spell to hit", "spell attack roll"], () => {
      const rows = casterRows((c, m, pb) => [c.class, signed(pb + m - d20Penalty()), `${pb} proficiency + ${m} ${ABILITY_NAMES[c.ability]}`]);
      if (!rows.length) return { value: "None", lines: ["This character doesn't cast spells from a class."] };
      return { value: rows.map((r) => (rows.length > 1 ? `${r[0]} ${r[1]}` : r[1])).join(" · "), lines: rows.map((r) => `${r[0]}: ${r[1]} (${r[2]})`),
        calc: { title: "Spell attack bonus", formula: "proficiency bonus + spellcasting ability modifier", rows: rows.map((r) => [r[0], r[1]]) } };
    });
    add("Spellcasting ability", ["casting ability", "spell ability", "casting stat"], () => {
      const cs = casters();
      return cs.length ? { value: cs.map((c) => ABILITY_NAMES[c.ability]).join(" · "), lines: cs.map((c) => `${c.class}: ${ABILITY_NAMES[c.ability]} (${signed(abilityMod(c.ability))})`) }
        : { value: "None", lines: ["This character doesn't cast spells from a class."] };
    });
    add("Spell slots", ["slots", "spell slot", "slot"], (q) => slotAnswer(q));
    add("Prepared spells", ["prepared", "prepare spells", "unused spells", "spells i don't use", "swap a spell", "change prepared spells"], () => {
      const cs = prepCasters();
      if (!cs.length) return { value: "None", lines: ["No class here prepares spells."] };
      const lines = [], stale = [];
      for (const c of cs) {
        const mine = state.spells.filter((sp) => sp.class === c.class && sp.prepared && !sp.always_prepared && (refSpells.get(lc(sp.name))?.level ?? 1) > 0);
        lines.push(`${c.class}: ${mine.length} of ${c.max}. ${c.rule.text}`);
        for (const sp of mine) { const u = spellUse(sp); lines.push(`${sp.name}: ${u.text}`); if (u.stale) stale.push(sp.name); }
      }
      if (stale.length) lines.push(`Not used lately: ${stale.join(", ")}. Candidates to swap out.`);
      return { value: cs.map((c) => `${state.spells.filter((sp) => sp.class === c.class && sp.prepared && !sp.always_prepared && (refSpells.get(lc(sp.name))?.level ?? 1) > 0).length} of ${c.max}`).join(" · "),
        lines, show: at("spells", "#spellcasting"),
        actions: [{ label: "Prepare spells…", help: "Open the list of spells you can prepare.", run: () => openPrepare() }] };
    });
    add("Hit Dice", ["hit die", "hd"], () => {
      const pools = hitDicePools();
      if (!pools.length) return { value: "None", lines: ["No class with a Hit Die yet."] };
      return { value: pools.map((p) => `${p.total - p.used}d${p.die}`).join(" + ") + " left",
        lines: pools.map((p) => `d${p.die}: ${p.total - p.used} of ${p.total} left`).concat(["Spend them on a short rest; a long rest brings them all back."]),
        calc: { title: "Hit Dice", rows: pools.map((p) => [`d${p.die}`, `${p.total - p.used} of ${p.total}`]) }, show: at("rolls", "#hit-dice") };
    });
    add("Heroic Inspiration", ["inspiration"], () => ({ value: state.inspiration ? "Yes" : "No", lines: [state.inspiration ? "You have Heroic Inspiration: spend it to reroll a d20." : "You don't have Heroic Inspiration right now."] }));
    add("Exhaustion", ["exhaustion level", "exhausted"], () => ({ value: `Level ${state.exhaustion || 0}`,
      lines: [state.exhaustion ? `−${2 * state.exhaustion} to every d20 roll and −${5 * state.exhaustion} ft speed. A long rest removes one level.` : "You aren't exhausted."] }));
    add("Death saves", ["death saving throws", "death save", "death saving throw"], () => ({ value: `${state.death_successes || 0} ✓ · ${state.death_failures || 0} ✗`,
      lines: ["Three successes stabilize you; three failures and you die. They reset when you regain HP."], show: at("rolls", "#death-saves") }));
    add("Concentration", ["concentrating", "concentration spell"], () => {
      const c = (state.effects || []).filter((e) => refSpells.get(lc(e.name))?.concentration);
      return { value: c.length ? c.map((e) => e.name).join(", ") : "Nothing",
        lines: c.length ? c.map((e) => `${e.name}: ${activeLabel(e.name).toLowerCase()}${e.rounds_left ? `, ${roundsText(e.rounds_left)} left` : ""}.`) : ["You aren't concentrating on a spell."], show: at("combat", "#combat-status") };
    });
    add("Active effects", ["effects", "buffs", "active spells"], () => ({ value: state.effects?.length ? String(state.effects.length) : "None",
      lines: (state.effects || []).map((e) => `${e.name}: ${activeLabel(e.name).toLowerCase()}${e.rounds_left ? `, ${roundsText(e.rounds_left)} left` : ""}`), show: at("combat", "#combat-status") }));
    const COINS = { pp: ["Platinum", 10], gp: ["Gold", 1], ep: ["Electrum", 0.5], sp: ["Silver", 0.1], cp: ["Copper", 0.01] };
    for (const [k, [n]] of Object.entries(COINS)) {
      add(`${n} pieces`, [k, lc(n), `${lc(n)} coins`, `${lc(n)} piece`], () => ({ value: `${state[k] || 0} ${k.toUpperCase()}`, show: at("inventory", "#currency") }));
    }
    add("Money", ["coins", "coin", "currency", "wealth", "funds", "purse"], () => {
      const total = Object.entries(COINS).reduce((t, [k, [, v]]) => t + (state[k] || 0) * v, 0);
      const have = Object.keys(COINS).filter((k) => state[k]).map((k) => `${state[k]} ${k.toUpperCase()}`);
      const worth = Math.round(total * 100) / 100;
      return { value: `${worth} GP`, lines: [!have.length ? "No coins." : have.length > 1 || !state.gp ? `${have.join(", ")}: worth ${worth} GP in all.` : ""], show: at("inventory", "#currency") };
    });
    add("Carrying", ["carrying capacity", "carry weight", "encumbrance", "weight carried", "load"], () => { const c = carryCalc(); return { value: c.total, calc: c, show: at("inventory", "#carry") }; });
    add("Prepared spells", ["spells prepared"], () => {
      const p = state.spells.filter((s) => (s.prepared || s.always_prepared) && refSpells.get(lc(s.name))?.level !== 0);
      return { value: String(p.length), lines: [p.map((s) => s.name).join(", ") || "None prepared."], show: at("spells", "#spell-list") };
    });
    add("Cantrips", ["cantrips known"], () => {
      const c = state.spells.filter((s) => refSpells.get(lc(s.name))?.level === 0);
      return { value: String(c.length), lines: [c.map((s) => s.name).join(", ") || "No cantrips."], show: at("spells", "#spell-list") };
    });
    add("Spells", ["spells known", "spell list", "my spells"], () => ({ value: String(state.spells.length), lines: [state.spells.map((s) => s.name).join(", ") || "No spells."], show: at("spells", "#spell-list") }));
    add("Attacks", ["weapons", "weapon attacks", "attack options"], () => {
      const rows = attackRows();
      return { value: String(rows.length), lines: rows.map((r) => `${r.name}: ${signed(r.hit)} to hit, ${r.dmg}`), show: at("combat", "#actions") };
    });
    add("Limited uses", ["resources", "class resources", "uses"], () => ({ value: String(state.resources.length),
      lines: state.resources.map((r) => `${r.name}: ${left(r.max, r.used)} of ${r.max} (${RESET_WORDS[r.reset] || "manual"})`), show: at("combat", "#quick-uses") }));
    const ident = (name, aliases, field, page = "character") =>
      add(name, aliases, () => ({ value: state[field] || "—", show: at(page, `[data-field=${field}]`) }));
    ident("Name", ["character name", "my name"], "name");
    ident("Species", ["race"], "species");
    ident("Background", [], "background");
    ident("Alignment", [], "alignment");
    ident("Deity", ["god", "patron god"], "deity");
    add("Class", ["classes", "subclass", "my class"], () => ({
      value: state.classes.filter((c) => c.class).map((c) => `${c.class} ${c.level}`).join(" / ") || "—",
      lines: state.classes.filter((c) => c.class).map((c) => `${c.class} ${c.level}${c.subclass ? `, ${c.subclass}` : ""}`) }));
    add("Combat round", ["round"], () => ({ value: state.combat_round ? `Round ${state.combat_round}` : "Not in combat" }));
    return S;
  }

  // Every named thing the panel can answer about.
  function entities() {
    const out = stats();
    for (const [a, name] of Object.entries(ABILITY_NAMES)) {
      out.push({ name, aliases: [a, `${lc(name)} score`, `${lc(name)} modifier`, `${a} mod`, `${a} score`], type: "ability", weight: 0.03,
        answer: () => ({ value: `${state[a] || 0} (${signed(abilityMod(a))})`, lines: [`${name} ${state[a] || 0}: modifier ${signed(abilityMod(a))}.`], calc: abilityCalc(a), show: at("abilities", `[data-field=${a}]`) }) });
      out.push({ name: `${name} saving throw`, aliases: [`${lc(name)} save`, `${a} save`, `${a} saving throw`], type: "save", weight: 0.03,
        answer: () => { const c = saveCalc(a); return { value: signed(saveBonus(a)), lines: [`${state.saves.includes(a) ? "Proficient" : "Not proficient"}.`], calc: c, show: at("skills", "#saves li", name) }; } });
    }
    for (const sk of refSkills) {
      out.push({ name: sk.name, aliases: [`${sk.name} check`, `${sk.name} bonus`, `${sk.name} skill`], type: "skill", weight: 0.03,
        answer: () => { const c = skillCalc(sk); const e = skillEntry(sk.name);
          return { value: String(c.total), lines: [`${e ? (e.expertise ? "Expertise" : "Proficient") : "Not proficient"}; ${ABILITY_NAMES[sk.ability]}-based.`], calc: c, show: at("skills", "#skills li", sk.name) }; } });
      out.push({ name: `Passive ${sk.name}`, aliases: [`passive ${lc(sk.name)} score`], type: "passive", weight: 0.03,
        answer: () => { const c = passiveCalc(sk.name, sk.ability); return { value: String(c.total), calc: c, show: at("skills", "#passives") }; } });
    }
    const seen = new Set();
    for (const r of state.resources.filter((x) => x.name)) {
      const short = stripParen(r.name);
      seen.add(lc(short));
      out.push({ name: r.name, aliases: short !== r.name ? [short] : [], type: "resource", weight: 0.03, answer: () => resourceAnswer(r) });
    }
    for (const sp of state.spells.filter((x) => x.name)) {
      out.push({ name: sp.name, type: "spell", weight: 0.03, answer: (q, intent) => spellAnswer(sp.name, sp, intent) });
    }
    for (const it of state.items.filter((x) => x.name)) {
      out.push({ name: it.name, type: "item", weight: 0.03, answer: (q, intent) => itemAnswer(it, intent) });
    }
    for (const f of allFeatures()) {
      if (seen.has("feature:" + lc(f.name))) continue;
      seen.add("feature:" + lc(f.name));
      out.push({ name: f.name, type: "feature", weight: 0.02, answer: () => featureAnswer(f) });
    }
    for (const c of state.classes.filter((x) => x.class)) {
      out.push({ name: c.class, aliases: c.subclass ? [c.subclass] : [], type: "class", weight: 0.02,
        answer: () => ({ value: `${c.class} ${c.level}`, lines: [`${c.subclass ? `${c.subclass}, ` : ""}level ${c.level}.`] }) });
    }
    // Rules that aren't on the sheet: lower weight, so the sheet's own things win ties.
    const mySpells = new Set(state.spells.map((s) => lc(s.name))), myItems = new Set(state.items.map((i) => lc(i.name)));
    for (const s of REF.spells || []) if (!mySpells.has(lc(s.name))) out.push({ name: s.name, type: "rules spell", answer: (q, intent) => spellAnswer(s.name, null, intent) });
    // Effects the sheet can switch on (Rage, Haste…) that aren't already named above.
    const named = new Set(out.map((e) => lc(e.name)));
    for (const e of EFFECTS) if (!named.has(lc(e.name))) out.push({ name: e.name, type: "effect", answer: () => ({ value: "Effect", lines: [e.text, effectAvailable(e) ? "" : "Not one of yours, but someone could give it to you."].filter(Boolean) }) });
    for (const c of REF.conditions || []) out.push({ name: c.name, type: "condition", answer: () => conditionAnswer(c.name) });
    for (const i of REF.items || []) if (!myItems.has(lc(i.name))) out.push({ name: i.name, type: "rules item", answer: () => refItemAnswer(i) });
    return out;
  }

  function spellAnswer(name, sp, intent) {
    const ref = refSpells.get(lc(name));
    const lines = [];
    const actions = [];
    if (ref) actions.push({ label: "Rules", help: `Open ${ref.name}'s full description.`, run: () => openRef("spells", ref.name) });
    if (!sp) {
      return { value: ref ? (ref.level ? `${ordinal(ref.level)}-level ${ref.school || ""}`.trim() : `${ref.school || ""} cantrip`.trim()) : "Spell",
        lines: [ref?.summary || "", "It isn't on your sheet."].filter(Boolean), actions };
    }
    const free = resourceFor(`Free ${sp.name}`);
    if (intent === "count" && ref) {
      const slots = ref.level ? slotsLeftFrom(ref.level) : Infinity;
      const freeLeft = free ? left(free.max, free.used) : 0;
      return { value: ref.level ? `${slots + freeLeft}` : "Any number",
        lines: ref.level ? [`${plural(slots, "slot")} of ${ordinal(ref.level)} level or higher left${free ? `, plus ${freeLeft} free cast${freeLeft === 1 ? "" : "s"} (${free.name})` : ""}.`,
          sp.prepared || sp.always_prepared ? "It's prepared." : "It isn't prepared: prepare it after a long rest to cast it."] : ["A cantrip: cast it as often as you like."],
        actions, show: at("combat", "#slot-card") };
    }
    if (ref) {
      lines.push(ref.summary || "");
      lines.push(`${ref.level ? `${ordinal(ref.level)} level` : "Cantrip"} · ${ref.casting_time} · ${ref.range} · ${ref.duration}${ref.concentration ? " (concentration)" : ""}.`);
      const r = spellRoll(sp);
      if (r?.roll) lines.push(`Roll: ${r.roll}.`);
    }
    lines.push(sp.always_prepared ? "Always prepared." : sp.prepared ? "Prepared." : ref?.level === 0 ? "" : "Not prepared.");
    if (free) lines.push(`${free.name}: ${left(free.max, free.used)} of ${free.max} left.`);
    if (effectState?.(sp.name)) lines.push(`${activeLabel(sp.name)}.`);
    return { value: ref ? (ref.level ? `${ordinal(ref.level)}-level spell` : "Cantrip") : "Spell", lines: lines.filter(Boolean), actions, show: at("spells", "#spell-list li", sp.name) };
  }

  function itemAnswer(it, intent) {
    const q = it.quantity ?? 1;
    const ref = REF.items?.find((x) => lc(x.name) === lc(it.name));
    const attack = attackRows().filter((r) => r.name === it.name || r.name === `${it.name}, thrown`);
    const lines = [];
    if (intent === "count") lines.push(`You have ${q}${it.equipped ? ", equipped" : ""}.`);
    for (const a of attack) lines.push(`${a.name}: ${signed(a.hit)} to hit, ${a.dmg}.`);
    if (ref && intent !== "count") lines.push(`${ref.type_name || "Item"}${itemTag(ref) ? `: ${itemTag(ref)}` : ""}.`);
    if (intent !== "count" && q !== 1) lines.push(`You have ${q}.`);
    if (it.equipped && intent !== "count") lines.push("Equipped.");
    const actions = ref ? [{ label: "Rules", help: `Open ${ref.name}'s full entry.`, run: () => openRef("items", ref.name) }] : [];
    return { value: intent === "count" ? String(q) : attack.length ? `${signed(attack[0].hit)} to hit` : ref?.type_name || "Item",
      lines, calc: intent !== "count" && attack[0] ? attack[0].hitCalc() : null, actions, show: at("inventory", "#items li", it.name) };
  }

  function featureAnswer(f) {
    const pool = featurePool(f.name);
    const lines = [firstSentence(f.text)];
    if (pool) lines.push(`${pool.name}: ${left(pool.max, pool.used)} of ${pool.max} left (${RESET_WORDS[pool.reset] || "manual"}).`);
    return { value: f.source === "feat" ? "Feat" : cap(f.source || "Feature"), lines: lines.filter(Boolean),
      actions: [{ label: "Full text", help: `Read all of ${f.name}.`, run: () => openText(f.name, f.source, f.text) }], show: at("features", "#page-features summary", f.name) };
  }

  // The rules text loads after the card shows: each "Heading. Rule"
  // paragraph as "Heading: its first sentence" (the shape of conditions).
  const rulesLead = (kind, name) => async () => {
    const row = await fetchRef(kind, name);
    const paras = String(row?.text || "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    if (/following effects?[.:]$/i.test(paras[0] || "")) paras.shift();
    return paras.slice(0, 5).map((p) => {
      const m = p.match(/^([A-Z][\w' -]{2,40})\. (.*)$/s);
      return m ? `${m[1]}: ${firstSentence(m[2])}` : firstSentence(p);
    });
  };

  const conditionAnswer = (name) => ({ value: "Condition",
    lines: [name === "Exhaustion" ? `Yours: level ${state.exhaustion || 0}.` : ""].filter(Boolean), more: rulesLead("conditions", name),
    actions: [{ label: "Rules", help: `Open the ${name} condition.`, run: () => openRef("conditions", name) }] });

  const refItemAnswer = (i) => ({ value: i.type_name || "Item", lines: [itemTag(i) ? `${itemTag(i)}.` : "", "It isn't in your inventory."].filter(Boolean),
    actions: [{ label: "Rules", help: `Open ${i.name}'s full entry.`, run: () => openRef("items", i.name) }] });

  // ------------------------------------------------------------ questions

  // "count" (how many / how much / left), "define" (what is X, without "my"), or "value".
  function intentOf(q) {
    const t = normalize(q);
    if (/\b(how many|how much|number of|count)\b|\b(left|remaining|remain)\b/.test(t)) return "count";
    if (/\b(what does|what do|describe|explain|define|tell me about|rules for)\b/.test(t)) return "define";
    if (/^(what|whats|what s|who|who s|whos)\b/.test(t) && !/\b(my|i|me|mine|im)\b/.test(t)) return "define";
    return "value";
  }

  // Which of several same-named things a kind of question means.
  const PRIORITY = {
    count: ["resource", "stat", "item", "spell", "save", "skill", "passive", "ability", "feature", "class", "effect", "rules spell", "rules item", "condition"],
    value: ["stat", "skill", "save", "passive", "ability", "resource", "item", "spell", "feature", "class", "effect", "condition", "rules spell", "rules item"],
    define: ["spell", "feature", "item", "resource", "effect", "condition", "stat", "skill", "save", "passive", "ability", "class", "rules spell", "rules item"],
  };
  const rank = (intent, type) => { const i = PRIORITY[intent].indexOf(type); return i < 0 ? 99 : i; };

  // Choose among a mention and its near-ties: same name → by the question's
  // kind; different names → ambiguous, and the panel asks.
  function resolve(m, intent) {
    const all = [m, ...m.alternatives];
    // Same thing under another kind: the same name, or the same words matched ("Lay on Hands" use and feature).
    const same = (x) => normalize(stripParen(x.entry.name)) === normalize(stripParen(m.entry.name)) || normalize(x.matched) === normalize(m.matched);
    const sameName = all.filter(same);
    const pick = sameName.sort((a, b) => rank(intent, a.entry.type) - rank(intent, b.entry.type))[0];
    const others = all.filter((x) => !sameName.includes(x));
    // A different name that matched about as well, and no exact match: ask.
    const unclear = !pick.exact && others.some((x) => x.score >= pick.score - 0.01);
    return { pick, sameName, others, unclear };
  }

  // Answer a question: [{ kind: "answer"|"choose"|"none", ... }].
  function ask(q, forced = null) {
    const intent = intentOf(q);
    if (forced) return [{ kind: "answer", entry: forced, intent, matched: forced.name, exact: true, ...run(forced, q, intent) }];
    const index = new FuzzyIndex(entities());
    // tie 0.05: a little more than the on-sheet weight, so a rules namesake still shows up as "Also".
    let mentions = index.mentions(q, { tie: 0.05 });
    const money = moneyAnswer(q, mentions);
    if (money) return [money];
    const journal = journalAnswer(q);
    if (journal) return [journal];
    // "AC with Shield of Faith", "what if I take 12 damage": worked out on a scratch copy.
    const whatIf = window.WhatIf?.answer(q, mentions);
    if (whatIf) return [whatIf];
    // "what level am I": the word "level" is too common to be a name.
    if (!mentions.length && /\b(what|which) level\b|\bmy level\b|\blevel am i\b/.test(normalize(q))) {
      const e = index.entries.find((x) => x.name === "Character level");
      return [{ kind: "answer", entry: e, intent, matched: e.name, exact: true, ...run(e, q, intent) }];
    }
    if (!mentions.length) {
      const words = Fuzzy.tokens(q).filter((t) => !Fuzzy.QUESTION.has(t) && !Fuzzy.FILLER.has(t));
      return [{ kind: "none", q, suggestions: words.length ? index.search(words, { min: 0.55, limit: 4 }).map((r) => r.entry) : [] }];
    }
    mentions = mentions.slice(0, 3);
    return mentions.map((m) => {
      const { pick, sameName, others, unclear } = resolve(m, intent);
      if (unclear) return { kind: "choose", q, span: m.span, options: [pick, ...others].map((x) => x.entry).slice(0, 4) };
      // Also offer what else the words could mean: the same name as another kind, or a near-tie.
      const also = [...sameName, ...others].map((x) => x.entry).filter((e) => e !== pick.entry);
      return { kind: "answer", entry: pick.entry, intent, span: m.span, matched: pick.matched, exact: pick.exact, sim: pick.sim,
        also: also.slice(0, 3), ...run(pick.entry, q, intent) };
    });
  }

  // "Can I afford plate armor?" and "how much did I spend this session?",
  // from the coins and the money log.
  const MONEY_ENTRY = { name: "Money", type: "stat" };
  function moneyAnswer(q, mentions) {
    const t = normalize(q);
    const reply = (value, lines, actions = []) => ({ kind: "answer", entry: MONEY_ENTRY, intent: "value", matched: "Money", exact: true,
      value, lines, actions, show: at("inventory", "#currency") });
    if (/\bafford\b|\benough (money|gold|coins?)\b/.test(t)) {
      const m = mentions.find((x) => x.entry.type === "item" || x.entry.type === "rules item");
      const ref = m && findRefItem(m.entry.name);
      const purse = purseCp();
      if (!ref || ref.value_cp == null) return reply(fmtCp(purse), [m ? `${m.entry.name} has no price in the rules.` : "Name an item from the rules, like \"can I afford plate armor?\"", `You have ${fmtCp(purse)}.`]);
      const qty = Number(t.match(/\b(\d+)\b/)?.[1]) || 1;
      const cost = ref.value_cp * qty;
      const name = `${qty > 1 ? `${qty} × ` : ""}${ref.name}`;
      const buy = { label: "Buy…", help: `Buy ${name}.`, run: () => openTrade("buy", { item: ref.name, qty }) };
      return cost <= purse
        ? reply("Yes", [`${name} costs ${fmtCp(cost)}; you have ${fmtCp(purse)}, leaving ${fmtCp(purse - cost)}.`], [buy])
        : reply("No", [`${name} costs ${fmtCp(cost)}; you have ${fmtCp(purse)}, ${fmtCp(cost - purse)} short.`]);
    }
    if (/\b(spen[dt]|spending|earn(ed)?|made|income)\b/.test(t) && /\b(money|gold|coins?|gp|session|today|so far|total|all|ever|week|i)\b/.test(t)) {
      const log = state.money_log || [];
      const all = /\b(total|all|ever|so far|altogether)\b/.test(t);
      const day = log.length ? moneyLogDay(log[log.length - 1].at) : "";
      const today = moneyLogDay(localNow());
      const scope = all ? log : log.filter((e) => moneyLogDay(e.at) === (/\btoday\b/.test(t) ? today : day));
      const out = scope.filter((e) => e.cp < 0), inn = scope.filter((e) => e.cp > 0);
      const sum = (xs) => xs.reduce((n, e) => n + Math.abs(e.cp), 0);
      const when = all ? "in all" : scope.length && moneyLogDay(scope[0].at) === today ? "today" : day ? `on ${day} (the last day with entries)` : "";
      if (!scope.length) return reply("Nothing", ["Nothing in the money log yet. Buy, Sell and Loot on the Inventory page fill it in."]);
      const earned = /\b(earn(ed)?|made|income)\b/.test(t);
      return reply(earned ? fmtCp(sum(inn)) : fmtCp(sum(out)),
        [`Spent ${fmtCp(sum(out))} and took in ${fmtCp(sum(inn))} ${when}.`, ...scope.map((e) => `${e.kind}: ${e.text} (${e.cp < 0 ? "−" : "+"}${fmtCp(e.cp)})`)]);
    }
    return null;
  }

  // "When did we meet the dragon?": the session journal entries that mention it.
  const JOURNAL_ENTRY = { name: "Session journal", type: "stat" };
  function journalAnswer(q) {
    const t = normalize(q);
    if (!state.journal?.length || !/\b(when (did|was|were|have)|which session|what session|last session|journal|session notes?)\b/.test(t)) return null;
    const STOP = new Set(["when", "did", "was", "were", "have", "has", "which", "what", "session", "sessions", "journal", "notes", "note", "the", "and", "our", "his", "her", "its", "you", "for", "with", "that", "this", "last", "first", "time", "meet", "met", "find", "found", "get", "got", "see", "saw", "go", "went", "into", "from", "about", "happen", "happened", "happening", "do", "we", "us", "in"]);
    const words = Fuzzy.tokens(q).filter((w) => !Fuzzy.QUESTION.has(w) && !Fuzzy.FILLER.has(w) && !STOP.has(w));
    const reply = (value, lines, actions = []) => ({ kind: "answer", entry: JOURNAL_ENTRY, intent: "value", matched: "Session journal", exact: true, value, lines, actions });
    if (/\blast session\b/.test(t) && !words.length) {
      const i = state.journal.length - 1, e = state.journal[i];
      return reply(`${journalTitle(e, i)}`, [e.date, ...(e.text ? [e.text.split("\n").find((l) => l.trim()) || ""] : [])].filter(Boolean),
        [{ label: "Open entry", help: "Go to this session in the journal.", run: () => openJournalEntry(e.id) }]);
    }
    if (!words.length) return null;
    const hits = searchJournal(words);
    if (!hits.length) return /\bjournal|session\b/.test(t) ? reply("Not found", [`No session mentions ${words.join(" ")}.`]) : null;
    const [best, ...rest] = hits;
    return reply(`${journalTitle(best.e, best.i)} · ${best.e.date || "no date"}`,
      [best.line ? `“${best.line.length > 160 ? best.line.slice(0, 157) + "…" : best.line}”` : "", ...rest.slice(0, 3).map((x) => `Also ${journalTitle(x.e, x.i)} (${x.e.date || "no date"})${x.line ? `: “${x.line.slice(0, 80)}”` : ""}`)].filter(Boolean),
      [{ label: "Open entry", help: "Go to this session in the journal.", run: () => openJournalEntry(best.e.id) }]);
  }

  function run(entry, q, intent) {
    try {
      return entry.answer(q, intent) || { value: "—" };
    } catch (err) {
      console.warn("ask:", entry.name, err);
      return { value: "—", lines: [`Couldn't work that out: ${err.message}`] };
    }
  }

  // ------------------------------------------------------------ panel

  const TYPE_LABEL = { stat: "", ability: "ability", save: "saving throw", skill: "skill", passive: "passive score", resource: "limited use",
    spell: "spell", item: "item", feature: "feature", class: "class", "what if": "", effect: "effect", "rules spell": "spell (rules)", "rules item": "item (rules)", condition: "condition" };
  const EXAMPLES = ["How many spell slots are left?", "What's my AC?", "How much Lay on Hands is left?", "What is Bless?",
    "AC with Shield of Faith?", "What if I take 14 poison damage?", "Chance to hit AC 15 with advantage?"];

  let panel, log, input;
  const asked = [];
  let recall = -1;

  function calcTable(c) {
    const out = [];
    if (c.formula) out.push(h("div", { class: "tip-formula" }, c.formula));
    if (c.rows?.length || c.total != null) {
      out.push(h("table", {}, (c.rows || []).map(([k, v]) => h("tr", {}, h("td", {}, k), h("td", {}, String(v)))),
        c.total != null ? h("tr", { class: "total" }, h("td", {}, c.totalLabel || "Total"), h("td", {}, String(c.total))) : null));
    }
    for (const n of (c.notes || []).filter(Boolean)) out.push(h("p", { class: "tip-note" }, n));
    return out;
  }

  function showOnSheet([page, find]) {
    showPage(page);
    requestAnimationFrame(() => {
      const el = find();
      if (!el) return;
      for (let d = el.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.classList.remove("search-flash");
      void el.offsetWidth;
      el.classList.add("search-flash");
      setTimeout(() => el.classList.remove("search-flash"), 2000);
    });
  }

  const chip = (label, help, onclick) => h("button", { type: "button", class: "ask-chip", "data-help": help, onclick }, label);

  function answerCard(a) {
    const kind = TYPE_LABEL[a.entry.type] ?? a.entry.type;
    // Say what a typo was read as; plurals and dropped little words go without saying.
    const readAs = a.span && a.sim != null && a.sim < 0.95 ? `Read “${a.span}” as ${a.entry.name}.` : "";
    const value = h("div", { class: "ask-value" }, a.value);
    if (a.calc) explain(value, a.calc);
    else value.dataset.help = `${a.entry.name}${kind ? ` (${kind})` : ""}: ${a.value}.`;
    return h("div", { class: "ask-msg ask-answer" },
      h("div", { class: "ask-about", "data-help": readAs || `Answered from the sheet: ${a.entry.name}${kind ? `, a ${kind}` : ""}.` },
        h("b", {}, a.entry.name), kind ? h("span", { class: "muted" }, ` · ${kind}`) : null),
      value,
      ...(a.lines || []).filter(Boolean).map((l) => h("p", { class: "ask-line" }, l)),
      a.more ? (() => {
        const p = h("p", { class: "ask-line ask-more muted" }, "Loading the rules…");
        a.more().then((t) => {
          const lines = [].concat(t || []).filter(Boolean);
          if (!lines.length) { p.textContent = "No rules text in the reference cache."; return; }
          p.replaceWith(...lines.map((l) => h("p", { class: "ask-line ask-more" }, l)));
        })
          .catch(() => { p.textContent = "Couldn't load the rules text."; });
        return p;
      })() : null,
      readAs ? h("p", { class: "ask-read muted", "data-help": "The name it matched, allowing for typos. If it's wrong, rephrase or pick one below." }, readAs) : null,
      a.calc ? h("details", { class: "ask-work" }, h("summary", { "data-help": "The calculation, as in the sheet's tooltip." }, "How it's worked out"), ...calcTable(a.calc)) : null,
      (a.show || a.actions?.length) ? h("div", { class: "ask-actions" },
        a.show ? chip("Show on sheet", "Go to where this is on the sheet.", () => showOnSheet(a.show)) : null,
        ...(a.actions || []).map((x) => chip(x.label, x.help, x.run))) : null,
      a.also?.length ? h("div", { class: "ask-also" }, h("span", { class: "muted" }, "Also: "),
        ...a.also.map((e) => chip(e.name, `Answer about ${e.name}${TYPE_LABEL[e.type] ? ` (${TYPE_LABEL[e.type]})` : ""} instead.`, () => submit(a.intent === "count" ? `How many ${e.name}?` : `What is ${e.name}?`, e)))) : null);
  }

  function render(results, q) {
    for (const r of results) {
      if (r.kind === "answer") log.append(answerCard(r));
      else if (r.kind === "choose") {
        log.append(h("div", { class: "ask-msg ask-answer" },
          h("p", { class: "ask-line" }, `“${r.span}” could be any of these. Which one?`),
          h("div", { class: "ask-actions" }, ...r.options.map((e) => chip(`${e.name}${TYPE_LABEL[e.type] ? ` · ${TYPE_LABEL[e.type]}` : ""}`, `Answer about ${e.name}.`, () => submit(q, e))))));
      } else {
        log.append(h("div", { class: "ask-msg ask-answer" },
          h("p", { class: "ask-line" }, "I couldn't find that on your sheet or in the rules."),
          r.suggestions.length
            ? h("div", { class: "ask-actions" }, h("span", { class: "muted" }, "Did you mean: "), ...r.suggestions.map((e) => chip(e.name, `Answer about ${e.name}.`, () => submit(q, e))))
            : h("p", { class: "ask-line muted" }, "Try a stat, skill, spell, item or limited use: “How many Hit Dice are left?”")));
      }
    }
    log.scrollTop = log.scrollHeight;
  }

  function submit(q, forced = null) {
    q = String(q || "").trim();
    if (!q) return;
    if (!forced) { asked.push(q); recall = -1; }
    log.append(h("div", { class: "ask-msg ask-q" }, forced ? `${q} → ${forced.name}` : q));
    render(ask(q, forced), q);
  }

  function openPanel() {
    panel.hidden = false;
    $("#ask-fab").setAttribute("aria-expanded", "true");
    if (!log.children.length) {
      log.append(h("div", { class: "ask-msg ask-answer" },
        h("p", { class: "ask-line" }, `Ask about ${state.name || "your character"}: numbers, uses left, spells, items, rules. Answers come straight from the sheet.`),
        h("div", { class: "ask-actions" }, ...EXAMPLES.map((e) => chip(e, "Ask this.", () => submit(e))))));
    }
    input.focus();
  }

  function closePanel() {
    panel.hidden = true;
    $("#ask-fab").setAttribute("aria-expanded", "false");
    hideTip();
  }

  function init() {
    const fab = h("button", { type: "button", id: "ask-fab", class: "ask-fab", "aria-expanded": "false", "aria-controls": "ask-panel",
      "data-help": "Ask about your character: “How many spell slots are left?”, “What's my AC?” (press ?)", onclick: () => (panel.hidden ? openPanel() : closePanel()) }, "Ask");
    input = h("input", { type: "text", id: "ask-input", placeholder: "How many spell slots are left?", autocomplete: "off", spellcheck: "false",
      "aria-label": "Your question", "data-help": "Type a question and press Enter. ↑ recalls earlier questions; Esc closes." });
    log = h("div", { class: "ask-log", "aria-live": "polite" });
    panel = h("section", { id: "ask-panel", class: "ask-panel", role: "dialog", "aria-label": "Ask about your character", hidden: true },
      h("header", { class: "ask-head" }, h("h2", { "data-help": "Questions answered from the sheet's own numbers; nothing leaves your computer." }, "Ask"),
        h("button", { type: "button", class: "small", "data-help": "Every keyboard shortcut on the sheet.", onclick: () => openShortcuts() }, "Shortcuts"),
        h("button", { type: "button", class: "small", "data-help": "Clear the conversation.", onclick: () => { log.replaceChildren(); openPanel(); } }, "Clear"),
        h("button", { type: "button", class: "small", "data-help": "Close (Esc).", onclick: closePanel }, "×")),
      log,
      h("form", { class: "ask-form", onsubmit: (e) => { e.preventDefault(); submit(input.value); input.value = ""; } },
        input, h("button", { type: "submit", class: "primary small", "data-help": "Ask (Enter)." }, "Ask")));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.stopPropagation(); closePanel(); fab.focus(); }
      else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && asked.length) {
        e.preventDefault();
        recall = e.key === "ArrowUp" ? (recall < 0 ? asked.length - 1 : Math.max(0, recall - 1)) : (recall < 0 ? -1 : recall + 1);
        if (recall >= asked.length) recall = -1;
        input.value = recall < 0 ? "" : asked[recall];
      }
    });
    document.body.append(fab, panel);
    document.addEventListener("keydown", (e) => {
      const typing = e.target.closest?.("input, textarea, select, [contenteditable]");
      if (e.key === "?" && !typing && !e.ctrlKey && !e.metaKey && !$("dialog[open]")) { e.preventDefault(); openPanel(); }
    });
  }

  init();
  // For tests and the console.
  window.Ask = { ask, intentOf, entities, submit, open: openPanel, close: closePanel };
})();
