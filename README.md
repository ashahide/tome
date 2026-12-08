# Tome

> [!IMPORTANT]
> **Tome is a free, non-commercial, independent fan tool for personal use at the gaming table.**
>
> - **Not affiliated:** it is **not affiliated with, endorsed, sponsored or approved by Wizards of the Coast LLC**.
> - **Not monetized:** it is not sold, advertised or monetized in any way.
> - **No rules content:** Tome contains no game rules. It loads them from data files you provide, under those files' own licenses (see [Rules data](#rules-data)).
> - **Personal project:** any views or opinions in it are my own, and do not represent any employer, client, organization or other affiliation of mine, past or present.
>
> Details: [LEGAL.md](LEGAL.md).

**Status:** ongoing personal project, used every week at the table. Expect changes.

A 5E-compatible character sheet that does the bookkeeping for you:
- **Combat:** HP, conditions, concentration, spell slots, rests.
- **Explanations:** every number explains where it comes from.
- **Ask:** a built-in panel answers questions about your character in plain words ("how many slots are left?", "AC with Shield of Faith?").
- **Between sessions:** spell preparation, buying and selling, and a session journal.

Characters live in a local DuckDB database. The `tome` command compiles each one into a **single self-contained HTML file** you open straight from disk, with no server and no account. Nothing leaves your computer.

| | |
|---|---|
| ![The Combat page: turn tracker, active effects and conditions, hit points, AC and spell slots](docs/screenshots/combat.png) | ![Ask answering questions about the character, with the working shown](docs/screenshots/ask.png) |
| ![The session journal with XP and linked loot, in dark mode](docs/screenshots/journal.png) | ![The phone layout](docs/screenshots/phone.png) |

## Features

- **Every number explained:** hover or tap any value to see the calculation and the rule behind it.
- **Play:**
  - turn tracker;
  - active effects with durations;
  - conditions that change your rolls;
  - concentration checks;
  - roll odds;
  - casting with slot upcasting;
  - short and long rests that know your class's recharge rules.
- **Ask:** questions answered from the sheet's own calculations, including what-ifs ("AC with Shield of Faith"). There's no language model, and nothing is sent anywhere.
- **Between sessions:**
  - preparing spells, with usage counts and your class's rules;
  - buying, selling and loot with making change, plus a money log;
  - a session journal.
- **Safety:**
  - undo and redo;
  - full history with restore;
  - recently deleted;
  - automatic database backups;
  - "changed in two places" conflict handling.
- **Anywhere:** works offline from the file, with a dark mode and a phone layout.

## Quick start

