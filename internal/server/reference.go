package server

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
)

// summaryQueries build the compact reference data embedded in every sheet:
// everything the page needs for dropdowns and derived numbers, without the
// long rules text (fetched on demand from /api/ref/...).
var summaryQueries = []struct{ key, sql string }{
	{"skills", `SELECT name, ability FROM ref.skills ORDER BY name`},
	{"species", `SELECT s.name, s.size, s.speed, s.darkvision,
		coalesce((SELECT list(v.name ORDER BY v.name) FROM ref.species_variants v WHERE v.species = s.name), []) AS variants
		FROM ref.species s ORDER BY s.name`},
	{"classes", `SELECT c.name, c.hit_die, c.saves, c.spellcasting_ability, c.caster_progression,
		c.subclass_title, c.armor, c.weapons, c.tools, c.skill_choices, c.spell_slots,
		c.prepared_spells, c.cantrips, c.weapon_masteries,
		coalesce((SELECT list({'name': s.name, 'short_name': s.short_name, 'caster_progression': s.caster_progression,
		                       'spellcasting_ability': s.spellcasting_ability} ORDER BY s.name)
		          FROM ref.subclasses s WHERE s.class = c.name), []) AS subclasses
		FROM ref.classes c ORDER BY c.name`},
	{"backgrounds", `SELECT name, abilities, feat, feat_ref, skills, tools FROM ref.backgrounds ORDER BY name`},
	{"feats", `SELECT name, category, repeatable, prerequisite, ability_text FROM ref.feats ORDER BY category, name`},
	{"optional_features", `SELECT name, kind, prerequisite FROM ref.optional_features ORDER BY kind, name`},
	// Roll metadata for the Actions page: attack type (M/R), saving throws,
	// damage types, healing, cantrip damage scaling; the dice themselves are
	// the first "NdM" in the rules text.
	{"spells", `SELECT name, level, school, casting_time, range, components, duration, concentration, ritual, classes,
		attack, saves, damage_types, conditions, heals, scaling,
		nullif(regexp_extract(text, '\d+d\d+'), '') AS dice,
		left(regexp_extract(text, '^[^\n]*?[.!?]'), 200) AS summary
		FROM ref.spells ORDER BY level, name`},
	{"items", `SELECT name, type, type_name, weight, value_cp, weapon_category, damage, damage_versatile, damage_type,
		properties, mastery, range, ac, stealth_disadvantage, strength_req FROM ref.items ORDER BY name`},
	{"weapon_masteries", `SELECT name FROM ref.weapon_masteries ORDER BY name`},
	{"languages", `SELECT name, type FROM ref.languages ORDER BY name`},
	{"conditions", `SELECT name FROM ref.conditions ORDER BY name`},
}

func (s *Server) refSummary(ctx context.Context) ([]byte, error) {
	s.refMu.Lock()
	defer s.refMu.Unlock()
	if s.refJSON != nil {
		return s.refJSON, nil
	}
	if !s.refReady(ctx) {
		return []byte(`{"empty":true}`), nil // not cached: picked up once imported
	}
	out := map[string]json.RawMessage{}
	for _, q := range summaryQueries {
		var js sql.NullString
		err := s.db.QueryRowContext(ctx,
			`SELECT to_json(coalesce(list(t), []))::VARCHAR FROM (`+q.sql+`) t`).Scan(&js)
		if err != nil {
			return nil, errors.New("reference summary " + q.key + ": " + err.Error())
		}
		out[q.key] = json.RawMessage(js.String)
	}
	b, err := json.Marshal(out)
	if err != nil {
		return nil, err
	}
	s.refJSON = b
	return b, nil
}

// refTables maps the {kind} in /api/ref/{kind}/{name} to its table.
var refTables = map[string]string{
	"spells": "ref.spells", "items": "ref.items", "feats": "ref.feats",
	"species": "ref.species", "backgrounds": "ref.backgrounds", "classes": "ref.classes",
	"weapon_masteries": "ref.weapon_masteries",
	"skills":           "ref.skills", "conditions": "ref.conditions", "languages": "ref.languages",
	"optional_features": "ref.optional_features",
}

var errUnknownKind = errors.New("unknown reference kind")

// refDetail returns one reference row as JSON, or "" if there is none. Species variants need the species in
// extra ("?species=Elf"), subclasses the class ("?class=Wizard").
func (s *Server) refDetail(ctx context.Context, kind, name string, extra url.Values) (string, error) {
	var q string
	args := []any{name}
	switch kind {
	case "species_variants":
		q = `SELECT * FROM ref.species_variants WHERE name = ? AND species = ?`
		args = append(args, extra.Get("species"))
	case "subclasses":
		q = `SELECT * FROM ref.subclasses WHERE short_name = ? AND class = ?`
		args = append(args, extra.Get("class"))
	default:
		table, ok := refTables[kind]
		if !ok {
			return "", errUnknownKind
		}
		q = `SELECT * FROM ` + table + ` WHERE lower(name) = lower(?) LIMIT 1`
	}
	var js sql.NullString
	err := s.db.QueryRowContext(ctx, `SELECT to_json(t)::VARCHAR FROM (`+q+`) t`, args...).Scan(&js)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && !js.Valid) {
		return "", nil
	}
	return js.String, err
}

func (s *Server) apiRefDetail(w http.ResponseWriter, r *http.Request) {
	row, err := s.refDetail(r.Context(), r.PathValue("kind"), r.PathValue("name"), r.URL.Query())
	if errors.Is(err, errUnknownKind) || (err == nil && row == "") {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if err != nil {
		httpError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write([]byte(row))
}

// classFeatures returns class and subclass features as a JSON array for
// specs like "Fighter:Champion" or "Wizard:" (subclass short name after the colon).
func (s *Server) classFeatures(ctx context.Context, specs []string) (string, error) {
	var conds []string
	var args []any
	for _, c := range specs {
		class, sub, _ := strings.Cut(c, ":")
		conds = append(conds, `(class = ? AND (subclass IS NULL OR subclass = ?))`)
		args = append(args, class, sub)
	}
	if len(conds) == 0 {
		return "[]", nil
	}
	var js sql.NullString
	err := s.db.QueryRowContext(ctx, `
		SELECT to_json(coalesce(list(t), []))::VARCHAR FROM (
			SELECT class, subclass, name, level, text FROM ref.class_features
			WHERE `+strings.Join(conds, " OR ")+`
			ORDER BY class, level, subclass NULLS FIRST, name) t`, args...).Scan(&js)
	return js.String, err
}

// apiClassFeatures serves classFeatures: ?c=Fighter:Champion&c=Wizard
func (s *Server) apiClassFeatures(w http.ResponseWriter, r *http.Request) {
	js, err := s.classFeatures(r.Context(), r.URL.Query()["c"])
	if err != nil {
		httpError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write([]byte(js))
}
