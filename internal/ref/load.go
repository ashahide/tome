// Package ref loads the rules reference (the ref schema) from data files in
// the format described in docs/data-format.md.
package ref

import (
	"context"
	"database/sql"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

//go:embed schema.sql
var schemaSQL string

// File is one data file to load.
type File struct {
	Name string // shown in messages and stored in ref.sources
	Data []byte
}

// ReadFiles reads the named files from disk.
func ReadFiles(paths []string) ([]File, error) {
	var out []File
	for _, p := range paths {
		ext := strings.ToLower(filepath.Ext(p))
		if ext != ".json" && ext != ".jsonl" {
			return nil, fmt.Errorf("%s: want a .json or .jsonl file", p)
		}
		st, err := os.Stat(p)
		if err != nil {
			return nil, err
		}
		if st.Size() > MaxFileBytes {
			return nil, fmt.Errorf("%s: larger than %d MiB", p, MaxFileBytes>>20)
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return nil, err
		}
		out = append(out, File{Name: p, Data: b})
	}
	return out, nil
}

// Report says what a load did.
type Report struct {
	Sources []Source
	Counts  map[string]int // records loaded, by kind
	// Missing lists names on characters that the new data doesn't have,
	// by what they are ("spell", "item", ...). They stay on the sheets as
	// the player's own entries.
	Missing map[string][]string
}

// Source is a file's source record.
type Source struct {
	Title, Version, License, Attribution, URL, File string
	Records                                         int
}

// LoadError lists every problem found in the files. Nothing was loaded.
type LoadError struct{ Problems []error }

func (e *LoadError) Error() string {
	const show = 50
	var b strings.Builder
	fmt.Fprintf(&b, "%d problem(s) in the data, nothing loaded:", len(e.Problems))
	for i, p := range e.Problems {
		if i == show {
			fmt.Fprintf(&b, "\n  ... and %d more", len(e.Problems)-show)
			break
		}
		b.WriteString("\n  " + p.Error())
	}
	return b.String()
}

type placed struct {
	Record
	file   string
	source string // the file's source title
}

func (p placed) where() string { return fmt.Sprintf("%s line %d", p.file, p.Line) }

// check parses and checks files without loading them.
func check(files []File) ([]placed, []Source, error) {
	var problems []error
	var all []placed
	var sources []Source
	for _, f := range files {
		recs, errs := Parse(f.Name, f.Data)
		problems = append(problems, errs...)
		var src *Record
		var n int
		for i := range recs {
			if recs[i].Kind == "source" {
				if src != nil {
					problems = append(problems, fmt.Errorf("%s line %d: a second source record (one per file)", f.Name, recs[i].Line))
				}
				src = &recs[i]
				continue
			}
			n++
		}
		if src == nil {
			if len(errs) == 0 {
				problems = append(problems, fmt.Errorf(`%s: no source record ({"kind": "source", "title": ..., "license": ...})`, f.Name))
			}
			continue
		}
		s := Source{Title: src.str("title"), Version: src.str("version"), License: src.str("license"),
			Attribution: src.str("attribution"), URL: src.str("url"), File: filepath.Base(f.Name), Records: n}
		sources = append(sources, s)
		for _, r := range recs {
			if r.Kind != "source" {
				all = append(all, placed{Record: r, file: f.Name, source: s.Title})
			}
		}
	}
	problems = append(problems, crossCheck(all)...)
	if len(problems) > 0 {
		return nil, nil, &LoadError{problems}
	}
	return all, sources, nil
}

// key identifies a record within its kind, for duplicates.
func key(r Record) string {
	switch r.Kind {
	case "subclass":
		short := r.str("short_name")
		if short == "" {
			short = r.Name
		}
		return Norm(r.str("class")) + "/" + Norm(short)
	case "class_feature":
		return fmt.Sprintf("%s/%s/%s/%d", Norm(r.str("class")), Norm(r.str("subclass")), Norm(r.Name), r.Fields["level"])
	case "species_variant":
		return Norm(r.str("species")) + "/" + Norm(r.Name)
	case "optional_feature":
		return Norm(r.str("feature_type")) + "/" + Norm(r.Name)
	}
	return Norm(r.Name)
}

// crossCheck finds duplicates and references to records that don't exist.
func crossCheck(all []placed) []error {
	var problems []error
	seen := map[string]placed{}
	names := map[string]map[string]bool{} // kind -> normalized names
	subclasses := map[string]bool{}       // class/short and class/name
	var feats []string
	for _, r := range all {
		k := r.Kind + ":" + key(r.Record)
		if first, dup := seen[k]; dup {
			problems = append(problems, fmt.Errorf("%s: %s %q is already defined at %s", r.where(), r.Kind, r.Name, first.where()))
			continue
		}
		seen[k] = r
		if names[r.Kind] == nil {
			names[r.Kind] = map[string]bool{}
		}
		names[r.Kind][Norm(r.Name)] = true
		switch r.Kind {
		case "subclass":
			subclasses[key(r.Record)] = true
			subclasses[Norm(r.str("class"))+"/"+Norm(r.Name)] = true
		case "feat":
			feats = append(feats, r.Name)
		}
	}
	has := func(kind, name string) bool { return names[kind][Norm(name)] }
	missing := func(r placed, what, name string) {
		problems = append(problems, fmt.Errorf("%s: %s %q refers to %s %q, which isn't defined", r.where(), r.Kind, r.Name, what, name))
	}
	for _, r := range all {
		switch r.Kind {
		case "subclass":
			if !has("class", r.str("class")) {
				missing(r, "class", r.str("class"))
			}
		case "class_feature":
			if !has("class", r.str("class")) {
				missing(r, "class", r.str("class"))
			} else if sub := r.str("subclass"); sub != "" && !subclasses[Norm(r.str("class"))+"/"+Norm(sub)] {
				missing(r, "subclass", sub)
			}
		case "species_variant":
			if !has("species", r.str("species")) {
				missing(r, "species", r.str("species"))
			}
		case "spell":
			for _, c := range r.strs("classes") {
				if !has("class", c) {
					missing(r, "class", c)
				}
			}
		case "item":
			if m := r.str("mastery"); m != "" && !has("weapon_mastery", m) {
				missing(r, "weapon mastery", m)
			}
		case "background":
			if f := r.str("feat"); f != "" && featRef(f, feats) == "" {
				missing(r, "feat", f)
			}
		case "class":
			if sc, ok := r.Fields["skill_choices"].(map[string]any); ok {
				from, _ := sc["from"].([]string)
				for _, s := range from {
					if !has("skill", s) {
						missing(r, "skill", s)
					}
				}
			}
		}
	}
	return problems
}

// featRef finds the feat a background's feat refers to: the longest feat
// name the printed text starts with ("Magic Initiate (Cleric)").
func featRef(printed string, feats []string) string {
	best := ""
	p := Norm(printed)
	for _, f := range feats {
		if n := Norm(f); n != "" && strings.HasPrefix(p, n) && len(f) > len(best) {
			best = f
		}
	}
	return best
}

// Load checks files and, if they pass, replaces the ref schema with their
// records in one transaction. On any problem nothing changes.
func Load(ctx context.Context, db *sql.DB, files []File) (*Report, error) {
	if len(files) == 0 {
		return nil, errors.New("no data files given")
	}
	all, sources, err := check(files)
	if err != nil {
		return nil, err
	}
	var feats []string
	for _, r := range all {
		if r.Kind == "feat" {
			feats = append(feats, r.Name)
		}
	}

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, "DROP SCHEMA IF EXISTS ref CASCADE"); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, schemaSQL); err != nil {
		return nil, fmt.Errorf("create ref schema: %w", err)
	}
	for _, s := range sources {
		if _, err := tx.ExecContext(ctx, `INSERT INTO ref.sources VALUES (?, ?, ?, ?, ?, ?, ?, current_timestamp)`,
			s.Title, null(s.Version), s.License, null(s.Attribution), null(s.URL), s.File, s.Records); err != nil {
			return nil, err
		}
	}
	var skills []string // "any skill" choices list them all, as the sheet expects
	for _, r := range all {
		if r.Kind == "skill" {
			skills = append(skills, strings.ToLower(r.Name))
		}
	}
	sort.Strings(skills)
	rep := &Report{Sources: sources, Counts: map[string]int{}}
	for _, r := range all {
		table, cols, vals := row(r, feats, skills)
		q := `INSERT INTO ` + table + ` (` + strings.Join(cols, ", ") + `) VALUES (?` + strings.Repeat(", ?", len(cols)-1) + `)`
		if _, err := tx.ExecContext(ctx, q, vals...); err != nil {
			return nil, fmt.Errorf("%s: %s %q: %w", r.where(), r.Kind, r.Name, err)
		}
		rep.Counts[r.Kind]++
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	rep.Missing = missingOnCharacters(ctx, db, all)
	return rep, nil
}

