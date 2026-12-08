package ref

import (
	"bytes"
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// The data format is documented in docs/data-format.md. This file holds
// its definition: the kinds of record, their fields, and the checks a
// record must pass. Values are checked here and translated to the codes
// the sheet uses in the ref tables (see the maps at the end).

// FormatVersion is the version of docs/data-format.md this reads.
const FormatVersion = 1

type fieldType int

const (
	tString       fieldType = iota
	tInt                    // a whole number
	tNumber                 // any number
	tBool                   //
	tStrings                // array of strings
	tAbility                // str, dex, con, int, wis or cha
	tAbilities              // array of abilities
	tLevelInts              // 20 non-negative integers, one per class level
	tSlots                  // 20 arrays of 9 non-negative integers
	tLevelCounts            // {"level": count}
	tLevelDice              // {"level": "NdM"}
	tSkillChoices           // {"count": n, "from": [skill names]}; no "from" means any skill
	tFeatGrants             // [{"level": n, "category": c}]
	tDice                   // "NdM", or a flat number like "1"
)

type field struct {
	name     string
	typ      fieldType
	required bool
	enum     []string // allowed values for a tString or each element of a tStrings
	min, max int      // for tInt; both zero means any non-negative value
}

func req(name string, t fieldType) field { return field{name: name, typ: t, required: true} }
func opt(name string, t fieldType) field { return field{name: name, typ: t} }
func oneOf(f field, values ...string) field {
	f.enum = values
	return f
}
func between(f field, lo, hi int) field {
	f.min, f.max = lo, hi
	return f
}

var (
	casterValues  = []string{"full", "half", "third", "pact"}
	featCategory  = []string{"origin", "general", "fighting_style", "epic_boon"}
	itemCategory  = sortedKeys(itemCategories)
	itemProperty  = sortedKeys(itemProperties)
	sizeValues    = sortedKeys(sizes)
	attackValues  = []string{"melee", "ranged"}
	languageTypes = []string{"standard", "rare"}
)

// kinds lists every kind of record and its fields. "kind" and, except for
// source, "name" are required in every record and not listed here.
var kinds = map[string][]field{
	"source": {
		req("title", tString), opt("version", tString), req("license", tString),
		opt("attribution", tString), opt("url", tString),
	},
	"class": {
		between(req("hit_die", tInt), 4, 20), opt("saves", tAbilities), opt("spellcasting_ability", tAbility),
		oneOf(opt("caster_progression", tString), casterValues...), opt("subclass_title", tString),
		oneOf(opt("armor_training", tStrings), "light", "medium", "heavy", "shield"),
		opt("weapon_proficiencies", tStrings), opt("tool_proficiencies", tStrings),
		opt("skill_choices", tSkillChoices), opt("spell_slots", tSlots), opt("prepared_spells", tLevelInts),
		opt("cantrips", tLevelInts), opt("weapon_masteries", tLevelCounts), opt("feat_grants", tFeatGrants),
		opt("text", tString),
	},
	"subclass": {
		req("class", tString), opt("short_name", tString), oneOf(opt("caster_progression", tString), casterValues...),
		opt("spellcasting_ability", tAbility), opt("text", tString),
	},
	"class_feature": {
		req("class", tString), opt("subclass", tString), between(req("level", tInt), 1, 20), opt("text", tString),
	},
	"species": {
		oneOf(opt("size", tString), sizeValues...), opt("speed", tInt), opt("darkvision", tInt),
		opt("creature_type", tString), opt("text", tString),
	},
	"species_variant": {req("species", tString), opt("text", tString)},
	"background": {
		opt("ability_scores", tAbilities), opt("feat", tString), opt("skills", tStrings), opt("tools", tStrings),
		opt("text", tString),
	},
	"feat": {
		oneOf(opt("category", tString), featCategory...), opt("repeatable", tBool), opt("prerequisite", tString),
		opt("ability_increase", tString), opt("text", tString),
	},
	"optional_feature": {req("feature_type", tString), opt("prerequisite", tString), opt("text", tString)},
	"spell": {
		between(req("level", tInt), 0, 9), opt("school", tString), opt("casting_time", tString), opt("range", tString),
		opt("components", tString), opt("duration", tString), opt("concentration", tBool), opt("ritual", tBool),
		opt("classes", tStrings), opt("text", tString), oneOf(opt("attack", tString), attackValues...),
		opt("saves", tAbilities), opt("damage_types", tStrings), opt("conditions", tStrings), opt("heals", tBool),
		opt("cantrip_dice", tLevelDice),
	},
	"item": {
		oneOf(req("category", tString), itemCategory...), opt("weight", tNumber), opt("cost_cp", tInt),
		oneOf(opt("weapon_category", tString), "simple", "martial"), opt("damage", tDice), opt("versatile_damage", tDice),
		opt("damage_type", tString), oneOf(opt("properties", tStrings), itemProperty...), opt("mastery", tString),
		opt("range", tString), opt("ac", tInt), opt("stealth_disadvantage", tBool), opt("strength_requirement", tInt),
		opt("text", tString),
	},
	"weapon_mastery": {opt("text", tString)},
	"skill":          {req("ability", tAbility), opt("text", tString)},
	"condition":      {opt("text", tString)},
	"language": {
		oneOf(opt("type", tString), languageTypes...), opt("typical_speakers", tString), opt("script", tString),
	},
}

// Record is one checked record: its kind and its fields as Go values
// (string, int, float64, bool, []string, or JSON-ready maps and slices).
type Record struct {
	Kind   string
	Name   string
	Fields map[string]any
	Line   int // line in its file (the record's index for a .json file)
}

func (r Record) str(k string) string {
	s, _ := r.Fields[k].(string)
	return s
}

func (r Record) strs(k string) []string {
	s, _ := r.Fields[k].([]string)
	return s
}

// Limits on what a file may contain.
const (
	MaxFileBytes   = 50 << 20
	MaxStringBytes = 50_000
)

// Parse reads the records of one file: a JSON array (.json) or one object
// per line (.jsonl). Every problem found is returned, with its line.
func Parse(name string, data []byte) ([]Record, []error) {
	if len(data) > MaxFileBytes {
		return nil, []error{fmt.Errorf("%s: larger than %d MiB", name, MaxFileBytes>>20)}
	}
	if !utf8.Valid(data) {
		return nil, []error{fmt.Errorf("%s: not valid UTF-8", name)}
	}
	if bytes.HasPrefix(data, []byte("\xef\xbb\xbf")) {
		return nil, []error{fmt.Errorf("%s: starts with a byte-order mark", name)}
	}
	var raws []json.RawMessage
	var lines []int
	if strings.HasSuffix(strings.ToLower(name), ".json") {
		if err := json.Unmarshal(data, &raws); err != nil {
			return nil, []error{fmt.Errorf("%s: not a JSON array of records: %v", name, err)}
		}
		for i := range raws {
			lines = append(lines, i+1)
		}
	} else {
		for i, line := range bytes.Split(data, []byte("\n")) {
			if len(bytes.TrimSpace(line)) == 0 {
				continue
			}
			raws = append(raws, json.RawMessage(line))
			lines = append(lines, i+1)
		}
	}
	var out []Record
	var errs []error
	for i, raw := range raws {
		r, err := parseRecord(raw)
		if err != nil {
			unit := "line"
			if strings.HasSuffix(strings.ToLower(name), ".json") {
				unit = "record"
			}
			errs = append(errs, fmt.Errorf("%s %s %d: %v", name, unit, lines[i], err))
			continue
		}
		r.Line = lines[i]
		out = append(out, r)
	}
	return out, errs
}

func parseRecord(raw json.RawMessage) (Record, error) {
	var obj map[string]json.RawMessage
	dec := json.NewDecoder(bytes.NewReader(raw))
	if err := dec.Decode(&obj); err != nil {
		return Record{}, fmt.Errorf("not a JSON object: %v", err)
	}
	if dec.More() {
		return Record{}, fmt.Errorf("more than one value")
	}
	if err := noDuplicateKeys(raw); err != nil {
		return Record{}, err
	}
	var kind string
	if err := json.Unmarshal(obj["kind"], &kind); err != nil || kind == "" {
		return Record{}, fmt.Errorf(`missing "kind"`)
	}
	fields, ok := kinds[kind]
	if !ok {
		return Record{}, fmt.Errorf("unknown kind %q", kind)
	}
	r := Record{Kind: kind, Fields: map[string]any{}}
	if kind != "source" {
		v, err := checkValue(field{name: "name", typ: tString}, obj["name"])
		if err != nil || v == nil {
			return r, fmt.Errorf(`%s: missing "name"`, kind)
		}
		r.Name = v.(string)
	}
	known := map[string]bool{"kind": true, "name": kind != "source"}
	for _, f := range fields {
		known[f.name] = true
		v, err := checkValue(f, obj[f.name])
		if err != nil {
			return r, fmt.Errorf("%s %q: %s: %v", kind, r.Name, f.name, err)
		}
		if v == nil {
			if f.required {
				return r, fmt.Errorf("%s %q: missing %q", kind, r.Name, f.name)
			}
			continue
		}
		r.Fields[f.name] = v
	}
	var unknown []string
	for k := range obj {
		if !known[k] {
			unknown = append(unknown, k)
		}
	}
	if len(unknown) > 0 {
		sort.Strings(unknown)
		return r, fmt.Errorf("%s %q: unknown field %s", kind, r.Name, strings.Join(unknown, ", "))
	}
	return r, nil
}

// noDuplicateKeys rejects an object that names a key twice, which
// encoding/json would otherwise settle silently by keeping the last.
func noDuplicateKeys(raw json.RawMessage) error {
	dec := json.NewDecoder(bytes.NewReader(raw))
	var walk func(depth int) error
	walk = func(depth int) error {
		if depth > 8 {
			return fmt.Errorf("nested too deeply")
		}
		tok, err := dec.Token()
		if err != nil {
			return err
		}
		switch tok {
		case json.Delim('{'):
			seen := map[string]bool{}
			for dec.More() {
				k, err := dec.Token()
				if err != nil {
					return err
				}
				key := k.(string)
				if seen[key] {
					return fmt.Errorf("key %q appears twice", key)
				}
				seen[key] = true
				if err := walk(depth + 1); err != nil {
					return err
				}
			}
			_, err = dec.Token()
			return err
		case json.Delim('['):
			for dec.More() {
				if err := walk(depth + 1); err != nil {
					return err
				}
			}
			_, err = dec.Token()
			return err
		}
		return nil
	}
	return walk(0)
}

var (
	abilities = []string{"str", "dex", "con", "int", "wis", "cha"}
	diceRe    = regexp.MustCompile(`^[1-9][0-9]?d(4|6|8|10|12|20|100)$`)
	damageRe  = regexp.MustCompile(`^([1-9][0-9]?d(4|6|8|10|12|20|100)|[0-9]{1,3})$`) // dice or a flat number
)

// checkValue checks one field's value and returns it as a Go value, or nil
// if the field is absent or null.
func checkValue(f field, raw json.RawMessage) (any, error) {
	if len(raw) == 0 || string(raw) == "null" {
		return nil, nil
	}
	switch f.typ {
	case tString, tAbility, tDice:
		var s string
		if err := json.Unmarshal(raw, &s); err != nil {
			return nil, fmt.Errorf("want a string")
		}
		if err := checkText(s); err != nil {
			return nil, err
		}
		switch {
		case f.typ == tAbility && !contains(abilities, s):
			return nil, fmt.Errorf("%q is not an ability (str, dex, con, int, wis, cha)", s)
		case f.typ == tDice && !damageRe.MatchString(s):
			return nil, fmt.Errorf("%q is not dice like 1d8, or a number", s)
		case f.enum != nil && !contains(f.enum, s):
			return nil, fmt.Errorf("%q is not one of %s", s, strings.Join(f.enum, ", "))
		}
		if strings.TrimSpace(s) == "" {
			return nil, nil
		}
		return s, nil
	case tInt:
		n, err := wholeNumber(raw)
		if err != nil {
			return nil, err
		}
		if (f.min != 0 || f.max != 0) && (n < f.min || n > f.max) {
			return nil, fmt.Errorf("%d is not between %d and %d", n, f.min, f.max)
		}
		if f.min == 0 && f.max == 0 && n < 0 {
			return nil, fmt.Errorf("%d is negative", n)
		}
		return n, nil
	case tNumber:
		var x float64
		if err := json.Unmarshal(raw, &x); err != nil || x < 0 {
			return nil, fmt.Errorf("want a non-negative number")
		}
		return x, nil
	case tBool:
		var b bool
		if err := json.Unmarshal(raw, &b); err != nil {
			return nil, fmt.Errorf("want true or false")
		}
		return b, nil
	case tStrings, tAbilities:
		var ss []string
		if err := json.Unmarshal(raw, &ss); err != nil {
			return nil, fmt.Errorf("want an array of strings")
		}
		for _, s := range ss {
			if err := checkText(s); err != nil {
				return nil, err
			}
			if f.typ == tAbilities && !contains(abilities, s) {
				return nil, fmt.Errorf("%q is not an ability (str, dex, con, int, wis, cha)", s)
			}
			if f.enum != nil && !contains(f.enum, s) {
				return nil, fmt.Errorf("%q is not one of %s", s, strings.Join(f.enum, ", "))
			}
		}
		return ss, nil
	case tLevelInts:
		var ns []json.RawMessage
		if err := json.Unmarshal(raw, &ns); err != nil || len(ns) != 20 {
			return nil, fmt.Errorf("want an array of 20 numbers, one per class level")
		}
		out := make([]int, 20)
		for i, x := range ns {
			n, err := wholeNumber(x)
			if err != nil || n < 0 {
				return nil, fmt.Errorf("level %d: want a whole number, 0 or more", i+1)
			}
			out[i] = n
		}
		return out, nil
	case tSlots:
		var rows [][]json.RawMessage
		if err := json.Unmarshal(raw, &rows); err != nil || len(rows) != 20 {
			return nil, fmt.Errorf("want 20 arrays (one per class level) of 9 numbers")
		}
		out := make([][]int, 20)
		for i, row := range rows {
			if len(row) != 9 {
				return nil, fmt.Errorf("level %d: want 9 numbers, slots for spell levels 1-9", i+1)
			}
			out[i] = make([]int, 9)
			for j, x := range row {
				n, err := wholeNumber(x)
				if err != nil || n < 0 {
					return nil, fmt.Errorf("level %d: want whole numbers, 0 or more", i+1)
				}
				out[i][j] = n
			}
		}
		return out, nil
	case tLevelCounts, tLevelDice:
		var m map[string]json.RawMessage
		if err := json.Unmarshal(raw, &m); err != nil {
			return nil, fmt.Errorf(`want an object like {"1": ...}`)
		}
		out := map[string]any{}
		for k, x := range m {
			if lvl, err := strconv.Atoi(k); err != nil || lvl < 1 || lvl > 20 || strconv.Itoa(lvl) != k {
				return nil, fmt.Errorf("%q is not a level from 1 to 20", k)
			}
			if f.typ == tLevelCounts {
				n, err := wholeNumber(x)
				if err != nil || n < 0 {
					return nil, fmt.Errorf("level %s: want a whole number", k)
				}
				out[k] = n
			} else {
				var s string
				if err := json.Unmarshal(x, &s); err != nil || !diceRe.MatchString(s) {
					return nil, fmt.Errorf("level %s: want dice like 1d8", k)
				}
				out[k] = s
			}
		}
		return out, nil
	case tSkillChoices:
		var sc struct {
			Count *int     `json:"count"`
			From  []string `json:"from"`
		}
		dec := json.NewDecoder(bytes.NewReader(raw))
		dec.DisallowUnknownFields()
		if err := dec.Decode(&sc); err != nil || sc.Count == nil || *sc.Count < 1 {
			return nil, fmt.Errorf(`want {"count": n, "from": [skill names]}, or just {"count": n} for any skill`)
		}
		out := map[string]any{"count": *sc.Count}
		if sc.From != nil {
			out["from"] = sc.From
		}
		return out, nil
	case tFeatGrants:
		var gs []struct {
			Level    *int   `json:"level"`
			Category string `json:"category"`
		}
		dec := json.NewDecoder(bytes.NewReader(raw))
		dec.DisallowUnknownFields()
		if err := dec.Decode(&gs); err != nil {
			return nil, fmt.Errorf(`want [{"level": n, "category": c}]`)
		}
		out := []any{}
		for _, g := range gs {
			if g.Level == nil || *g.Level < 1 || *g.Level > 20 || !contains(featCategory, g.Category) {
				return nil, fmt.Errorf("want a level from 1 to 20 and a category: %s", strings.Join(featCategory, ", "))
			}
			out = append(out, map[string]any{"level": *g.Level, "category": g.Category})
		}
		return out, nil
	}
	return nil, fmt.Errorf("unknown field type")
}

func wholeNumber(raw json.RawMessage) (int, error) {
	var x float64
	if err := json.Unmarshal(raw, &x); err != nil || x != float64(int(x)) || x > 1e9 || x < -1e9 {
		return 0, fmt.Errorf("want a whole number")
	}
	return int(x), nil
}

// checkText allows printable text, line breaks and nothing else invisible.
func checkText(s string) error {
	if len(s) > MaxStringBytes {
		return fmt.Errorf("text longer than %d bytes", MaxStringBytes)
	}
	for _, r := range s {
		if r == '\n' {
			continue
		}
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || unicode.Is(unicode.Co, r) || r == unicode.ReplacementChar {
			return fmt.Errorf("contains an invisible or control character (U+%04X)", r)
		}
	}
	return nil
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

func sortedKeys[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// Norm is how names match: case, spacing and punctuation don't count.
func Norm(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// The codes the sheet uses, by the format's values.
var (
	itemCategories = map[string][2]string{ // category: type code, display name
		"melee_weapon": {"M", "Melee Weapon"}, "ranged_weapon": {"R", "Ranged Weapon"}, "ammunition": {"A", "Ammunition"},
		"light_armor": {"LA", "Light Armor"}, "medium_armor": {"MA", "Medium Armor"}, "heavy_armor": {"HA", "Heavy Armor"},
		"shield": {"S", "Shield"}, "adventuring_gear": {"G", "Adventuring Gear"}, "tools": {"T", "Tools"},
		"artisans_tools": {"AT", "Artisan's Tools"}, "gaming_set": {"GS", "Gaming Set"}, "instrument": {"INS", "Instrument"},
		"spellcasting_focus": {"SCF", "Spellcasting Focus"}, "food_and_drink": {"FD", "Food and Drink"},
		"mount": {"MNT", "Mount"}, "tack_and_harness": {"TAH", "Tack and Harness"}, "vehicle": {"VEH", "Vehicle"},
	}
	itemProperties = map[string]string{
		"ammunition": "A", "finesse": "F", "heavy": "H", "light": "L", "loading": "LD", "reach": "R",
		"thrown": "T", "two_handed": "2H", "versatile": "V",
	}
	sizes           = map[string]string{"medium": "M", "small": "S", "small or medium": "S/M"}
	featCategories  = map[string]string{"origin": "Origin", "general": "General", "fighting_style": "Fighting Style", "epic_boon": "Epic Boon"}
	classCaster     = map[string]string{"full": "full", "half": "artificer", "third": "1/3", "pact": "pact"}
	subclassCaster  = map[string]string{"full": "full", "half": "1/2", "third": "1/3", "pact": "pact"}
	attackCodes     = map[string]string{"melee": "M", "ranged": "R"}
	abilityFullName = map[string]string{"str": "strength", "dex": "dexterity", "con": "constitution", "int": "intelligence", "wis": "wisdom", "cha": "charisma"}
)
