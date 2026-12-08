package ref

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	_ "github.com/duckdb/duckdb-go/v2"

	"github.com/ashahide/tome/internal/store"
)

func openDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sql.Open("duckdb", filepath.Join(t.TempDir(), "t.duckdb"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

func load(t *testing.T, db *sql.DB, paths ...string) *Report {
	t.Helper()
	files, err := ReadFiles(paths)
	if err != nil {
		t.Fatal(err)
	}
	rep, err := Load(context.Background(), db, files)
	if err != nil {
		t.Fatal(err)
	}
	return rep
}

func one(t *testing.T, db *sql.DB, q string) string {
	t.Helper()
	var s sql.NullString
	if err := db.QueryRow(q).Scan(&s); err != nil {
		t.Fatalf("%s: %v", q, err)
	}
	return s.String
}

// The example file loads, and its values reach the tables as the codes
// the sheet uses.
func TestLoadExample(t *testing.T) {
	db := openDB(t)
	rep := load(t, db, "../../examples/homebrew.jsonl")
	if rep.Counts["spell"] != 2 || rep.Counts["item"] != 3 || len(rep.Sources) != 1 {
		t.Fatalf("report = %+v", rep)
	}
	for q, want := range map[string]string{
		`SELECT title FROM ref.sources`: "Example homebrew",
		`SELECT type || ' ' || properties::VARCHAR FROM ref.items WHERE name = 'Lantern Staff'`: "M [V]",
		`SELECT caster_progression FROM ref.classes`:                                            "artificer",
		`SELECT caster_progression IS NULL FROM ref.subclasses`:                                 "true",
		`SELECT skill_choices->>'$.choose.count' FROM ref.classes`:                              "2",
		`SELECT json_array_length(spell_slots->'$[0]') FROM ref.classes`:                        "5",
		`SELECT size FROM ref.species`:                                                          "S/M",
		`SELECT category FROM ref.feats WHERE name = 'Lantern Bearer'`:                          "Origin",
		`SELECT feat_ref FROM ref.backgrounds`:                                                  "Lantern Bearer",
		`SELECT attack || ' ' || (scaling->>'$.5') FROM ref.spells WHERE level = 0`:             "R 2d6",
		`SELECT saves::VARCHAR FROM ref.spells WHERE level = 1`:                                 "[dexterity]",
		`SELECT short_name FROM ref.subclasses`:                                                 "Long Night",
		`SELECT source FROM ref.spells LIMIT 1`:                                                 "Example homebrew",
	} {
		if got := one(t, db, q); got != want {
			t.Errorf("%s = %q, want %q", q, got, want)
		}
	}
}

// The SRD test data used by the browser tests loads, with every kind.
func TestLoadTestData(t *testing.T) {
	db := openDB(t)
	rep := load(t, db, "../../tests/data/srd-5.2.1.jsonl")
	if rep.Counts["spell"] != 339 || rep.Counts["class"] != 12 || rep.Counts["subclass"] != 12 || rep.Counts["feat"] != 17 {
		t.Fatalf("counts = %v", rep.Counts)
	}
	if !strings.Contains(rep.Sources[0].Attribution, "System Reference Document 5.2.1") {
		t.Fatal("no SRD attribution")
	}
	// "Any skill" choices list every skill, as the sheet expects.
	if got := one(t, db, `SELECT len(from_json(skill_choices->'$.choose.from', '["VARCHAR"]')) FROM ref.classes WHERE name = 'Bard'`); got != "18" {
		t.Fatalf("Bard skill choices = %s", got)
	}
}

const src = `{"kind":"source","title":"T","license":"none"}` + "\n"

func problems(t *testing.T, files ...File) string {
	t.Helper()
	_, err := Load(context.Background(), openDB(t), files)
	var le *LoadError
	if !errors.As(err, &le) {
		t.Fatalf("err = %v, want a LoadError", err)
	}
	return err.Error()
}

func TestLoadRejects(t *testing.T) {
	for name, tc := range map[string]struct{ data, want string }{
		"unknown field":    {src + `{"kind":"condition","name":"X","txt":"typo"}`, `line 2: condition "X": unknown field txt`},
		"unknown kind":     {src + `{"kind":"monster","name":"X"}`, `unknown kind "monster"`},
		"no name":          {src + `{"kind":"condition"}`, `missing "name"`},
		"bad ability":      {src + `{"kind":"skill","name":"X","ability":"strength"}`, `"strength" is not an ability`},
		"missing required": {src + `{"kind":"spell","name":"X"}`, `missing "level"`},
		"bad enum":         {src + `{"kind":"item","name":"X","category":"sword"}`, `"sword" is not one of`},
		"bad level table":  {src + `{"kind":"class","name":"X","hit_die":8,"cantrips":[1,2]}`, "want an array of 20 numbers"},
		"bad dice":         {src + `{"kind":"item","name":"X","category":"melee_weapon","damage":"d6"}`, `"d6" is not dice`},
		"duplicate key":    {src + `{"kind":"condition","name":"X","name":"Y"}`, `key "name" appears twice`},
		"control char":     {src + `{"kind":"condition","name":"X","text":"a\u0007b"}`, "control character"},
		"not json":         {src + `{"kind":`, "line 2: not a JSON object"},
		"no source":        {`{"kind":"condition","name":"X"}`, "no source record"},
		"two sources":      {src + src, "a second source record"},
		"duplicate":        {src + `{"kind":"condition","name":"Prone"}` + "\n" + `{"kind":"condition","name":"prone"}`, `condition "prone" is already defined at t.jsonl line 2`},
		"bad reference":    {src + `{"kind":"subclass","name":"X","class":"Nobody"}`, `refers to class "Nobody", which isn't defined`},
		"bad mastery":      {src + `{"kind":"item","name":"X","category":"melee_weapon","mastery":"Zap"}`, `weapon mastery "Zap"`},
	} {
		t.Run(name, func(t *testing.T) {
			if got := problems(t, File{Name: "t.jsonl", Data: []byte(tc.data)}); !strings.Contains(got, tc.want) {
				t.Fatalf("error:\n%s\nwant it to contain %q", got, tc.want)
			}
		})
	}
}

// Names must be unique across all the files of one load, and references
// can point into another file.
func TestLoadSeveralFiles(t *testing.T) {
	a := File{Name: "a.jsonl", Data: []byte(src + `{"kind":"class","name":"Mage","hit_die":6}`)}
	b := File{Name: "b.json", Data: []byte(`[{"kind":"source","title":"B","license":"none"},
		{"kind":"spell","name":"Spark","level":0,"classes":["mage"]}]`)}
	db := openDB(t)
	if _, err := Load(context.Background(), db, []File{a, b}); err != nil {
		t.Fatal(err)
	}
	if got := one(t, db, `SELECT string_agg(title, ',' ORDER BY title) FROM ref.sources`); got != "B,T" {
		t.Fatalf("sources = %s", got)
	}
	dup := File{Name: "c.jsonl", Data: []byte(src + `{"kind":"class","name":"MAGE","hit_die":8}`)}
	if got := problems(t, a, dup); !strings.Contains(got, `c.jsonl line 2: class "MAGE" is already defined at a.jsonl line 2`) {
		t.Fatal(got)
	}
}

// A load that fails changes nothing.
func TestFailedLoadKeepsReference(t *testing.T) {
	db := openDB(t)
	load(t, db, "../../examples/homebrew.jsonl")
	bad := File{Name: "bad.jsonl", Data: []byte(src + `{"kind":"spell","name":"X","level":12}`)}
	if _, err := Load(context.Background(), db, []File{bad}); err == nil {
		t.Fatal("bad file loaded")
	}
	if got := one(t, db, `SELECT count(*) FROM ref.spells`); got != "2" {
		t.Fatalf("spells after a failed load = %s", got)
	}
}

// After a load, names on characters that the data lacks are reported.
func TestLoadReportsMissingOnCharacters(t *testing.T) {
	ctx := context.Background()
	db := openDB(t)
	if err := store.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	id, err := store.Create(ctx, db, "Test")
	if err != nil {
		t.Fatal(err)
	}
	c, err := store.Load(ctx, db, id)
	if err != nil {
		t.Fatal(err)
	}
	c.Species = "Mossfolk"
	c.Classes = []store.Class{{Class: "Lampwarden", Level: 1}}
	c.Spells = []store.Spell{{Name: "ember mote"}, {Name: "Starfall Chant"}}
	c.Items = []store.Item{{Name: "Glass Lantern", Quantity: 1}, {Name: "Brass button", Quantity: 1}}
	if err := store.Save(ctx, db, c); err != nil {
		t.Fatal(err)
	}
	rep := load(t, db, "../../examples/homebrew.jsonl")
	if got := strings.Join(rep.Missing["spell"], ","); got != "Starfall Chant" {
		t.Errorf("missing spells = %q", got)
	}
	if got := strings.Join(rep.Missing["item"], ","); got != "Brass button" {
		t.Errorf("missing items = %q", got)
	}
	if len(rep.Missing["species"]) != 0 || len(rep.Missing["class"]) != 0 {
		t.Errorf("missing = %v", rep.Missing)
	}
}