// row turns a record into its table, columns and values.
func row(r placed, feats, skills []string) (string, []string, []any) {
	var cols []string
	var vals []any
	add := func(col string, v any) {
		cols = append(cols, col)
		vals = append(vals, v)
	}
	f := r.Fields
	s := func(k string) any { return null(r.str(k)) }
	list := func(k string) any {
		if v := r.strs(k); v != nil {
			return v
		}
		return []string{}
	}
	js := func(v any) any {
		if v == nil {
			return nil
		}
		b, _ := json.Marshal(v)
		return string(b)
	}
	code := func(m map[string]string, k string) any {
		if v := r.str(k); v != "" {
			return m[v]
		}
		return nil
	}
	add("name", r.Name)
	var table string
	switch r.Kind {
	case "skill":
		table = "ref.skills"
		add("ability", f["ability"])
	case "condition":
		table = "ref.conditions"
	case "language":
		table = "ref.languages"
		add("type", s("type"))
		add("typical_speakers", s("typical_speakers"))
		add("script", s("script"))
	case "species":
		table = "ref.species"
		add("size", code(sizes, "size"))
		add("speed", f["speed"])
		add("darkvision", f["darkvision"])
		add("creature_type", s("creature_type"))
	case "species_variant":
		table = "ref.species_variants"
		add("species", f["species"])
	case "background":
		table = "ref.backgrounds"
		add("abilities", list("ability_scores"))
		add("feat", s("feat"))
		add("feat_ref", null(featRef(r.str("feat"), feats)))
		add("skills", list("skills"))
		add("tools", list("tools"))
	case "feat":
		table = "ref.feats"
		add("category", code(featCategories, "category"))
		add("repeatable", f["repeatable"] == true)
		add("prerequisite", s("prerequisite"))
		add("ability_text", s("ability_increase"))
	case "optional_feature":
		table = "ref.optional_features"
		add("kind", f["feature_type"])
		add("prerequisite", s("prerequisite"))
	case "class":
		table = "ref.classes"
		add("hit_die", f["hit_die"])
		add("saves", list("saves"))
		add("spellcasting_ability", s("spellcasting_ability"))
		add("caster_progression", code(classCaster, "caster_progression"))
		add("subclass_title", s("subclass_title"))
		add("armor", list("armor_training"))
		add("weapons", list("weapon_proficiencies"))
		add("tools", list("tool_proficiencies"))
		if sc, ok := f["skill_choices"].(map[string]any); ok {
			choose := map[string]any{"count": sc["count"], "from": sc["from"]}
			if sc["from"] == nil {
				choose["from"] = skills
			}
			add("skill_choices", js(map[string]any{"choose": choose}))
		}
		if slots, ok := f["spell_slots"].([][]int); ok {
			add("spell_slots", js(trimSlots(slots)))
		}
		add("prepared_spells", js(f["prepared_spells"]))
		add("cantrips", js(f["cantrips"]))
		add("weapon_masteries", js(f["weapon_masteries"]))
		add("feat_grants", js(f["feat_grants"]))
	case "subclass":
		table = "ref.subclasses"
		add("class", f["class"])
		short := r.str("short_name")
		if short == "" {
			short = r.Name
		}
		add("short_name", short)
		add("caster_progression", code(subclassCaster, "caster_progression"))
		add("spellcasting_ability", s("spellcasting_ability"))
	case "class_feature":
		table = "ref.class_features"
		add("class", f["class"])
		add("subclass", s("subclass"))
		add("level", f["level"])
	case "spell":
		table = "ref.spells"
		add("level", f["level"])
		add("school", s("school"))
		add("casting_time", s("casting_time"))
		add("range", s("range"))
		add("components", s("components"))
		add("duration", s("duration"))
		add("concentration", f["concentration"] == true)
		add("ritual", f["ritual"] == true)
		add("classes", list("classes"))
		add("attack", code(attackCodes, "attack"))
		saves := []string{}
		for _, a := range r.strs("saves") {
			saves = append(saves, abilityFullName[a])
		}
		add("saves", saves)
		add("damage_types", lower(r.strs("damage_types")))
		add("conditions", lower(r.strs("conditions")))
		add("heals", f["heals"] == true)
		add("scaling", js(f["cantrip_dice"]))
	case "item":
		table = "ref.items"
		cat := itemCategories[r.str("category")]
		add("type", cat[0])
		add("type_name", cat[1])
		add("weight", f["weight"])
		add("value_cp", f["cost_cp"])
		add("weapon_category", s("weapon_category"))
		add("damage", s("damage"))
		add("damage_versatile", s("versatile_damage"))
		add("damage_type", s("damage_type"))
		props := []string{}
		for _, p := range r.strs("properties") {
			props = append(props, itemProperties[p])
		}
		add("properties", props)
		add("mastery", s("mastery"))
		add("range", s("range"))
		add("ac", f["ac"])
		add("stealth_disadvantage", f["stealth_disadvantage"] == true)
		add("strength_req", f["strength_requirement"])
	case "weapon_mastery":
		table = "ref.weapon_masteries"
	}
	if r.Kind != "language" {
		add("text", s("text"))
	}
	add("source", r.source)
	return table, cols, vals
}

