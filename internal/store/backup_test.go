package store

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestBackup(t *testing.T) {
	dir := t.TempDir()
	db := filepath.Join(dir, "tome.duckdb")
	bdir := filepath.Join(dir, "backups")

	if p, err := Backup(db, bdir, 3); err != nil || p != "" {
		t.Fatalf("no database yet: %q, %v", p, err)
	}
	os.WriteFile(db, []byte("v1"), 0o644)
	os.WriteFile(db+".wal", []byte("log"), 0o644)
	p, err := Backup(db, bdir, 3)
	if err != nil || p == "" {
		t.Fatalf("first backup: %q, %v", p, err)
	}
	if b, _ := os.ReadFile(p); string(b) != "v1" {
		t.Errorf("backup holds %q", b)
	}
	if b, _ := os.ReadFile(p + ".wal"); string(b) != "log" {
		t.Errorf("wal backup holds %q", b)
	}
	// Unchanged since the last backup: nothing new.
	if p2, err := Backup(db, bdir, 3); err != nil || p2 != "" {
		t.Fatalf("unchanged: %q, %v", p2, err)
	}
	// Rewritten with the same bytes (opening the database does this): nothing new.
	os.WriteFile(db, []byte("v1"), 0o644)
	if p2, err := Backup(db, bdir, 3); err != nil || p2 != "" {
		t.Fatalf("touched, unchanged: %q, %v", p2, err)
	}

	// A change after the newest backup gets a new one, and only the newest 3 stay.
	old := time.Now().Add(-time.Hour)
	for _, name := range []string{"tome-20000101-000000.duckdb", "tome-20000102-000000.duckdb", "tome-20000103-000000.duckdb"} {
		f := filepath.Join(bdir, name)
		os.WriteFile(f, []byte("old"), 0o644)
		os.Chtimes(f, old, old)
	}
	os.Remove(p) // as if taken long ago
	os.Remove(p + ".wal")
	os.WriteFile(db, []byte("v2"), 0o644)
	p3, err := Backup(db, bdir, 3)
	if err != nil || p3 == "" {
		t.Fatalf("after a change: %q, %v", p3, err)
	}
	got := mustGlob(t, bdir, "*.duckdb")
	if len(got) != 3 || filepath.Base(got[0]) != "tome-20000102-000000.duckdb" {
		t.Errorf("kept %v, want the newest 3", got)
	}
	if _, err := os.Stat(filepath.Join(bdir, "tome-20000101-000000.duckdb")); !os.IsNotExist(err) {
		t.Errorf("oldest backup should be gone")
	}
}

func mustGlob(t *testing.T, dir, pat string) []string {
	t.Helper()
	m, err := filepath.Glob(filepath.Join(dir, pat))
	if err != nil {
		t.Fatal(err)
	}
	return m
}
