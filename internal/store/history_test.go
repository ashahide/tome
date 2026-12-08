package store

import (
	"context"
	"encoding/json"
	"reflect"
	"testing"
	"time"
)

func TestHistory(t *testing.T) {
	ctx := context.Background()
	db := openTestDB(t)
	defer func(w time.Duration, m int) { VersionWindow, MaxVersions = w, m }(VersionWindow, MaxVersions)
	id, err := Create(ctx, db, "Thorin")
	if err != nil {
		t.Fatal(err)
	}
	c, err := Load(ctx, db, id)
	if err != nil {
		t.Fatal(err)
	}
	c.MaxHP, c.CurrentHP = 30, 30
	c.Resources = []Resource{{Name: "Rage", Max: 2, Reset: "short-one"}}
	save := func(label string) {
		t.Helper()
		if err := SaveLabeled(ctx, db, c, label); err != nil {
			t.Fatal(err)
		}
	}
	versions := func() []Version {
		t.Helper()
		vs, err := Versions(ctx, db, id)
		if err != nil {
			t.Fatal(err)
		}
		return vs
	}

	save("")
	if vs := versions(); len(vs) != 2 || vs[1].Label != "Before history began" || len(vs[0].Changes) != 3 {
		t.Fatalf("first save: want a baseline and a version, got %+v", vs)
	}

	// Edits within the window fold into the newest version, diffed against the one before.
	VersionWindow = time.Hour
	c.CurrentHP = 20
	save("")
	c.CurrentHP = 12
	c.Resources[0].Used = 1
	save("")
	vs := versions()
	if len(vs) != 2 {
		t.Fatalf("edits should fold into one version, got %d", len(vs))
	}
	want := []Change{{Field: "current_hp", From: "0", To: "12"}, {Field: "max_hp", From: "0", To: "30"}, {Field: "resources", Added: []string{"Rage"}}}
	if !reflect.DeepEqual(vs[0].Changes, want) {
		t.Errorf("changes = %+v, want %+v", vs[0].Changes, want)
	}

	// A labelled save always adds a version.
	c.CurrentHP, c.Resources[0].Used = 30, 0
	c.Effects = []Effect{{Name: "Rage"}}
	save("Long rest")
	vs = versions()
	if len(vs) != 3 || vs[0].Label != "Long rest" {
		t.Fatalf("labelled save: %+v", vs)
	}
	// An unlabelled save right after a labelled one starts a new version.
	c.Notes = "met the dragon"
	save("")
	if vs = versions(); len(vs) != 4 || vs[0].Changes[0].Field != "notes" {
		t.Fatalf("after labelled: %+v", vs)
	}
	// Saving with nothing changed adds nothing; neither does folding back to the version before.
	c.Notes = ""
	save("")
	if vs = versions(); len(vs) != 3 {
		t.Fatalf("an edit undone should drop its version, got %+v", vs)
	}

	// Old versions keep their data.
	old, err := LoadVersion(ctx, db, id, vs[1].Version)
	if err != nil {
		t.Fatal(err)
	}
	if old.CurrentHP != 12 || old.Resources[0].Used != 1 || old.ID != id {
		t.Errorf("version %d: hp %d, rage used %d", vs[1].Version, old.CurrentHP, old.Resources[0].Used)
	}

	// Outside the window, an edit adds a version; the newest MaxVersions are kept.
	VersionWindow, MaxVersions = 0, 3
	for hp := 1; hp <= 4; hp++ {
		c.CurrentHP = hp
		save("")
	}
	if vs = versions(); len(vs) != 3 || vs[0].Changes[0].To != "4" {
		t.Fatalf("pruning: %+v", vs)
	}

	if err := Delete(ctx, db, id); err != nil {
		t.Fatal(err)
	}
	if vs = versions(); len(vs) == 0 {
		t.Errorf("a deleted character keeps its history until it's purged")
	}
	if err := Purge(ctx, db, id); err != nil {
		t.Fatal(err)
	}
	if vs = versions(); len(vs) != 0 {
		t.Errorf("purge should drop history, %d left", len(vs))
	}
}

func TestDiff(t *testing.T) {
	a := map[string]any{"name": "A", "saves": []any{"str", "con"}, "spell_slots": map[string]any{"1": 1.0},
		"casts": []any{map[string]any{"spell": "Bless"}}, "classes": []any{map[string]any{"class": "Paladin", "level": 3.0}}}
	b := map[string]any{"name": "B", "saves": []any{"str", "wis"}, "spell_slots": map[string]any{"1": 0.0, "2": 1.0},
		"casts": []any{}, "classes": []any{map[string]any{"class": "Paladin", "level": 4.0}}}
	got := Diff(a, b)
	want := []Change{
		{Field: "casts", From: "1", To: "0"},
		{Field: "classes", Changed: []string{"Paladin"}},
		{Field: "name", From: "A", To: "B"},
		{Field: "saves", Added: []string{"wis"}, Removed: []string{"con"}},
		{Field: "spell_slots", Changed: []string{"1", "2"}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("Diff =\n %+v\nwant\n %+v", got, want)
	}
}

// Replaying a file's deltas from the newest version rebuilds every version.
func TestFileHistory(t *testing.T) {
	ctx := context.Background()
	db := openTestDB(t)
	id, _ := Create(ctx, db, "Delta")
	c, _ := Load(ctx, db, id)
	for i, label := range []string{"one", "two", "three"} {
		c.CurrentHP = 10 + i
		if i == 2 {
			c.Notes = "late note"
		}
		if err := SaveLabeled(ctx, db, c, label); err != nil {
			t.Fatal(err)
		}
	}
	fh, err := FileHistory(ctx, db, id, 3)
	if err != nil {
		t.Fatal(err)
	}
	if len(fh) != 3 || fh[0].Data == nil || fh[1].Delta == nil || fh[0].Label != "three" {
		t.Fatalf("FileHistory = %+v", fh)
	}
	if _, ok := fh[1].Delta["notes"]; !ok || len(fh[1].Delta) != 2 { // current_hp and notes changed
		t.Errorf("delta for two = %v", fh[1].Delta)
	}
	rebuilt := map[string]json.RawMessage{}
	json.Unmarshal(fh[0].Data, &rebuilt)
	for _, v := range fh[1:] {
		for k, x := range v.Delta {
			rebuilt[k] = x
		}
		want, _ := LoadVersion(ctx, db, id, v.Version.Version)
		var got Character
		b, _ := json.Marshal(rebuilt)
		json.Unmarshal(b, &got)
		got.ID, got.Portrait, got.UpdatedAt = want.ID, want.Portrait, want.UpdatedAt
		if !SameData(&got, want) {
			t.Errorf("version %d doesn't rebuild", v.Version.Version)
		}
	}
}

// A file saved before a field existed has no value for it: that's the same
// as an empty one, or every older file would look changed.
func TestSameDataMissingFields(t *testing.T) {
	a := &Character{Name: "A", Spells: []Spell{{Name: "Bless"}}, MoneyLog: []MoneyEntry{}, Journal: []JournalEntry{}, SpellSlots: map[int]int{}}
	b := &Character{Name: "A", Spells: []Spell{{Name: "Bless"}}}
	if !SameData(a, b) {
		t.Fatal("nil and empty lists should match")
	}
	b.Journal = []JournalEntry{{ID: 1, Title: "x"}}
	if SameData(a, b) {
		t.Fatal("a journal entry is a difference")
	}
}