// trimSlots drops the spell levels no class level reaches, as the sheet
// expects (a half caster's rows have 5 entries).
func trimSlots(slots [][]int) [][]int {
	width := 0
	for _, row := range slots {
		for j, n := range row {
			if n > 0 && j+1 > width {
				width = j + 1
			}
		}
	}
	out := make([][]int, len(slots))
	for i, row := range slots {
		out[i] = row[:width]
	}
	return out
}

func lower(ss []string) []string {
	out := []string{}
	for _, s := range ss {
		out = append(out, strings.ToLower(s))
	}
	return out
}

func null(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// missingOnCharacters lists what characters refer to that the loaded data
// doesn't have. A database without character tables reports nothing.
func missingOnCharacters(ctx context.Context, db *sql.DB, all []placed) map[string][]string {
	have := map[string]map[string]bool{}
	for _, r := range all {
		k := r.Kind
		if k == "class_feature" || k == "optional_feature" {
			k = "feat" // features on a sheet can be any of these
		}
		if have[k] == nil {
			have[k] = map[string]bool{}
		}
		have[k][Norm(r.Name)] = true
	}
	checks := []struct{ what, kind, sql string }{
		{"class", "class", `SELECT DISTINCT class FROM character_classes`},
		{"species", "species", `SELECT DISTINCT species FROM characters WHERE coalesce(species, '') <> ''`},
		{"lineage", "species_variant", `SELECT DISTINCT lineage FROM characters WHERE coalesce(lineage, '') <> ''`},
		{"background", "background", `SELECT DISTINCT background FROM characters WHERE coalesce(background, '') <> ''`},
		{"spell", "spell", `SELECT DISTINCT name FROM character_spells`},
		{"item", "item", `SELECT DISTINCT name FROM character_items`},
	}
	out := map[string][]string{}
	for _, c := range checks {
		rows, err := db.QueryContext(ctx, c.sql)
		if err != nil {
			continue
		}
		for rows.Next() {
			var s sql.NullString
			if rows.Scan(&s) == nil && s.Valid && !have[c.kind][Norm(s.String)] {
				out[c.what] = append(out[c.what], s.String)
			}
		}
		rows.Close()
		sort.Strings(out[c.what])
	}
	return out
}