Requires [Go](https://go.dev/dl/) 1.27 or newer and a C compiler, since DuckDB uses cgo.

```sh
go build -o tome .
./tome import rules.jsonl     # load your rules data (see "Rules data" below)
./tome new "Brother Aldric"   # create a character: writes ~/Documents/Tome/brother-aldric.html
./tome                   # sync: bring offline saves back, rebuild every sheet file
```

Open the HTML file in a browser and play. Chrome, Edge and Brave save it in place; Firefox and Safari download a copy. Run `tome` now and then to bring those edits back into the database and rebuild the files.

| Command | What it does |
|---|---|
| `tome` / `tome sync` | Backs up the database, imports sheet files saved since the last sync, then rewrites every file with the current sheet code and rules. Run it after updating Tome, or whenever you want the database (and its backups and History) to have your latest edits. |
| `tome html <id or name>` | The same for one character. `-o file` also writes a copy anywhere. |
| `tome new "Name"` | Creates a character and writes its file. |
| `tome list` | Characters, ids and files. |
| `tome import <files>` | Loads rules data files (`.jsonl` or `.json`), replacing the rules reference. Checks every file first and changes nothing if any check fails; then lists what loaded, the attribution each file requires, and anything on your characters the new data doesn't have. |
| `tome serve` | Optional: the sheets in the browser from a local server, with the character list, Recently deleted and History comparisons. |

Every command that changes the database backs it up first (`-backups n`).

## Data model

All of this is in `tome.duckdb`:

| Schema | Tables | Notes |
|---|---|---|
| `main` | `characters` (scalars) plus `character_classes`, `_saves`, `_skills`, `_proficiencies` (including weapon masteries), `_items`, `_spells`, `_spell_slots`, `_hit_dice`, `_resources`, `_features`, `_ability_origins` (base score and background increase), `_effects` (active effects), `_casts` (spells cast since the last long rest and the slot each used) | Your characters. Created on start and upgraded in place when columns change (`store.Migrate`); never dropped. See `internal/store/schema.sql`. |
| `ref` | `sources`, `species`, `species_variants` (lineages, legacies, ancestries), `classes`, `subclasses`, `class_features`, `backgrounds`, `feats`, `optional_features`, `spells`, `items`, `weapon_masteries`, `skills`, `conditions`, `languages` | The rules reference, rebuilt by every `tome import` from the data files given. `sources` has one row per file (title, license, attribution); every other row names its source. See `internal/ref/schema.sql`. |

Character rows reference `ref` by name, for example `character_items.name = ref.items.name`, so plain SQL works:

```sql
SELECT c.name, i.name, r.damage, r.damage_type
FROM characters c
JOIN character_items i ON i.character_id = c.id
JOIN ref.items r ON r.name = i.name
WHERE i.equipped;
```

## Rules data

Tome has no rules built in. Spells, classes, items, feats and the rest come from data files in Tome's format, described in **[docs/data-format.md](docs/data-format.md)**: one JSON record per line (`.jsonl`), or a JSON array (`.json`).

- **Where to get data:** that's up to you, and the data's license is the data file's business. Each file starts with a `source` record giving its title, license and any attribution the license requires. Tome shows that attribution in the footer of every page and every sheet file it compiles.
- **SRD 5.2.1:** data from the System Reference Document 5.2.1 (CC-BY-4.0), checked against the official PDF, is being built in a separate project.
- **Homebrew:** `examples/homebrew.jsonl` is a small invented file with one or two records of every kind. Load it alongside other files to add your own content: `tome import rules.jsonl homebrew.jsonl`.
- **Your own files:** keep them in `rules/`, which git ignores.

## The sheet

- The sheet is split into pages (Character, Abilities, Skills & saves, Combat, Other rolls, Resources, Features, Proficiencies, Spells, Inventory, Story, Notes). A summary bar with HP, AC, initiative, speed, proficiency, passive Perception, spell DC and Hit Dice stays at the top of every page; click an entry to jump to its page. The open page is kept in the URL (`/c/1#spells`).
- **On a phone** the sheet is one column with nothing wider than the screen:
  - the top bar keeps Undo, Redo and Save; History, rests, files, Delete, Settings and Autosave are under **⋯**;
  - the summary (HP, AC, Initiative…) stays pinned while the rest of the top bar scrolls away; the page tabs scroll sideways;
  - Ask fills the screen, dialogs open as sheets from the bottom, and on touch screens pips, slot boxes and switches are bigger;
  - tap anything to see its explanation.
- **Settings** (top bar) are kept in the browser: autosave, colours (match the system, light or dark), and the odds bars. **Keyboard shortcuts** lists every shortcut; it's in Settings and in the Ask panel.
- **Search** (top bar; press `/` or Ctrl+K) works like an interactive ripgrep. Results update as you type:
  - **On the sheet:** every page, field values, collapsed feature text and every line of the notes. Enter or a click opens the page, unfolds the feature, scrolls to the match and flashes it. A notes line gets selected in place.
  - **Rules:** the loaded rules reference (spells, items, feats, species, backgrounds, conditions, skills, masteries, class features), from `GET /api/ref/search?q=`. Click a result to read it. The standalone file searches the same rules, from the copy it carries.
  - **Matching:** every word must match, in any order. A capital letter makes the search case-sensitive (smart case), and `/pattern/` is a regular expression (e.g. `/\d+d\d+ radiant/`). Use ↑↓ to move between results and Esc to close.
- Each sheet takes the colors of its main class (the highest level; ties go to the first class): gold for Paladin, blue for Wizard, green for Druid, and so on, in light and dark mode. Warnings stay red whatever the class.
- **Ask** (bottom right, or press `?`) answers questions about the character in plain words, with no language model involved. Nothing leaves your computer.
  - **What you can ask:** "How many spell slots are left?", "how many 1st level slots", "What's my AC?", "passive perception?", "How much Lay on Hands is left?", "What is Bless?", "what does Sacred Weapon do", "what is prone", "how many javelins", "AC and initiative".
  - **Where answers come from:** the same calculations the sheet uses, so they always agree with it. Each answer has **How it's worked out** (the tooltip's working), **Show on sheet**, and **Rules** where there are rules to open.
  - **Finding names:** `web/static/fuzzy.js` finds the things a question names. It allows typos, plurals and partly typed words ("whats my athletcs", "channel divnity").
  - **Accuracy:**
    - Short words must match exactly, and the typos allowed grow with word length.
    - When a typo is read as a name, the answer says so ("Read 'shild of faith' as Shield of Faith").
    - Things on your sheet win over rules namesakes, which are offered under **Also** (the Shield you carry, then the Shield spell).
    - "How many" picks the limited use and "what is" picks the feature.
    - When two different names match equally well, it asks which one you mean; when nothing matches, it says so and suggests close names.
