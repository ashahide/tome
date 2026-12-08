package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"html"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/ashahide/tome/internal/store"
)

// The library is one folder of standalone sheets, one HTML file per
// character (by default ~/Documents/Tome). It is kept in step with the
// database both ways:
//
//   - every Save in the live sheet rewrites the character's file;
//   - a file that is newer than the database (edited and saved offline) is
//     imported when the server starts and whenever the character list or a
//     sheet is opened;
//   - on start, every file is rewritten, so files pick up new sheet code.
//
// The character inside a file is the JSON in <script id="character-data">.

// DefaultLibrary is where the sheets live unless -library says otherwise:
// $XDG_DOCUMENTS_DIR/Tome or ~/Documents/Tome if there is a Documents
// folder, else $XDG_DATA_HOME/tome (~/.local/share/tome).
func DefaultLibrary() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return "tome-sheets"
	}
	if d := os.Getenv("XDG_DOCUMENTS_DIR"); d != "" {
		return filepath.Join(d, "Tome")
	}
	if fi, err := os.Stat(filepath.Join(home, "Documents")); err == nil && fi.IsDir() {
		return filepath.Join(home, "Documents", "Tome")
	}
	if d := os.Getenv("XDG_DATA_HOME"); d != "" {
		return filepath.Join(d, "tome")
	}
	return filepath.Join(home, ".local", "share", "tome")
}

type library struct {
	dir  string
	mu   sync.Mutex
	seen map[string]time.Time // file -> modification time already looked at
}

// SetLibrary turns on the library in dir ("" leaves it off).
func (s *Server) SetLibrary(dir string) { s.lib = &library{dir: dir, seen: map[string]time.Time{}} }

// Library returns the library folder, or "" when there is none.
func (s *Server) Library() string {
	if s.lib == nil {
		return ""
	}
	return s.lib.dir
}

// SheetFilename is a character's file name in the library: "mira-thornfield.html".
func SheetFilename(name string) string {
	slug := strings.Trim(regexp.MustCompile(`[^a-z0-9]+`).ReplaceAllString(strings.ToLower(name), "-"), "-")
	if slug == "" {
		slug = "character"
	}
	return slug + ".html"
}

var baseRE = regexp.MustCompile(`<meta name="tome-base" content="([^"]*)">`)

// readSheetBase returns the database copy (its updated_at) a library file
// was written from; "" for files from before this was recorded.
func readSheetBase(path string) string {
	b, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	if m := baseRE.FindSubmatch(b); m != nil {
		return html.UnescapeString(string(m[1]))
	}
	return ""
}

// fileChanged reports whether a file's character was saved since the file
// was written from the database copy stamped base. (Offline saves stamp
// seconds; base has microseconds.)
func fileChanged(fc *store.Character, base string) bool {
	return fc.UpdatedAt != base[:min(len(base), len("2006-01-02 15:04:05"))]
}

var characterDataRE = regexp.MustCompile(`(?s)<script id="character-data" type="application/json">(.*?)</script>`)

// readSheetFile returns the character embedded in a standalone sheet.
func readSheetFile(path string) (*store.Character, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	m := characterDataRE.FindSubmatch(b)
	if m == nil {
		return nil, errors.New("no character data in the file")
	}
	var c store.Character
	if err := json.Unmarshal(bytes.TrimSpace(m[1]), &c); err != nil {
		return nil, err
	}
	return &c, nil
}

// writeAtomic writes through a temporary file, so a reader (or a crash)
// never sees half a sheet.
func writeAtomic(path string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".tome-*.html")
	if err != nil {
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return err
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	os.Chmod(tmp.Name(), 0o644)
	return os.Rename(tmp.Name(), path)
}

// WriteSheetFile writes a character's standalone sheet into the library and
// returns its path. A file for the same character under an old name (after
// a rename) is removed.
func (s *Server) WriteSheetFile(ctx context.Context, c *store.Character) (string, error) {
	if s.lib == nil {
		return "", nil
	}
	if err := os.MkdirAll(s.lib.dir, 0o755); err != nil {
		return "", err
	}
	page, err := s.RenderSheet(ctx, c, true)
	if err != nil {
		return "", err
	}
	s.lib.mu.Lock()
	defer s.lib.mu.Unlock()
	return s.writeSheetFileLocked(ctx, c, page)
}

// keepFileChanges looks at a library file before it is overwritten with c:
// if the file was changed since it was written and holds something other
// than c, both sides changed. The file's copy goes into History and the
// sheet asks which to keep.
func (s *Server) keepFileChanges(ctx context.Context, path string, c *store.Character) bool {
	fc, err := readSheetFile(path)
	if err != nil || fc.ID != c.ID {
		return false
	}
	base := readSheetBase(path)
	if base == "" || !fileChanged(fc, base) || store.SameData(fc, c) {
		return false
	}
	label := "From " + filepath.Base(path) + " (changed in both places)"
	if err := store.KeepConflict(ctx, s.db, c.ID, fc, label); err != nil {
		log.Printf("library: keeping %s: %v", filepath.Base(path), err)
		return false
	}
	log.Printf("library: %s and the database both changed %s; kept the database copy, the file's is in History", filepath.Base(path), c.Name)
	return true
}

