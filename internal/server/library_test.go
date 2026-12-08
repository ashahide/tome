package server

import (
	"context"
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	_ "github.com/duckdb/duckdb-go/v2"

	"github.com/ashahide/tome/internal/store"
)

func newLibraryServer(t *testing.T) (*Server, *sql.DB, string) {
	t.Helper()
	db, err := sql.Open("duckdb", filepath.Join(t.TempDir(), "lib.duckdb"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if err := store.Migrate(context.Background(), db); err != nil {
		t.Fatal(err)
	}
	dir := filepath.Join(t.TempDir(), "Tome")
	s := New(db)
	s.SetLibrary(dir)
	return s, db, dir
}

// editFile changes the character inside a library file the way a
// standalone save does: new data, a later updated_at.
func editFile(t *testing.T, path string, edit func(*store.Character)) {
	t.Helper()
	c, err := readSheetFile(path)
	if err != nil {
		t.Fatal(err)
	}
	edit(c)
	b, _ := os.ReadFile(path)
	js := mustJSON(t, c)
	out := characterDataRE.ReplaceAllLiteral(b, []byte(`<script id="character-data" type="application/json">`+js+`</script>`))
	if err := os.WriteFile(path, out, 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestLibrarySync(t *testing.T) {
	ctx := context.Background()
	s, db, dir := newLibraryServer(t)
	id, err := store.Create(ctx, db, "Mira Thornfield")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.SyncLibrary(ctx); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "mira-thornfield.html")
	if c, err := readSheetFile(path); err != nil || c.ID != id {
		t.Fatalf("library file: %v, %+v", err, c)
	}

	// An offline save with a later timestamp is imported.
	later := time.Now().Add(time.Minute).Format("2006-01-02 15:04:05")
	editFile(t, path, func(c *store.Character) { c.CurrentHP = 17; c.UpdatedAt = later })
	if got := s.ImportNewer(ctx); len(got) != 1 {
		t.Fatalf("imported %d, want 1", len(got))
	}
	if c, _ := store.Load(ctx, db, id); c.CurrentHP != 17 {
		t.Fatalf("current_hp = %d after import, want 17", c.CurrentHP)
	}

	// An older file is not imported over newer database data.
	editFile(t, path, func(c *store.Character) { c.CurrentHP = 3; c.UpdatedAt = "2000-01-01 00:00:00" })
	if got := s.ImportNewer(ctx); len(got) != 0 {
		t.Fatalf("imported a stale file")
	}
	if c, _ := store.Load(ctx, db, id); c.CurrentHP != 17 {
		t.Fatalf("stale file overwrote the database: current_hp = %d", c.CurrentHP)
	}

	// Renaming writes a new file and removes the old one; deleting trashes it.
	c, _ := store.Load(ctx, db, id)
	c.Name = "Mira the Bright"
	if err := store.Save(ctx, db, c); err != nil {
		t.Fatal(err)
	}
	if _, err := s.WriteSheetFile(ctx, c); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("old file still there after rename: %v", err)
	}
	s.TrashSheetFile(id)
	if files, _ := filepath.Glob(filepath.Join(dir, "*.html")); len(files) != 0 {
		t.Fatalf("files left after delete: %v", files)
	}
	if trashed, _ := filepath.Glob(filepath.Join(dir, ".trash", "*mira-the-bright.html")); len(trashed) != 1 {
		t.Fatalf("trash = %v", trashed)
	}
}

func TestSheetFilename(t *testing.T) {
	for in, want := range map[string]string{"Mira Thornfield": "mira-thornfield.html", "  ": "character.html", "Æsir's Kin!": "sir-s-kin.html"} {
		if got := SheetFilename(in); got != want {
			t.Errorf("SheetFilename(%q) = %q, want %q", in, got, want)
		}
	}
}

func mustJSON(t *testing.T, c *store.Character) string {
	t.Helper()
	b, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// Each file records the database copy it was written from. A file changed
// since then is imported only if the database hasn't changed too; if both
// did, the database copy stays, the file's goes into History, and the
// character is flagged so the sheet asks which to keep.
func TestLibraryConflicts(t *testing.T) {
	ctx := context.Background()
	s, db, dir := newLibraryServer(t)
	id, _ := store.Create(ctx, db, "Mira")
	if err := s.SyncLibrary(ctx); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "mira.html")
	if base := readSheetBase(path); base == "" {
		t.Fatal("the file should record the copy it was written from")
	}
	later := func(m int) string {
		return time.Now().Add(time.Duration(m) * time.Minute).Format("2006-01-02 15:04:05")
	}
	hp := func() int { c, _ := store.Load(ctx, db, id); return c.CurrentHP }
	pending := func() *store.Conflict {
		t.Helper()
		c, err := store.PendingConflict(ctx, db, id)
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	saveDB := func(edit func(*store.Character)) {
		t.Helper()
		c, _ := store.Load(ctx, db, id)
		edit(c)
		c.UpdatedAt = later(2)
		if err := store.SaveLabeled(ctx, db, c, ""); err != nil {
			t.Fatal(err)
		}
	}

	// 1. Only the file changed: imported, and rewriting it is no conflict.
	editFile(t, path, func(c *store.Character) { c.CurrentHP = 17; c.UpdatedAt = later(1) })
	s.syncIn(ctx)
	if hp() != 17 || pending() != nil {
		t.Fatalf("file-only change: hp %d, conflict %+v", hp(), pending())
	}

	// 2. Only the database changed: the file is rewritten, nothing to ask.
	saveDB(func(c *store.Character) { c.CurrentHP = 12 })
	c, _ := store.Load(ctx, db, id)
	if _, err := s.WriteSheetFile(ctx, c); err != nil {
		t.Fatal(err)
	}
	if fc, _ := readSheetFile(path); fc.CurrentHP != 12 || pending() != nil {
		t.Fatalf("db-only change: file hp %d, conflict %+v", fc.CurrentHP, pending())
	}

	// 3. Both changed before a sync: the database copy stays, the file's is kept.
	editFile(t, path, func(c *store.Character) { c.CurrentHP = 5; c.Notes = "offline"; c.UpdatedAt = later(3) })
	saveDB(func(c *store.Character) { c.CurrentHP = 9 })
	s.syncIn(ctx)
	if hp() != 9 {
		t.Fatalf("a conflicting file overwrote the database: hp %d", hp())
	}
	conf := pending()
	if conf == nil || !strings.Contains(conf.Label, "changed in both places") || len(conf.Differences) != 2 {
		t.Fatalf("conflict = %+v", conf)
	}
	if other, _ := store.LoadVersion(ctx, db, id, conf.Version.Version); other.CurrentHP != 5 || other.Notes != "offline" {
		t.Fatalf("the file's copy wasn't kept: %+v", other)
	}
	if fc, _ := readSheetFile(path); fc.CurrentHP != 9 {
		t.Fatalf("the file should be rewritten from the database: hp %d", fc.CurrentHP)
	}
	s.syncIn(ctx) // nothing new: no second conflict
	vs, _ := store.Versions(ctx, db, id)
	if vs[0].Label != "Kept this copy" || vs[1].Version != conf.Version.Version {
		t.Fatalf("history: %+v", vs[:2])
	}
	store.ClearConflict(ctx, db, id)

	// 4. A live save over a file with offline changes not yet picked up.
	editFile(t, path, func(c *store.Character) { c.CurrentHP = 1; c.UpdatedAt = later(4) })
	saveDB(func(c *store.Character) { c.CurrentHP = 30 })
	c, _ = store.Load(ctx, db, id)
	if _, err := s.WriteSheetFile(ctx, c); err != nil {
		t.Fatal(err)
	}
	if conf := pending(); conf == nil || hp() != 30 {
		t.Fatalf("live save over offline edits: hp %d, conflict %+v", hp(), conf)
	}
	store.ClearConflict(ctx, db, id)

	// Same change on both sides: no conflict.
	editFile(t, path, func(c *store.Character) { c.CurrentHP = 22; c.UpdatedAt = later(5) })
	saveDB(func(c *store.Character) { c.CurrentHP = 22 })
	s.syncIn(ctx)
	if pending() != nil {
		t.Fatalf("identical changes shouldn't conflict")
	}
}