- **What if** questions in Ask are worked out on a scratch copy of the character. Nothing on the sheet changes.
  - **The answer:** what you asked about, before → after ("AC with Shield of Faith?" → 18 → 20), what else would change, and anything to know.
  - **Spells and effects:** "what if I cast Bless" (spends the slot, or a free cast first), "with Haste", "without Bless", "cast Shield of Faith on Aldric" (an ally: your numbers stay), "Bless while concentrating on Shield of Faith" (which would end).
  - **Damage and healing:**
    - "what if I take 14 poison damage" counts your resistances and immunities, and temporary HP soak damage first.
    - It works out the concentration save DC, dropping to 0 HP, and instant death.
    - "heal 10" and "10 temp HP" (which don't stack) work too.
  - **Abilities and gear:** "Strength 18", "+2 Charisma", "AC without my shield", "what if I wear plate armor" (takes off your armor; a Strength requirement and Stealth disadvantage are noted).
  - **Exhaustion and rests:** "with 2 levels of exhaustion", "what if I take a short rest".
  - **Conditions:** "AC while prone", "what if I'm stunned" (Strength and Dexterity saves fail; concentration would end).
  - **Hit chances:** "chance to hit AC 15 with my warhammer", with advantage or disadvantage, or with Bless (before → after). Without an AC, it uses the odds popup's estimate.
  - `hypothetically(change, compute)` in `sheet.js` runs any calculation on a changed copy; `web/static/whatif.js` reads the question.
- **Portrait:** on the Character page, click the frame, drop an image on it or paste one. It is scaled down to 900 px on its longest side, re-encoded as JPEG (about 150–250 KB) and saved with the character in `characters.portrait` as a data URL. That way the standalone file carries it too. It also appears in the summary bar and on the character list (`GET /c/{id}/portrait`). **Copy prompt** builds a description for an image generator from the sheet: species, class, title, deity, Appearance and equipped gear.
- Almost everything has an explanation popup: hover it, focus it with the keyboard, or tap it on a touch screen to pin it. Values with a dotted underline show their calculation step by step. Everything else explains what it is or what to enter.
- **Combat** puts a whole fight on one page, so you don't switch tabs mid-fight.
  - **Side column** (sticky on wide screens; on narrow screens it sits above your turn):
    - HP with Damage and Heal, death saves and Exhaustion;
    - AC, initiative and speed;
    - the round counter (Start combat, Next round, End) with what you're concentrating on, and all six saving throws (Bless's +1d4 included);
    - **Spell slots:** a box per slot (click to mark it spent or get it back), slots left per level, and a log of spells cast since the last long rest with **Undo last**. It warns when a second slot is spent in the same combat round;
    - limited uses (Channel Divinity, free casts...) as clickable circles, synced with the Resources page; pools like Lay on Hands take an amount;
    - senses and defenses.
  - **Conditions** (under Active effects): switch on Blinded, Poisoned, Prone, Restrained and the rest of the 2024 conditions while they apply. The sheet takes them into account everywhere:
    - Advantage and Disadvantage on attack rolls, ability checks, saves and Initiative, shown on the odds bars and as **ADV** / **DIS** tags. Both at once cancel out.
    - Automatic failures (Strength and Dexterity saves while Paralyzed, Stunned, Petrified or Unconscious) show as **FAIL**.
    - Speed 0 (Grappled, Restrained…), passive scores −5 under Disadvantage, and Petrified's Resistance to all damage.
    - What attackers get against you is listed with your AC.
    - 0 HP counts as Unconscious, which brings Prone and Incapacitated (dashed chips). Becoming Incapacitated ends concentration, Rage and Dodge, as one undoable step.
    - Ask works with them: "AC while prone", "what if I'm poisoned", "Dex save while restrained".
  - **Concentration saves:** losing HP while concentrating (Damage, or typing a lower Current or Temp HP) puts a prompt under Hit points: "Concentration save for Bless? Con save DC 12 (you have +2 + 1d4)" with **Passed** and **Failed — end Bless**. It stays until answered, queues one save per source of damage, and at 0 HP says concentration ends.
  - **Main column:** everything you can do on a turn, with the roll each needs, worked out from the sheet:
    - the turn's limits, including the 2024 rule of one spell slot per turn, and the active effects (below);
    - attacks with each equipped weapon, Grapple and Shove. A melee weapon with Thrown (Javelin, Handaxe, Dagger, Spear) gets two rows: **melee** (reach, Versatile) and **thrown** (a ranged attack with the same ability: range, how many you carry, no Versatile, the ranged Disadvantage rules);
    - prepared spells, sorted into action, bonus action and reaction, with spell attack or save DC, damage or healing dice, and slots left;
    - class, species and feat features, sorted by the action type their rules text names, with their tracked uses;
    - the basic actions and weapon-mastery riders.
  - **Roll odds:** every row that rolls a d20 has a small widget to the right of the roll. That covers attacks, spell attacks, saves, skills, initiative, death saves and concentration.
    - It's a histogram of the possible totals: a flat block of 20 equal bars for d20+4, with rounded edges once dice like Bless's 1d4 are added.
    - It's marked every 5 points with the chance to reach each mark ("10+ 75% · 15+ 50% · 20+ 25%").
    - Attack rolls count a natural 1 as a miss and a natural 20 as a hit. Rows with Disadvantage (Stealth in chain mail) use the lower of two d20s.
    - On the saves and skills lists, the widgets share one scale, so the marks line up and better bonuses sit further right.
    - Hover a widget for the numbers in words. Click an attack's widget for its odds against the target, in plain words: the AC to expect (a typical foe at your level until you log rolls), what you need on the die, average damage on a hit, on a crit and per swing, and Advantage or Disadvantage.
    - **Learn its AC:** log each total that hit or missed. Bayes' rule narrows the AC (a hit with 17 means AC ≤ 17, a miss with 12 means AC > 12) and every attack's odds update. Ending combat or **New target** forgets the log.
  - **Rest** (side column, and the top bar) opens a summary before you rest: what comes back (HP, Hit Dice, slots, which uses, exhaustion) and which effects end. A short rest is where you spend Hit Dice: let the sheet roll, or type in what your own die shows. Cancel gives back any Hit Dice spent there. Skill modifiers aren't repeated here: they're on Skills & saves.
  - **Cast** (on each prepared leveled spell, here and on the Spells page) spends the slot, logs the cast, and switches on the spell's active effect (Bless, Shield of Faith...). With more than one way to cast it, it asks which: a free cast from a feature, a higher-level slot (upcast), a pact slot, or as a ritual.
