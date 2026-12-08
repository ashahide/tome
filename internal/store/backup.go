package store

import (
	"bytes"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Backup copies the database file (and its write-ahead log, if any) into
// dir as <name>-YYYYMMDD-HHMMSS.duckdb, unless the newest backup there has
// the same contents. It keeps the newest `keep` backups.
// Call it before the database is opened: DuckDB holds the file while open.
// It returns the backup's path, or "" when nothing needed backing up.
func Backup(dbPath, dir string, keep int) (string, error) {
	if _, err := os.Stat(dbPath); os.IsNotExist(err) {
		return "", nil // a new database: nothing to back up
	} else if err != nil {
		return "", err
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	base := strings.TrimSuffix(filepath.Base(dbPath), filepath.Ext(dbPath))
	existing, err := backups(dir, base)
	if err != nil {
		return "", err
	}
	if n := len(existing); n > 0 && sameFile(dbPath, existing[n-1]) && sameFile(dbPath+".wal", existing[n-1]+".wal") {
		return "", prune(existing, keep)
	}
	dst := filepath.Join(dir, fmt.Sprintf("%s-%s.duckdb", base, time.Now().Format("20060102-150405")))
	if err := copyFile(dbPath, dst); err != nil {
		return "", err
	}
	if _, err := os.Stat(dbPath + ".wal"); err == nil {
		if err := copyFile(dbPath+".wal", dst+".wal"); err != nil {
			return "", err
		}
	}
	existing, err = backups(dir, base)
	if err != nil {
		return dst, err
	}
	return dst, prune(existing, keep)
}

// sameFile reports whether two files have the same bytes; two missing
// files are the same.
func sameFile(a, b string) bool {
	ai, aerr := os.Stat(a)
	bi, berr := os.Stat(b)
	if os.IsNotExist(aerr) && os.IsNotExist(berr) {
		return true
	}
	if aerr != nil || berr != nil || ai.Size() != bi.Size() {
		return false
	}
	fa, err := os.Open(a)
	if err != nil {
		return false
	}
	defer fa.Close()
	fb, err := os.Open(b)
	if err != nil {
		return false
	}
	defer fb.Close()
	ba, bb := make([]byte, 1<<20), make([]byte, 1<<20)
	for {
		na, ea := io.ReadFull(fa, ba)
		nb, eb := io.ReadFull(fb, bb)
		if na != nb || !bytes.Equal(ba[:na], bb[:nb]) {
			return false
		}
		if ea != nil || eb != nil { // EOF on both (sizes match)
			return ea == eb || (ea == io.ErrUnexpectedEOF && eb == io.ErrUnexpectedEOF) || (ea == io.EOF && eb == io.EOF)
		}
	}
}

// backups lists dir's backups of base, oldest first (the names sort by time).
func backups(dir, base string) ([]string, error) {
	paths, err := filepath.Glob(filepath.Join(dir, base+"-????????-??????.duckdb"))
	sort.Strings(paths)
	return paths, err
}

func prune(paths []string, keep int) error {
	for len(paths) > keep {
		if err := os.Remove(paths[0]); err != nil {
			return err
		}
		os.Remove(paths[0] + ".wal")
		paths = paths[1:]
	}
	return nil
}

// copyFile writes src to dst through a temporary file, so a crash never
// leaves a half-written backup under the final name.
func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp, err := os.CreateTemp(filepath.Dir(dst), ".backup-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := io.Copy(tmp, in); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), dst)
}
