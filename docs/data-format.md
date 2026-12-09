# Rules data format (version 2)

Tome contains no rules data. It loads rules from data files in the format below: spells, classes, items and the rest of what the sheet looks up. Where those files come from is up to whoever makes them. A separate project is building them from the SRD 5.2.1. `examples/homebrew.jsonl` is a small invented example of every kind of record.

Every record is flat: keys with plain values (text, numbers, true or false, or a list of names). Nothing is nested.

```json
{"kind": "spell", "name": "Ember Mote", "level": 0, "classes": ["Lampwarden"], "cantrip_damage": "1d6", "text": "A spark leaps from your hand."}
```

**Checking and fixing files:** `node scripts/lint-data.js FILE...` lists every problem with its line and a likely fix, and `--fix` fixes what it safely can and lays the file out. See [Checking data files](#checking-data-files).

`web/static/rules.js` implements this document: if they disagree, it's a bug in one of them.

A sheet uses the files chosen on Tome's start screen, or with **Rules data** in the top bar (under **⋯** on a phone), and keeps a copy of them in its file. Choosing files replaces all the rules data a sheet has. Every file is checked first, and if any check fails, nothing changes. A sheet's copy is checked again each time the sheet opens, since a sheet file can come from anyone.

## Files

- **`.jsonl`:** one record per line, each a JSON object. Blank lines are ignored.
- **`.json`:** one JSON array of records.
- **Encoding:** UTF-8, with no byte-order mark.
- **Several files:** they combine into one reference, for example a rules file plus a homebrew file. A name used twice for the same kind is an error, and the error names both files.

## Records

Every record has a `kind` and, except `source` and `class_level`, a `name`. Fields not listed for a kind are an error, so typos are caught rather than ignored.

**Required fields** are only these: `title` and `license` for `source`; `hit_die` for `class`; `class` and `level` for `class_level`; `class` for `subclass`; `class` and `level` for `class_feature`; `species` for `species_variant`; `feature_type` for `optional_feature`; `level` for `spell`; `category` for `item`; `ability` for `skill`. Every other field, `text` included, can be left out or set to `null`.

Names are written as they should be displayed ("Fire Bolt"). Tome matches them ignoring case, spacing and punctuation, so a character's "fire bolt" finds "Fire Bolt".

Values used throughout:

- **Ability:** `str`, `dex`, `con`, `int`, `wis` or `cha`.
- **Lists:** a JSON list of names, such as `["str", "con"]`.
- **Dice:** `NdM`, as in `1d10`: N from 1 to 99, M one of 4, 6, 8, 10, 12, 20 or 100. Weapon damage can also be a flat number from 0 to 999, as in `"1"`.
- **Numbers:** whole numbers are 0 or more (up to 1,000,000,000) unless a range is given; `weight` is any number, 0 or more.
- **Empty text:** a string that is empty or only spaces counts as left out, so a required field can't be `""`.

### Rules text

`text` is plain text. The sheet always shows it escaped, so HTML or Markdown appears literally. Formatting:

- **Paragraphs:** separated by a blank line.
- **Lists:** lines starting with `• ` (a bullet and a space) form a list.
- **Tables:** consecutive lines that contain ` | ` form a table, and the first of them is the header row. A line just before them, without ` | `, is the caption.
- **Run-in headings:** "Name. Text…" on one line, as the rules books do. These are kept as written.

Example: `"Choose one:\n\n• Option one.\n• Option two.\n\nd4 | Effect\n1 | Nothing happens.\n2–4 | Something does."`

### `source`: required, once per file

Says where a file's records come from and under what terms. Tome shows `attribution` in the footer of every sheet that uses the data.

| Field | Type | |
|---|---|---|
| `title` | string | Shown as each entry's source when you read it, in the Rules data list and in the footer, e.g. "SRD 5.2.1". |
| `version` | string, optional | |
| `license` | string | E.g. "CC-BY-4.0", or "Homebrew, all rights reserved". |
| `attribution` | string, optional | The notice the license requires, verbatim. |
| `url` | string, optional | |

### `class`

| Field | Type | |
|---|---|---|
| `hit_die` | integer | 4 to 20 (normally 6, 8, 10 or 12). |
| `saves` | ability[] | Saving throw proficiencies. |
| `spellcasting_ability` | ability, optional | |
| `caster_progression` | optional | `full`, `half` (rounded up, from level 1), `third` or `pact`. |
| `subclass_title` | string | E.g. "Paladin Subclass". |
| `armor_training` | string[] | `light`, `medium`, `heavy`, `shield`. |
| `weapon_proficiencies` | string[] | `simple`, `martial`, or weapon names. |
| `tool_proficiencies` | string[] | |
| `skill_count` | integer, optional | How many skills a character picks, 1 to 18. |
| `skill_options` | string[], optional | The skills to pick from. Leave it out for a choice of any skill. |
| `text` | string, optional | |

The class's table (slots, cantrips, prepared spells, masteries and feats by level) is written as `class_level` records.

### `class_level`

One row of a class's table. It has no `name`: its `class` and `level` say which row it is.

| Field | Type | |
|---|---|---|
| `class` | string | The class. |
| `level` | integer | 1 to 20. |
| `cantrips` | integer, optional | Cantrips known. |
| `prepared_spells` | integer, optional | Spells prepared. |
| `slots_1` … `slots_9` | integer, optional | Spell slots of each spell level. Pact casters give their slots at their slot level. |
| `weapon_masteries` | integer, optional | Weapons the character can master. |
| `feat` | optional | A feat the class grants at this level: `origin`, `general`, `fighting_style` or `epic_boon`. |

A value holds from its level until a later level changes it, so only the levels where something changes need a record. `feat` counts at its own level only.

```json
{"kind": "class_level", "class": "Lampwarden", "level": 1, "cantrips": 2, "prepared_spells": 2, "slots_1": 2}
{"kind": "class_level", "class": "Lampwarden", "level": 3, "prepared_spells": 4, "slots_1": 3}
{"kind": "class_level", "class": "Lampwarden", "level": 4, "feat": "general"}
```

### `subclass`

| Field | Type | |
|---|---|---|
| `class` | string | The class's name. |
| `short_name` | string, optional | How the sheet refers to it, e.g. "Devotion" for "Oath of Devotion". Defaults to `name`. |
| `caster_progression` | optional | As for classes, for subclasses that add spellcasting. |
| `spellcasting_ability` | ability, optional | |
| `text` | string, optional | |

### `class_feature`

| Field | Type | |
|---|---|---|
| `class` | string | |
| `subclass` | string, optional | The subclass's `short_name`. Leave it out for features of the class itself. |
| `level` | integer | 1–20. |
| `text` | string | |

The same feature name can appear at several levels. A class's subclass feature ("Paladin Subclass" at level 3) is an ordinary `class_feature`.

### `species` and `species_variant`

| `species` field | Type | |
|---|---|---|
| `size` | string | `small`, `medium`, or `small or medium` (the player chooses). |
| `speed` | integer | Feet. |
| `darkvision` | integer, optional | Feet. |
| `creature_type` | string | E.g. "humanoid". |
| `text` | string | |

A `species_variant` is a lineage, legacy or ancestry: `species` (the species' name) and `text`, the traits it adds or replaces.

### `background`

| Field | Type | |
|---|---|---|
| `ability_scores` | ability[3] | The three abilities it can increase. |
| `feat` | string | The origin feat, as printed: "Magic Initiate (Cleric)". Tome links it to the feat whose name the text starts with. |
| `skills` | string[] | |
| `tools` | string[] | |
| `text` | string | |

### `feat` and `optional_feature`

| `feat` field | Type | |
|---|---|---|
| `category` | string | `origin`, `general`, `fighting_style` or `epic_boon`. |
| `repeatable` | boolean, optional | |
| `prerequisite` | string, optional | As printed. |
| `ability_increase` | string, optional | As printed, e.g. "Increase your Strength or Dexterity by 1". |
| `text` | string | |

An `optional_feature` is a class option chosen from a list, such as an Eldritch Invocation or a Metamagic option: `feature_type` (e.g. "Eldritch Invocation"), an optional `prerequisite`, and `text`.

### `spell`

| Field | Type | |
|---|---|---|
| `level` | integer | 0 for a cantrip, up to 9. |
| `school` | string | |
| `casting_time`, `range`, `components`, `duration` | string | As printed. |
| `concentration`, `ritual` | boolean | |
| `classes` | string[] | Classes whose spell list includes it. |
| `text` | string | |
| `attack` | optional | `melee` or `ranged`, for spell attacks. |
| `saves` | ability[], optional | Saving throws it calls for. |
| `damage_types` | string[], optional | |
| `conditions` | string[], optional | Conditions it can impose. |
| `heals` | boolean, optional | |
| `cantrip_damage` | dice, optional | A cantrip's damage at level 1, e.g. `1d10`. It gains a die at character levels 5, 11 and 17 (`2d10`, `3d10`, `4d10`). |
| `cantrip_damage_5`, `cantrip_damage_11`, `cantrip_damage_17` | dice, optional | For a cantrip that grows differently: its damage from that level. |

The sheet rolls the first dice expression in `text` when a spell has no `cantrip_damage`.

### `item`

| Field | Type | |
|---|---|---|
| `category` | string | `melee_weapon`, `ranged_weapon`, `ammunition`, `light_armor`, `medium_armor`, `heavy_armor`, `shield`, `adventuring_gear`, `tools`, `artisans_tools`, `gaming_set`, `instrument`, `spellcasting_focus`, `food_and_drink`, `mount`, `tack_and_harness` or `vehicle`. |
| `weight` | number, optional | Pounds. |
| `cost_cp` | integer, optional | In copper pieces: 1 gp is 100. |
| `weapon_category` | optional | `simple` or `martial`. |
| `damage`, `versatile_damage` | dice, optional | |
| `damage_type` | string, optional | |
| `properties` | string[], optional | `ammunition`, `finesse`, `heavy`, `light`, `loading`, `reach`, `thrown`, `two_handed`, `versatile`. |
| `mastery` | string, optional | A `weapon_mastery` name. |
| `range` | string, optional | Normal/long in feet: "80/320". |
| `ac` | integer, optional | Base AC for armor, or the bonus for a shield. |
| `stealth_disadvantage` | boolean, optional | |
| `strength_requirement` | integer, optional | |
| `text` | string, optional | |

### Short kinds

`skill`: `ability` and `text`. `condition`: `text`. `weapon_mastery`: `text`. `language`: `type` (`standard` or `rare`), optional `typical_speakers` and `script`.

## Checks when files are chosen

- **Structure:** every record has a known `kind`, the fields listed for it, and the right types and values.
- **References:** every name a record refers to exists: a subclass's class; a class feature's class and subclass; a species variant's species; a spell's classes; a weapon's mastery; a background's feat; a class's skill options; a class level's class.
- **JSON:** no key appears twice in one object, and nothing is nested more than 8 levels deep.
- **Limits:** files up to 50 MiB, strings up to 50,000 bytes (UTF-8), and no control or invisible characters except the line break `\n` (tabs and carriage returns are rejected too).
- **Where:** each problem names the file and the line (`.jsonl`) or record number (`.json`).
- **Characters:** before new files replace a sheet's rules data, Tome lists the character's class, species, lineage, background, spells and items that the new data doesn't have. Those entries stay on the sheet as the player's own, keeping their notes, without rules text.

## Checking data files

`scripts/lint-data.js` runs the same checks as Tome on files you're editing, so a file it passes loads in Tome. It needs [Node.js](https://nodejs.org) 20 or later and nothing else. Give files that are used together at once, so names one file uses from another are found.

```sh
node scripts/lint-data.js rules/my-homebrew.jsonl tests/data/srd-5.2.1.jsonl
```

```text
my-homebrew.jsonl:4: unknown field lvl (did you mean "level"?)
my-homebrew.jsonl:9: item "Rope": category: "adventuring gear" is not one of … (did you mean "adventuring_gear"?)
2 problems. --fix fixes them all.
```

- **`--fix`:** fixes what it can be sure of and writes the file back. It fixes misspelled field names and kinds, values written differently from the format (`"Strength"` for `str`, `"1D6"` for `1d6`, `"10"` for `10`, `"yes"` for `true`, one name where a list is wanted), and tabs, Windows line breaks and invisible characters. It also lays each record out on one line, `kind` and `name` first, and converts format 1 files to format 2. It lists every change and every problem left to fix by hand. It doesn't change a line that isn't JSON or that gives a key twice.
- **`--check`:** fails if a file isn't laid out as `--fix` would write it.
- **`--to json` or `--to jsonl`:** writes a copy in the other kind of file beside the original. It never overwrites a file.
- **Exit status:** 0 when there are no problems, 1 when there are, 2 for a mistake in the command.

### In an editor

The [format's JSON Schema](data-format.schema.json) (`docs/data-format.schema.json`) describes `.json` data files for editors: those that read schemas complete field names and underline mistakes as you type. In VS Code, add to your settings:

```json
"json.schemas": [{ "fileMatch": ["rules/*.json"], "url": "./docs/data-format.schema.json" }]
```

Write a `.json` file there, then convert it with `--to jsonl` if you want one.

## Format 1

Format 1 kept a class's table inside the class record, as lists of 20 levels, and a cantrip's damage as an object of levels. Tome still reads format 1 files and sheets, converting them as it loads. `node scripts/lint-data.js --fix FILE` rewrites a format 1 file in format 2.