- **Skills & saves** has every roll the DM calls for: the six saving throws, the 18 skills, passive scores, and plain ability and tool checks.
  - Proficient rows are highlighted, with a **Prof +2** or **Expertise +4** tag.
  - Bonuses and penalties in play get their own tags: **+1d4 Bless** (green), **−2 Exhaustion** (red), **DIS** for disadvantage. Proficient saves are outlined in the Combat side column too.
- **Other rolls** has death saves, concentration, initiative, Hit Dice (spend them here on a short rest), jumping and holding your breath, and spells with long casting times.
- **Active effects** (on Combat) switch on spells and features while they last: Shield of Faith, Shield, Mage Armor, Haste, Longstrider, Bless, Heroism, Divine Favor, Protection from Evil and Good, Sacred Weapon, Rage and Dodge, offered when the character can use them. AC, attack rolls, damage, saves, speed and defenses include them, and their tooltips list each one as a row. Only one concentration effect can be on at a time.
  - Each effect shows how to start it, what it costs and what's left (slot level and slots left, or Channel Divinity and similar uses), how long it lasts, what ends it early, and when it's worth using.
  - **Who it's on:** spells that can target someone else (Shield of Faith, Bless, Heroism, Haste, Longstrider, Mage Armor, Protection from Evil and Good) have **Me / Someone else / Me + others**, with a name box, on the effect and in the Cast menu. On someone else, it still uses your concentration and counts down, but your numbers don't change. It's saved in `character_effects.target` and `.who`.
  - A status line says whether it's on and who it's on ("Active on me", "Active on ally (Aldric)", "Active on me + allies") (with time left), "should be off" (concentrating at 0 HP, Sacred Weapon without a melee weapon, Rage in Heavy armor, Mage Armor under armor), or "can't start now" (no slots or uses left, raging, untrained armor).
  - **Start combat / Next round / End** (beside HP on the Combat page) count timed effects down; 1 minute is 10 rounds. They switch off when they run out: Bless after 10 rounds, Dodge and Shield on your next turn. Outside combat, **+1 min** and **+10 min** pass time.
  - A short rest is an hour (only Mage Armor survives); a long rest clears everything. Switching an effect on by hand doesn't spend the slot or use; the spell's Cast button does both.
