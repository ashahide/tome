// whatif.js: "what if" questions for the Ask panel.
//
//   "AC with Shield of Faith?"      "what if I cast Bless"
//   "what if I take 14 poison damage"   "what if my Strength was 18"
//   "AC without my shield"          "what if I wear plate armor"
//   "chance to hit AC 15 with my warhammer with advantage"
//   "what if I take a short rest"   "with 2 levels of exhaustion"
//
// A question is read into changes; the changes are applied to a scratch
// copy of the character (hypothetically() in sheet.js) and the sheet's own
// calculations run on it. The answer is what moved, before → after. The
// real sheet is never touched.
(() => {
  "use strict";
  const { normalize } = window.Fuzzy;

  const ABILITY_WORDS = { str: "str", strength: "str", dex: "dex", dexterity: "dex", con: "con", constitution: "con",
    int: "int", intelligence: "int", wis: "wis", wisdom: "wis", cha: "cha", charisma: "cha" };
  const ABIL = Object.keys(ABILITY_WORDS).join("|");
  const OFF_WORDS = /\b(without|no|not|drop|drops|dropped|end|ends|ended|lose|lost|losing|stop|stopped|turn off|isn t|wasn t|remove|removed|take off|took off|unequip|unequipped|doff|stow|stowed)\s+(my\s+|the\s+|a\s+)?$/;
  const ON_WORDS = /\b(equip|equipped|wear|wearing|wore|don|put on|wield|wielding|hold|holding|use|using|switch to)\s+(my\s+|the\s+|a\s+|an\s+)?$/;
  const CAST_WORDS = /\b(cast|casts|casting|cast on)\s+(my\s+|the\s+|a\s+)?$/;

  const isWhatIf = (q) => /\b(what if|if i|if my|if im|if i m|suppose|assuming|with|without|under|while|after i|chance|odds|probability|likely|would|were|was)\b|\bvs ac\b|\bagainst ac\b/.test(normalize(q));

  // ------------------------------------------------------------ the numbers a change can move

  function numbers() {
    const out = [];
    const add = (key, label, value) => out.push({ key, label, value: String(value) });
    add("ac", "AC", computeAC().ac);
    add("hp", "HP", `${state.current_hp || 0} / ${state.max_hp || 0}${state.temp_hp ? ` + ${state.temp_hp} temp` : ""}`);
    add("speed", "Speed", `${effectiveSpeed().speed} ft`);
    const withMode = (v, m) => `${v}${m === "adv" ? " with Advantage" : m === "dis" ? " with Disadvantage" : ""}`;
    add("init", "Initiative", withMode(signed(initiative()), rollReasons("initiative", "dex").mode));
    for (const r of attackRows()) {
      add(`atk:${r.name}`, `${r.name} attack`, withMode(`${signed(r.hit)}${r.dice || ""}`, attackMode(r)));
      add(`dmg:${r.name}`, `${r.name} damage`, r.dmg);
    }
    for (const [a, n] of Object.entries(ABILITY_NAMES)) add(`abil:${a}`, n, `${state[a] || 0} (${signed(abilityMod(a))})`);
    for (const [a, n] of Object.entries(ABILITY_NAMES)) {
      const rr = rollReasons("save", a);
      add(`save:${a}`, `${n} save`, rr.fail.length ? "fails automatically" : withMode(saveCalc(a).total, rr.mode));
    }
    for (const sk of refSkills) add(`skill:${sk.name}`, sk.name, withMode(skillCalc(sk).total, rollReasons("check", sk.ability, sk.name).mode));
    for (const sk of refSkills.filter((s) => ["Perception", "Insight", "Investigation"].includes(s.name))) add(`passive:${sk.name}`, `Passive ${sk.name}`, passiveCalc(sk.name, sk.ability).total);
    for (const c of casters()) {
      add(`dc:${c.class}`, `${c.class} spell save DC`, 8 + profBonus() + abilityMod(c.ability));
      add(`spatk:${c.class}`, `${c.class} spell attack`, signed(profBonus() + abilityMod(c.ability) - d20Penalty()));
    }
    const { slots, pact } = spellSlots();
    slots.forEach((n, i) => add(`slot:${i + 1}`, `${ordinal(i + 1)}-level slots`, `${n - Math.min(state.spell_slots[i + 1] || 0, n)} of ${n} left`));
    if (pact) add("slot:0", "Pact slots", `${pact.count - Math.min(state.spell_slots[0] || 0, pact.count)} of ${pact.count} left`);
    for (const r of state.resources.filter((x) => x.name)) add(`res:${r.name}`, r.name, `${Math.max(0, r.max - (r.used || 0))} of ${r.max} left`);
    const conc = (state.effects || []).filter((e) => refSpells.get(lc(e.name))?.concentration).map((e) => e.name);
    add("conc", "Concentrating on", conc.join(", ") || "nothing");
    add("effects", "Active effects", (state.effects || []).map((e) => e.name).join(", ") || "none");
    add("exh", "Exhaustion", `level ${state.exhaustion || 0}`);
    add("conds", "Conditions", conditionsInPlay().map(condLabel).join(", ") || "none");
    add("inspiration", "Heroic Inspiration", state.inspiration ? "yes" : "no");
    return out;
  }

  // Which numbers a thing the question names stands for.
  function keysFor(entry) {
    const n = entry.name;
    switch (entry.type) {
      case "ability": return [`abil:${Object.entries(ABILITY_NAMES).find(([, v]) => v === n)?.[0]}`];
      case "save": return [`save:${Object.entries(ABILITY_NAMES).find(([, v]) => n.startsWith(v))?.[0]}`];
      case "skill": return [`skill:${n}`];
      case "passive": return [`passive:${n.replace(/^Passive /, "")}`];
      case "resource": return [`res:${n}`];
      case "item": return [`atk:${n}`, `dmg:${n}`, `atk:${n}, thrown`, `dmg:${n}, thrown`];
    }
    return {
      "Armor Class": ["ac"], "Hit points": ["hp"], "Maximum hit points": ["hp"], "Temporary hit points": ["hp"], Speed: ["speed"], Initiative: ["init"],
      "Spell save DC": ["dc:"], "Spell attack bonus": ["spatk:"], "Spell slots": ["slot:"], Concentration: ["conc"], "Active effects": ["effects"],
      Exhaustion: ["exh"], Attacks: ["atk:", "dmg:"], "Heroic Inspiration": ["inspiration"], "Limited uses": ["res:"],
    }[n] || [];
  }

  // ------------------------------------------------------------ reading the changes

  // The words just before a mention ("without my", "if I cast").
  const before = (toks, m) => toks.slice(Math.max(0, m.start - 3), m.start).join(" ") + " ";

  function readChanges(q, mentions) {
    const t = normalize(q);
    const toks = t.split(" ");
    const changes = [], targets = [], notes = [];
    let weapon = null;
    const used = new Set();

    // Ability scores: "+2 strength" (read first: normalizing drops the sign), "strength was 18", "18 dex".
    for (const m of String(q).toLowerCase().matchAll(new RegExp(`([+\\-\u2212])\\s?(\\d) (?:to |in |more )?(${ABIL})\\b`, "g"))) {
      const a = ABILITY_WORDS[m[3]];
      if (!used.has(a)) { changes.push({ kind: "ability", ability: a, add: (m[1] === "+" ? 1 : -1) * Number(m[2]) }); used.add(a); }
    }
    for (const m of t.matchAll(new RegExp(`\\b(${ABIL})\\b(?: score)?(?: (?:was|were|is|of|at|to|became|goes up to|went to))? (\\d{1,2})\\b`, "g"))) {
      if (!used.has(ABILITY_WORDS[m[1]])) { changes.push({ kind: "ability", ability: ABILITY_WORDS[m[1]], set: Number(m[2]) }); used.add(ABILITY_WORDS[m[1]]); }
    }
    for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2}) (${ABIL})\\b`, "g"))) {
      if (!used.has(ABILITY_WORDS[m[2]])) { changes.push({ kind: "ability", ability: ABILITY_WORDS[m[2]], set: Number(m[1]) }); used.add(ABILITY_WORDS[m[2]]); }
    }
    for (const m of t.matchAll(new RegExp(`\\b(?:raise|increase|boost|bump) (?:my )?(${ABIL}) by (\\d)\\b`, "g"))) {
      const a = ABILITY_WORDS[m[1]];
      if (!used.has(a)) { changes.push({ kind: "ability", ability: a, add: Number(m[2]) }); used.add(a); }
    }

    // Damage and healing.
    const dmg = t.match(/\b(?:take|took|taking|takes|get|got|suffer|suffered|hit for|hit with|for) (\d+) (?:points? (?:of )?)?(?:([a-z]+) )?damage\b/) ||
      t.match(/\b(\d+) (?:points? (?:of )?)?(?:([a-z]+) )?damage\b/);
    if (dmg) changes.push({ kind: "damage", amount: Number(dmg[1]), type: dmg[2] && !/^(of|more|less|extra)$/.test(dmg[2]) ? dmg[2] : "" });
    else if (/\b(drop|dropped|fall|fell|go|went) (?:down )?to 0\b|\bat 0 hp\b|\bknocked out\b/.test(t)) changes.push({ kind: "damage", toZero: true, type: "" });
    const heal = t.match(/\b(?:heal|healed|regain|regained|recover|get back|gain|gained) (\d+)(?! temp)(?: hp| hit points?)?\b/);
    if (heal && !dmg) changes.push({ kind: "heal", amount: Number(heal[1]) });
    const temp = t.match(/\b(\d+) temp(?:orary)?(?: hp| hit points?)?\b/);
    if (temp) changes.push({ kind: "temp", amount: Number(temp[1]) });

    // Exhaustion.
    const exh = t.match(/\b(\d) (?:levels? of )?exhaust(?:ion|ed)\b|\bexhaust(?:ion|ed)(?: level)? (\d)\b/);
    if (exh) changes.push({ kind: "exhaustion", level: Number(exh[1] || exh[2]) });

    // Rests.
    const rest = t.match(/\b(short|long) rest\b/);
    if (rest && /\b(if i|what if|after|take|took|finish)\b/.test(t)) changes.push({ kind: "rest", rest: rest[1] });

    // Odds against an AC.
    const acm = t.match(/\b(?:hit|vs|versus|against|beat|beats) (?:an? )?ac (\d{1,2})\b|\bac (\d{1,2})\b(?=.*\b(?:chance|odds|hit|likely|probability)\b)/) ||
      (/\b(chance|odds|probability|likely)\b/.test(t) && t.match(/\bac (\d{1,2})\b/));
    const odds = /\b(chance|odds|probability|likely|how often)\b/.test(t) || (acm && /\bhit\b/.test(t)) ? { ac: acm ? Number(acm[1] || acm[2]) : null } : null;
    const mode = /\bdisadvantage\b/.test(t) ? "disadvantage" : /\badvantage\b/.test(t) ? "advantage" : "normal";

    // Named things: effects and spells, gear, and what's being asked about.
    for (const m of mentions) {
      const e = m.entry;
      const pre = before(toks, m);
      const effect = EFFECTS.find((x) => lc(x.name) === lc(e.name));
      const off = OFF_WORDS.test(pre);
      // "while concentrating on X", "already under X": the starting point, not the change.
      const lead = toks.slice(Math.max(0, m.start - 4), m.start).join(" ");
      const baseline = /\b(already|currently|still)\b/.test(lead) || /\bwhile (concentrating|under|using|maintaining)\b/.test(lead);
      const condition = CONDITIONS.find((x) => lc(x.name) === lc(e.name));
      const after = toks.slice(m.end, m.end + 2);
      const onAlly = after[0] === "on" && after[1] && !["me", "myself", "self"].includes(after[1]);
      if (condition && e.type === "condition") {
        changes.push({ kind: off ? "condition-off" : "condition-on", name: condition.name, baseline });
      } else if (effect && ["spell", "rules spell", "feature", "effect"].includes(e.type)) {
        changes.push({ kind: off ? "effect-off" : "effect-on", name: effect.name, cast: !baseline && CAST_WORDS.test(pre), onAlly, baseline });
      } else if ((e.type === "spell" || e.type === "rules spell") && CAST_WORDS.test(pre)) {
        changes.push({ kind: "cast", name: e.name, onAlly });
      } else if (e.type === "item" || e.type === "rules item") {
        const isWeapon = attackRows().some((r) => r.name === e.name);
        if (off) changes.push({ kind: "unequip", name: e.name });
        else if (ON_WORDS.test(pre)) changes.push({ kind: "equip", name: e.name, rules: e.type === "rules item" });
        else if (isWeapon) weapon = e.name;
        else targets.push(e);
      } else if (e.type === "ability" && used.has(Object.entries(ABILITY_NAMES).find(([, v]) => v === e.name)?.[0])) {
        // its new score is a change, read above
      } else if (e.type === "stat" && e.name === "Exhaustion" && exh) {
        // read above
      } else if (!["condition", "rules spell", "spell", "feature", "class", "rules item", "effect"].includes(e.type)) {
        targets.push(e);
      }
    }
    if (odds && !weapon && targets.some((x) => x.name === "Attacks")) weapon = null;
    return { changes, targets, notes, odds, mode, weapon };
  }

  // ------------------------------------------------------------ applying them

  const ARMOR = ["LA", "MA", "HA"];
  const refItem = (name) => (REF.items || []).find((i) => lc(i.name) === lc(name));

  // Spend a slot the way a cast would: the lowest level that has one left.
  function spendSlot(s, level) {
    const { slots, pact } = spellSlots();
    for (let l = level; l <= slots.length; l++) {
      if ((s.spell_slots[l] || 0) < slots[l - 1]) { s.spell_slots[l] = (s.spell_slots[l] || 0) + 1; return `a ${ordinal(l)}-level slot`; }
    }
    if (pact && pact.level >= level && (s.spell_slots[0] || 0) < pact.count) { s.spell_slots[0] = (s.spell_slots[0] || 0) + 1; return "a pact slot"; }
    return null;
  }

  // Apply the changes to the scratch copy s; returns notes about what happened.
  function apply(s, changes) {
    const notes = [];
    for (const c of changes) {
      switch (c.kind) {
        case "ability": {
          const was = s[c.ability] || 0;
          s[c.ability] = c.set ?? was + c.add;
          if (s[c.ability] > 20) notes.push(`${ABILITY_NAMES[c.ability]} above 20 needs something special (most scores cap at 20).`);
          break;
        }
        case "effect-on":
        case "cast": {
          const name = c.name;
          const ref = refSpells.get(lc(name));
          const free = resourceFor(`Free ${name}`);
          if (c.kind === "cast" || c.cast) {
            if (ref?.level) {
              if (free && free.max - (free.used || 0) > 0) {
                const r = s.resources.find((x) => x.name === free.name);
                r.used = (r.used || 0) + 1;
                notes.push(`Uses your free cast (${free.name}) rather than a slot.`);
              } else {
                const slot = spendSlot(s, ref.level);
                notes.push(slot ? `Spends ${slot}.` : `You have no slot of ${ordinal(ref.level)} level or higher left to cast it.`);
              }
            }
          }
          if (c.kind === "cast" && !EFFECTS.some((x) => x.name === name)) break;
          const e = EFFECTS.find((x) => x.name === name);
          if (!e) break;
          if (c.onAlly) { notes.push(`On an ally: ${e.text} Your own numbers don't change.`); break; }
          if (s.effects.some((x) => x.name === name)) { notes.push(`${name} is already on.`); break; }
          if (!effectAvailable(e)) notes.push(`${name} isn't one of yours: as if someone else gave it to you.`);
          const conc = effectConcentration(e) || e.breaksConcentration;
          const dropped = conc ? s.effects.filter((x) => refSpells.get(lc(x.name))?.concentration) : [];
          if (dropped.length) notes.push(`${dropped.map((x) => x.name).join(", ")} would end: ${e.breaksConcentration ? `${name} stops concentration` : "you can concentrate on only one spell"}.`);
          s.effects = [...s.effects.filter((x) => !dropped.includes(x)), { name, rounds_left: effectInfo(e).rounds || 0, target: "" }];
          break;
        }
        case "effect-off":
          if (!s.effects.some((x) => x.name === c.name)) notes.push(`${c.name} isn't on right now.`);
          s.effects = s.effects.filter((x) => x.name !== c.name);
          break;
        case "equip":
        case "unequip": {
          let it = s.items.find((x) => lc(x.name) === lc(c.name));
          const ref = refItem(c.name);
          if (!it && c.kind === "equip") {
            it = { name: ref?.name || c.name, quantity: 1, equipped: true, notes: "" };
            s.items.push(it);
            notes.push(`${it.name} isn't in your inventory: as if you had one.`);
          }
          if (!it) { notes.push(`You don't have ${c.name}.`); break; }
          if (c.kind === "equip") {
            // One suit of armor and one shield at a time.
            for (const other of s.items) {
              const t = refItem(other.name)?.type;
              if (other !== it && other.equipped && ((ARMOR.includes(ref?.type) && ARMOR.includes(t)) || (ref?.type === "S" && t === "S"))) {
                other.equipped = false;
                notes.push(`Takes off ${other.name}.`);
              }
            }
            if (ref?.strength_req && (s.str || 0) < ref.strength_req) notes.push(`${it.name} needs Strength ${ref.strength_req}: −10 ft Speed.`);
            if (ref?.stealth_disadvantage) notes.push(`${it.name} gives Disadvantage on Stealth.`);
          }
          it.equipped = c.kind === "equip";
          break;
        }
        case "damage": {
          const d = defenses();
          let amount = c.toZero ? (s.current_hp || 0) + (s.temp_hp || 0) : c.amount;
          const type = c.type ? cap(c.type) : "";
          if (type && d.immune.some((x) => lc(x.type) === lc(type))) { notes.push(`You're immune to ${type} damage: no damage.`); amount = 0; }
          else if (type && d.resist.some((x) => lc(x.type) === lc(type))) {
            const from = d.resist.find((x) => lc(x.type) === lc(type)).from;
            notes.push(`Resistance to ${type} (${from}): ${amount} halves to ${Math.floor(amount / 2)}.`);
            amount = Math.floor(amount / 2);
          }
          const absorbed = Math.min(s.temp_hp || 0, amount);
          s.temp_hp = (s.temp_hp || 0) - absorbed;
          const rest = amount - absorbed;
          if (absorbed) notes.push(`Temporary HP soak ${absorbed}.`);
          const was = s.current_hp || 0;
          s.current_hp = Math.max(0, was - rest);
          const conc = s.effects.filter((x) => refSpells.get(lc(x.name))?.concentration).map((x) => x.name);
          if (s.current_hp === 0) {
            if (rest - was >= (s.max_hp || 0)) notes.push(`That's instant death: the damage left after reaching 0 HP (${rest - was}) is at least your HP maximum.`);
            else notes.push("You drop to 0 HP: Unconscious, and you start making death saving throws.");
            if (conc.length) notes.push(`${conc.join(", ")} ends: concentration breaks when you're Incapacitated.`);
          } else if (conc.length && amount > 0) {
            notes.push(`Concentration (${conc.join(", ")}): Constitution save, DC ${Math.min(30, Math.max(10, Math.floor(amount / 2)))}. Your Con save is ${saveCalc("con").total}.`);
          }
          break;
        }
        case "heal": {
          const was = s.current_hp || 0;
          s.current_hp = Math.min(s.max_hp || 0, was + c.amount);
          if (was + c.amount > (s.max_hp || 0)) notes.push(`Healing stops at your maximum: ${was + c.amount - (s.max_hp || 0)} is wasted.`);
          if (was === 0 && c.amount > 0) notes.push("You regain consciousness, and your death saves reset.");
          break;
        }
        case "temp":
          if ((s.temp_hp || 0) >= c.amount) notes.push(`Temporary HP don't stack: you'd keep your ${s.temp_hp}.`);
          s.temp_hp = Math.max(s.temp_hp || 0, c.amount);
          break;
        case "condition-on": {
          const cond = CONDITIONS.find((x) => x.name === c.name);
          if (!(s.conditions ||= []).includes(c.name)) s.conditions.push(c.name);
          if (c.baseline) break;
          if (cond.against) notes.push(`${c.name}: attack rolls against you have ${cond.against}${cond.crit ? ", and a hit from within 5 ft is a Critical Hit" : ""}.`);
          if (cond.attackNote) notes.push(`${c.name}: ${cond.attackNote}.`);
          if (cond.only) notes.push(`${c.name} applies only ${cond.only}.`);
          if (cond.crawl) notes.push("Prone: you can only crawl, or stand up for half your Speed.");
          if (cond.incap || cond.name === "Incapacitated") {
            notes.push(`${c.name}: no actions, Bonus Actions or Reactions.`);
            const ended = s.effects.filter((x) => refSpells.get(lc(x.name))?.concentration || ["Rage", "Dodge"].includes(x.name)).map((x) => x.name);
            if (ended.length) { notes.push(`${ended.join(", ")} would end: you'd be Incapacitated.`); s.effects = s.effects.filter((x) => !ended.includes(x.name)); }
          }
          if (!cond.attack && !cond.checks && !cond.speed0 && !cond.against && !cond.incap && !cond.initiative) notes.push(`${c.name}: ${cond.text}`);
          break;
        }
        case "condition-off":
          s.conditions = (s.conditions || []).filter((x) => x !== c.name);
          break;
        case "exhaustion":
          s.exhaustion = Math.min(6, c.level);
          if (c.level >= 6) notes.push("Exhaustion 6 is death.");
          break;
      }
    }
    return notes;
  }

  // ------------------------------------------------------------ answering

  const describe = (c) => ({
    ability: () => `${ABILITY_NAMES[c.ability]} ${c.set != null ? c.set : `${c.add >= 0 ? "+" : ""}${c.add}`}`,
    "effect-on": () => `${c.cast ? "casting " : "with "}${c.name}${c.onAlly ? " on an ally" : ""}`,
    "effect-off": () => `without ${c.name}`,
    "condition-on": () => c.name,
    "condition-off": () => `no longer ${c.name}`,
    cast: () => `casting ${c.name}${c.onAlly ? " on an ally" : ""}`,
    equip: () => `wearing ${c.name}`,
    unequip: () => `without ${c.name}`,
    damage: () => (c.toZero ? "dropping to 0 HP" : `taking ${c.amount}${c.type ? ` ${c.type}` : ""} damage`),
    heal: () => `healing ${c.amount}`,
    temp: () => `${c.amount} temporary HP`,
    exhaustion: () => `exhaustion ${c.level}`,
    rest: () => `a ${c.rest} rest`,
  }[c.kind] || (() => c.kind))();

  function oddsAnswer(read, scratchChanges) {
    const ac = read.odds.ac;
    const pick = (rows) => (read.weapon ? rows.filter((r) => r.name === read.weapon || r.name === `${read.weapon}, thrown`) : rows.slice(0, 3));
    const m = { advantage: "adv", disadvantage: "dis" }[read.mode] || "normal";
    const calc = (rows) => pick(rows).map((r) => ({ name: r.name, p: ac ? hitOdds(r.hit, parseDice(r.dice).dice, ac, m).hit : attackOdds(r, m).hit }));
    const now = calc(attackRows());
    const then = scratchChanges.length ? hypothetically((s) => apply(s, scratchChanges), () => calc(attackRows())) : null;
    if (!now.length) return { value: "—", lines: [read.weapon ? `${read.weapon} isn't one of your attacks.` : "No attacks on the sheet."] };
    const vs = ac ? `AC ${ac}` : "a typical foe (your AC estimate)";
    const how = read.mode === "normal" ? "" : ` with ${read.mode}`;
    const lines = now.map((x, i) => `${x.name} vs ${vs}${how}: ${pct(x.p)}${then ? ` → ${pct(then[i].p)}` : ""} to hit.`);
    if (!ac) lines.push("No AC given: this uses the AC the odds popup believes in (typical for your level, plus anything you've logged).");
    return { value: then ? `${pct(now[0].p)} → ${pct(then[0].p)}` : pct(now[0].p), lines,
      calc: { title: `Chance to hit ${vs}${how}`, rows: now.map((x, i) => [x.name, then ? `${pct(x.p)} → ${pct(then[i].p)}` : pct(x.p)]) } };
  }

  // The answer to a what-if question, or null when it isn't one.
  function answer(q, mentions) {
    if (!isWhatIf(q)) return null;
    const read = readChanges(q, mentions);
    const scratch = read.changes.filter((c) => c.kind !== "rest");
    const restC = read.changes.find((c) => c.kind === "rest");
    if (!read.changes.length && !read.odds) return null;
    const title = read.changes.length ? `What if: ${read.changes.filter((c) => !c.baseline).map(describe).join(", ")}${read.changes.some((c) => c.baseline) ? ` (while ${read.changes.filter((c) => c.baseline).map((c) => c.name).join(", ")})` : ""}` : "Chance to hit";
    const entry = { name: title, type: "what if" };

    if (read.odds) {
      const o = oddsAnswer(read, scratch);
      return { kind: "answer", entry, exact: true, ...o, lines: [...o.lines, ...read.notes] };
    }

    if (restC) {
      const rows = restGains(restC.rest);
      return { kind: "answer", entry, exact: true, value: restC.rest === "long" ? "Long rest" : "Short rest",
        lines: rows.map(([k, v]) => `${k}: ${v}`), calc: { title: `What a ${restC.rest} rest gives back`, rows },
        actions: [{ label: `Open ${restC.rest} rest`, help: "Open the Rest dialog: it shows the same, and lets you take it.", run: () => openRest(restC.rest) }] };
    }

    // Baseline changes ("while concentrating on X") are applied on both sides.
    const base = scratch.filter((c) => c.baseline), main = scratch.filter((c) => !c.baseline);
    const now = base.length ? hypothetically((s) => apply(s, base), numbers) : numbers();
    let notes = [];
    const then = hypothetically((s) => { apply(s, base); notes = apply(s, main); }, numbers);
    const nowBy = new Map(now.map((x) => [x.key, x]));
    const changed = then.filter((x) => nowBy.get(x.key)?.value !== x.value).map((x) => ({ ...x, from: nowBy.get(x.key)?.value ?? "—" }));
    const wanted = read.targets.flatMap(keysFor);
    const isWanted = (x) => wanted.some((k) => (k.endsWith(":") ? x.key.startsWith(k) : x.key === k));
    const focus = wanted.length ? [...now.filter(isWanted).map((x) => {
      const t = then.find((y) => y.key === x.key);
      return { ...x, from: x.value, value: t?.value ?? x.value };
    })] : changed;
    const head = focus[0];
    const value = !head ? "No change" : head.from === head.value ? `${head.value} (no change)` : `${head.from} → ${head.value}`;
    const lines = [
      ...focus.slice(head ? 1 : 0, 9).map((x) => `${x.label}: ${x.from === x.value ? `${x.value} (no change)` : `${x.from} → ${x.value}`}`),
      ...(head && focus === changed ? [] : changed.filter((x) => !isWanted(x)).slice(0, 6).map((x) => `Also: ${x.label} ${x.from} → ${x.value}`)),
      ...notes, ...read.notes,
    ];
    if (!changed.length && !notes.length) lines.push("None of your numbers would change.");
    if (head) entry.name = `${title} → ${head.label}`;
    return { kind: "answer", entry, exact: true, value, lines,
      calc: changed.length ? { title: "Everything that would change", rows: changed.map((x) => [x.label, `${x.from} → ${x.value}`]) } : null };
  }

  window.WhatIf = { isWhatIf, readChanges, numbers, apply, answer };
})();