func (s *Server) writeSheetFileLocked(ctx context.Context, c *store.Character, page []byte) (string, error) {
	path := filepath.Join(s.lib.dir, SheetFilename(c.Name))
	for _, f := range s.libraryFiles() {
		if s.keepFileChanges(ctx, f, c) {
			page = nil // the new file carries the conflict and its History
		}
	}
	if page == nil {
		var err error
		if page, err = s.RenderSheet(ctx, c, true); err != nil {
			return "", err
		}
	}
	if err := writeAtomic(path, page); err != nil {
		return "", err
	}
	if fi, err := os.Stat(path); err == nil {
		s.lib.seen[path] = fi.ModTime()
	}
	for _, other := range s.libraryFiles() {
		if other == path {
			continue
		}
		if oc, err := readSheetFile(other); err == nil && oc.ID == c.ID {
			os.Remove(other)
			delete(s.lib.seen, other)
		}
	}
	return path, nil
}

// PurgeAfterDays is how long deleted characters stay in Recently deleted.
const PurgeAfterDays = 30

// TrashSheetFile moves a deleted character's file into the library's
// .trash folder (deleting it outright would lose offline edits; leaving it
// would bring the character back on the next import).
func (s *Server) TrashSheetFile(id int64) {
	if s.lib == nil {
		return
	}
	s.lib.mu.Lock()
	defer s.lib.mu.Unlock()
	for _, path := range s.libraryFiles() {
		if c, err := readSheetFile(path); err == nil && c.ID == id {
			trash := filepath.Join(s.lib.dir, ".trash")
			os.MkdirAll(trash, 0o755)
			dest := filepath.Join(trash, time.Now().Format("20060102-150405-")+filepath.Base(path))
			if err := os.Rename(path, dest); err != nil {
				log.Printf("library: %v", err)
			}
			delete(s.lib.seen, path)
		}
	}
}

func (s *Server) libraryFiles() []string {
	files, _ := filepath.Glob(filepath.Join(s.lib.dir, "*.html"))
	return files
}

// parseUpdated reads updated_at ("2006-01-02 15:04:05", local time).
func parseUpdated(v string) time.Time {
	t, err := time.ParseInLocation("2006-01-02 15:04:05", strings.TrimSpace(v), time.Local)
	if err != nil {
		t, _ = time.ParseInLocation("2006-01-02 15:04", strings.TrimSpace(v), time.Local)
	}
	return t
}

// ImportNewer imports every library file whose character was saved later
// than the database copy (or isn't in the database). Files unchanged since
// the last look are skipped. It returns the characters imported.
func (s *Server) ImportNewer(ctx context.Context) []*store.Character {
	if s.lib == nil {
		return nil
	}
	s.lib.mu.Lock()
	defer s.lib.mu.Unlock()
	var imported []*store.Character
	for _, path := range s.libraryFiles() {
		fi, err := os.Stat(path)
		if err != nil || s.lib.seen[path].Equal(fi.ModTime()) {
			continue
		}
		s.lib.seen[path] = fi.ModTime()
		fc, err := readSheetFile(path)
		if err != nil {
			log.Printf("library: skip %s: %v", filepath.Base(path), err)
			continue
		}
		dbc, err := store.Load(ctx, s.db, fc.ID)
		switch {
		case errors.Is(err, store.ErrDeleted):
			continue // in Recently deleted: a stray file doesn't bring it back
		case errors.Is(err, store.ErrNotFound) || fc.ID == 0:
			id, err := store.Create(ctx, s.db, fc.Name)
			if err != nil {
				log.Printf("library: %s: %v", filepath.Base(path), err)
				continue
			}
			fc.ID = id
		case err != nil:
			log.Printf("library: %s: %v", filepath.Base(path), err)
			continue
		default:
			base := readSheetBase(path)
			switch {
			case base == "": // a file from before bases were recorded: newest wins
				if !parseUpdated(fc.UpdatedAt).After(parseUpdated(dbc.UpdatedAt)) {
					continue
				}
			case !fileChanged(fc, base) || store.SameData(fc, dbc):
				continue // the file hasn't changed, or matches the database
			case store.Stamp(ctx, s.db, dbc.ID) != base:
				// Both changed since the file was written: keep the database
				// copy, put the file's in History, and rewrite the file.
				if _, err := s.writeSheetFileLocked(ctx, dbc, nil); err != nil {
					log.Printf("library: %s: %v", filepath.Base(path), err)
				}
				if fi, err := os.Stat(path); err == nil {
					s.lib.seen[path] = fi.ModTime()
				}
				continue
			}
		}
		if err := store.SaveLabeled(ctx, s.db, fc, "Imported from "+filepath.Base(path)); err != nil {
			log.Printf("library: import %s: %v", filepath.Base(path), err)
			continue
		}
		// Edits made in the file after a "changed in both places" question
		// carry the answer (Restore or not): it's settled.
		store.ClearConflict(ctx, s.db, fc.ID)
		log.Printf("library: imported %s from %s (saved %s)", fc.Name, filepath.Base(path), fc.UpdatedAt)
		imported = append(imported, fc)
	}
	return imported
}

// SyncLibrary imports newer files, then rewrites every character's file.
func (s *Server) SyncLibrary(ctx context.Context) error {
	if s.lib == nil {
		return nil
	}
	imported := s.ImportNewer(ctx)
	list, err := store.List(ctx, s.db)
	if err != nil {
		return err
	}
	for _, sum := range list {
		c, err := store.Load(ctx, s.db, sum.ID)
		if err != nil {
			return err
		}
		if _, err := s.WriteSheetFile(ctx, c); err != nil {
			return err
		}
	}
	log.Printf("library: %d sheet(s) in %s (%d imported)", len(list), s.lib.dir, len(imported))
	return nil
}