- **Score origins** (on Abilities) optionally records each score's base and background increase. It checks point buy (27 points, 8–15) or the standard array, and the background's +2/+1 or +1/+1/+1 pattern against its listed abilities. Anything else in the final score shows as "Other" (feats, ASIs).
- Derived values are computed in the page:
  - ability modifiers, proficiency bonus, saves, skills and passives;
  - AC from equipped armor and shield (an untrained shield adds nothing), with armor-training, heavy-armor Strength and Stealth warnings;
  - attacks from equipped weapons, including mastery properties for weapons you have mastered, and Grapple/Shove DCs;
  - spell DC, spell attack, multiclass spell slots, and cantrips and prepared spells against the class tables;
  - exhaustion (−2 per level to d20 tests, −5 ft speed per level) and carrying weight.
- Choosing a species sets speed, size and Common. A background adds its skills, tool and origin feat, and tells you which abilities to raise. The first class you choose sets saving throws, armor training, weapon and tool proficiencies, and how many weapons you can master.
- Class, subclass, species, lineage and background features are listed automatically up to your level. Click a spell, item, skill, feat or mastery to read its full text.
- **Class, species and feat rest rules:** the sheet knows the limited uses features give at your level in the 2024 rules, and when they come back. That covers Rage, Channel Divinity, Wild Shape, Second Wind, Action Surge, Focus Points, Sorcery Points, Lay on Hands, Bardic Inspiration (short rest from Bard 5), Breath Weapon, Stonecunning and the like. It also counts free casts written in a spell's notes ("1 free cast per long rest").
  - **From your features** (Resources page) lists each one next to what you track. **Add** the ones you don't track, and **Fix** a wrong maximum or recharge (after a level-up, for instance). Rests use each tracked use's recharge.
  - The Rest dialog adds a **Class, species & feats** section:
    - **Wizard:** Arcane Recovery, picking the slots to recover within your budget, once per long rest.
    - **Sorcerer 5:** Sorcerous Restoration.
    - **Ranger 10:** Tireless removes an exhaustion level on a short rest.
    - **Human:** Resourceful gives Heroic Inspiration on a long rest.
    - A checklist of "whenever you finish a Long Rest, you can…" choices from your features, such as changing Weapon Mastery or replacing a prepared spell.
