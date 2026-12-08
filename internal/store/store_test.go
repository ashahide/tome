package store

import (
	"context"
	"database/sql"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	_ "github.com/duckdb/duckdb-go/v2"
)

func openTestDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sql.Open("duckdb", filepath.Join(t.TempDir(), "test.duckdb"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if err := Migrate(context.Background(), db); err != nil {
		t.Fatal(err)
	}
	return db
}

func TestSaveLoadRoundTrip(t *testing.T) {
	ctx := context.Background()
	db := openTestDB(t)
	id, err := Create(ctx, db, "Thorin")
	if err != nil {
		t.Fatal(err)
	}
	w := 2.5
	c := &Character{
		ID: id, Name: "Thorin", Species: "Elf", Lineage: "Drow Lineage", Size: "M", Str: 16, MaxHP: 28, CurrentHP: 20,
		Inspiration: true, GP: 15, Notes: "owes the dragon money",
		Classes:       []Class{{Class: "Fighter", Subclass: "Champion", Level: 3}, {Class: "Wizard", Level: 1}},
		Saves:         []string{"con", "str"},
		Conditions:    []string{"Poisoned", "Prone"},
		MoneyLog:      []MoneyEntry{{At: "2026-12-06 15:04:05", Kind: "bought", Text: "Rope", CP: -100}, {At: "2026-12-06 16:00:00", Kind: "found", Text: "Goblin purse", CP: 1250, Journal: 2}},
		Journal:       []JournalEntry{{ID: 1, Date: "2026-11-29", Title: "The road north"}, {ID: 2, Date: "2026-12-06", Title: "Goblin camp", Text: "We met the dragon.\nIt left.", XP: 300}},
		Skills:        []Skill{{Skill: "Athletics"}, {Skill: "Intimidation", Expertise: true}},
		Proficiencies: []Proficiency{{Kind: "armor", Name: "Heavy"}},
		Items:         []Item{{Name: "Battleaxe", Quantity: 1, Equipped: true}, {Name: "Rations", Quantity: 5, Weight: &w}},
		Spells:        []Spell{{Name: "Shield", Class: "Wizard", Prepared: true, TimesCast: 3, LastCast: 2}, {Name: "Bless", Class: "Paladin", AlwaysPrepared: true}},
		LongRests:     2,
		SpellSlots:    map[int]int{1: 1},
		HitDiceUsed:   map[int]int{10: 2, 6: 1},
		Resources:     []Resource{{Name: "Second Wind", Max: 1, Used: 1, Reset: "short"}},
		Features:      []Feature{{Name: "Hardy", Source: "custom", Text: "+2 HP per level"}},
		Deity:         "Saint Velisande", Title: "Twilight Envoy",
		AbilityOrigins: map[string]AbilityOrigin{"str": {Base: 15}, "wis": {Base: 12, Background: 2}},
		Effects:        []Effect{{Name: "Shield of Faith", RoundsLeft: 97, Target: "other", Who: "Aldric"}}, CombatRound: 4,
		Portrait: "data:image/png;base64,iVBORw0KGgo=",
		Casts:    []Cast{{Spell: "Bless", SlotLevel: 1, Round: 1}, {Spell: "Divine Smite", SlotLevel: -1, Resource: "Free Divine Smite", Round: 2}},
	}
	// Saving twice checks that child rows are replaced, not duplicated.
	for range 2 {
		if err := Save(ctx, db, c); err != nil {
			t.Fatal(err)
		}
	}
	got, err := Load(ctx, db, id)
	if err != nil {
		t.Fatal(err)
	}
	got.UpdatedAt = ""
	if !reflect.DeepEqual(got, c) {
		t.Errorf("round trip mismatch:\n got %+v\nwant %+v", got, c)
	}

	img, typ, err := Portrait(ctx, db, id)
	if err != nil || typ != "image/png" || string(img[1:4]) != "PNG" {
		t.Errorf("Portrait = %q, %q, %v", img, typ, err)
	}
	bad := *c
	bad.Portrait = "javascript:alert(1)"
	if err := Save(ctx, db, &bad); err == nil {
		t.Error("Save accepted a portrait that isn't an image data URL")
	}

	list, err := List(ctx, db)
	if err != nil || len(list) != 1 || list[0].Level != 4 || list[0].Classes != "Fighter 3 / Wizard 1" ||
		list[0].Theme != "Fighter" || !list[0].Portrait {
		t.Errorf("List = %+v, %v", list, err)
	}

	if err := Purge(ctx, db, id); err != nil {
		t.Fatal(err)
	}
	if _, err := Load(ctx, db, id); err != ErrNotFound {
		t.Errorf("Load after purge: %v, want ErrNotFound", err)
	}
}

func TestSoftDelete(t *testing.T) {
	ctx := context.Background()
	db := openTestDB(t)
	keep, _ := Create(ctx, db, "Keeper")
	id, _ := Create(ctx, db, "Goner")
	c, err := Load(ctx, db, id)
	if err != nil {
		t.Fatal(err)
	}

	if err := Delete(ctx, db, id); err != nil {
		t.Fatal(err)
	}
	if err := Delete(ctx, db, id); err != nil {
		t.Errorf("deleting twice: %v", err)
	}
	if _, err := Load(ctx, db, id); err != ErrDeleted {
		t.Errorf("Load after delete: %v, want ErrDeleted", err)
	}
	c.Notes = "an open tab autosaving"
	if err := Save(ctx, db, c); err != ErrDeleted {
		t.Errorf("Save after delete: %v, want ErrDeleted", err)
	}
	list, _ := List(ctx, db)
	if len(list) != 1 || list[0].ID != keep {
		t.Errorf("List should hide deleted characters: %+v", list)
	}
	del, _ := Deleted(ctx, db)
	if len(del) != 1 || del[0].ID != id || del[0].Name != "Goner" || del[0].DeletedAt == "" {
		t.Errorf("Deleted = %+v", del)
	}

	if err := Restore(ctx, db, id); err != nil {
		t.Fatal(err)
	}
	if _, err := Load(ctx, db, id); err != nil {
		t.Errorf("Load after restore: %v", err)
	}
	if err := Restore(ctx, db, id); err != ErrNotFound {
		t.Errorf("restoring a character that isn't deleted: %v, want ErrNotFound", err)
	}

	// Purging: only characters deleted before the cutoff.
	Delete(ctx, db, id)
	if gone, err := PurgeDeleted(ctx, db, time.Now().Add(-time.Hour)); err != nil || len(gone) != 0 {
		t.Errorf("recently deleted shouldn't be purged: %v, %v", gone, err)
	}
	if gone, err := PurgeDeleted(ctx, db, time.Now().Add(time.Hour)); err != nil || len(gone) != 1 || gone[0] != "Goner" {
		t.Errorf("PurgeDeleted = %v, %v", gone, err)
	}
	if _, err := Load(ctx, db, id); err != ErrNotFound {
		t.Errorf("after purge: %v", err)
	}
	if err := Delete(ctx, db, 999); err != ErrNotFound {
		t.Errorf("Delete(999) = %v", err)
	}
}

// An database created by the first (2014 rules) schema is upgraded in place.
func TestMigrateOldSchema(t *testing.T) {
	ctx := context.Background()
	db, err := sql.Open("duckdb", filepath.Join(t.TempDir(), "old.duckdb"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.ExecContext(ctx, `CREATE SEQUENCE character_id_seq START 1;
		CREATE TABLE characters (id INTEGER PRIMARY KEY DEFAULT nextval('character_id_seq'), name VARCHAR NOT NULL,
			race VARCHAR, subrace VARCHAR, hit_dice_used INTEGER DEFAULT 0, updated_at TIMESTAMP);
		INSERT INTO characters (name, race, subrace) VALUES ('Old', 'Elf', 'High')`); err != nil {
		t.Fatal(err)
	}
	if err := Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	var species, lineage string
	if err := db.QueryRowContext(ctx, `SELECT species, lineage FROM characters`).Scan(&species, &lineage); err != nil || species != "Elf" || lineage != "High" {
		t.Errorf("after migrate: %q %q %v", species, lineage, err)
	}
	if err := Migrate(ctx, db); err != nil { // idempotent
		t.Fatal(err)
	}
}