- Hit dice are tracked per die size, and Roll spends one and heals. A long rest restores HP, all Hit Dice, slots and resources, and removes one exhaustion level; a short rest restores short-rest resources and pact slots, plus one use of resources set to "1 per short, all on long" (Channel Divinity).
- Spells cycle through not prepared → prepared → always prepared (oath spells and the like, which don't count against the class limit).
- **Session journal** (top of the Notes page): one entry per session with a date, title, XP and notes. XP typed in an entry is added to the sheet's XP, and changing or removing it adjusts the total. Loot… and Buy… inside an entry log the money with that session, and the money log links back to it. The top-bar search finds journal lines, Ask answers "when did we meet the dragon?" and "what happened last session?", and Export Markdown downloads the whole journal. It's stored in DuckDB with the character, so it's in the file and in History.
- **Buy…, Sell… and Loot…** on the Inventory page. Buying takes the price from your coins, smallest coins first, breaking a bigger coin and making change when needed, and adds the item (items in the rules fill in their price; "50 ft of rope" finds Rope). Untick "Add it to my inventory" for services such as a night at the inn. Selling defaults to half price. Loot splits coins among the party and adds the items you keep. All three warn when you'd go over your carrying capacity, are one Undo step each, and are written to a dated **money log** kept with the character. Ask answers "can I afford plate armor?" and "how much did I spend this session?".
- **Prepare spells…** (on the Spells page, and offered at the end of a long rest) lists your prepared spells against the class limit, with the class's 2024 rule: Clerics and Druids re-pick any number from their list, Wizards from their spellbook, Paladins and Rangers swap one; other casters change spells only on a level-up. Each spell shows how often you've cast it with the Cast button and how many long rests ago, and spells unused for three long rests are marked as candidates to swap out. The change is one Undo step. Ask answers "which prepared spells am I not using?".
- **Export JSON** downloads the character as JSON.

## API

| Method | Path | |
|---|---|---|
| GET | `/api/characters` | list |
| GET | `/c/{id}/standalone.html` | self-contained sheet (see `tome html`) |
| GET / PUT / DELETE | `/api/characters/{id}` | one character as a single JSON document (PUT also rewrites its library file, named in the `X-Tome-File` header; `PUT ?label=Long+rest` labels the version it records). DELETE moves it to Recently deleted (`?forever=1` removes it for good); a deleted character answers 410 Gone |
| POST | `/api/characters/{id}/restore` | bring a character back from Recently deleted |
| GET / DELETE | `/api/characters/{id}/conflict` | a library file and the database both changed: the file's copy (a version) and how it differs (`differences`), or 204; DELETE marks it decided |
| GET | `/api/characters/{id}/versions` | saved versions, newest first: `[{version, started_at, saved_at, label, changes}]` |
| GET | `/api/characters/{id}/versions/{v}` | the character as it was at a version (with today's portrait) |
| GET | `/api/ref/{kind}/{name}` | reference row (`spells`, `items`, `feats`, `species`, `backgrounds`, `classes`, `skills`, `conditions`, `languages`, `optional_features`, `weapon_masteries`; `species_variants/{name}?species=`, `subclasses/{short}?class=`) |
| GET | `/api/ref/class-features?c=Fighter:Champion` | class and subclass features |
| GET | `/api/ref/search?q=fire+bolt&limit=40` | full-text rules search: every word must match, smart case, `/regex/`; returns `{total, hits: [{kind, name, extra, snippet}]}` |
| GET | `/c/{id}/portrait` | the character's portrait image |

## Layout

```
main.go                  CLI: sync, html, new, list, import, serve
internal/ref/            the data format (format.go) and loading it into the ref schema (load.go)
internal/store/          character schema, load/save
internal/server/         HTTP handlers, embeds JSON into the page
web/                     sheet.html, index.html, static/sheet.{js,css} (compiled into the binary)
tests/browser/           browser tests (pytest + Playwright) and their test character
tests/data/              SRD 5.2.1 rules data for the tests (see its README)
examples/                an invented example data file
docs/data-format.md      the rules data format
tests/js/                unit tests for web/static/fuzzy.js (node --test)
```

## Tests

```sh
make test            # go vet, Go tests, JS unit tests (node), then the browser tests
make test-browser ARGS="-k history"
```

The browser tests drive the real sheet in Chromium.
- **Requirements:** [uv](https://docs.astral.sh/uv/) and Chromium. `/usr/bin/chromium` is used if it exists; set `TOME_CHROMIUM` to use another, or run `playwright install chromium`.
- **Data:** they load `tests/data/srd-5.2.1.jsonl` (SRD 5.2.1 only, checked against the official PDF) into a database of their own, with the test character in `tests/browser/fixtures/paladin.json`. Your `tome.duckdb` is never touched.
- **Coverage:**
  - every control and value has a tooltip;
  - combat, casting and concentration;
  - conditions;
  - roll odds;
  - rests and rest rules;
  - undo and history;
  - Ask: each answer equals the sheet's own number, and what-if questions never change the sheet;
  - the library file (autosave, saving offline in place, syncing back, changes in both places);
  - Recently deleted, Settings and the shortcuts list;
  - the phone layout (390 × 844, touch);
  - search.

## Continuous integration

GitHub Actions runs `go vet`, the Go tests and the JS unit tests on every push and pull request (`.github/workflows/test.yml`). The browser tests run locally with `make test`.

## License

Tome's source code is under the [MIT License](LICENSE). It covers the code only, not any rules data loaded into Tome. Rules data is under whatever license its file states.

The test data in `tests/data/` includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

See [LEGAL.md](LEGAL.md) for the full notice.
