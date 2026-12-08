// Package server serves the character sheets over HTTP.
//
// The character document and a compact reference summary are embedded in
// the sheet's HTML as JSON; the page posts the edited document back to
// /api/characters/{id} when Save is clicked.
package server

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io/fs"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"

	"github.com/ashahide/tome/internal/store"
	"github.com/ashahide/tome/web"
)

type Server struct {
	db *sql.DB

	refMu       sync.Mutex
	refJSON     []byte      // cached reference summary; nil until the cache is imported
	offlineJSON string      // cached full reference for standalone files
	docs        []searchDoc // rules text for /api/ref/search, loaded on first search

	lib *library // folder of standalone sheets kept in sync; nil = off
}

func New(db *sql.DB) *Server { return &Server{db: db} }

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	static, _ := fs.Sub(web.FS, "static")
	mux.Handle("GET /static/", http.StripPrefix("/static/", http.FileServerFS(static)))

	mux.HandleFunc("GET /{$}", s.index)
	mux.HandleFunc("POST /characters", s.create)
	mux.HandleFunc("GET /c/{id}", s.sheet)
	mux.HandleFunc("POST /characters/{id}/restore", s.restore)
	mux.HandleFunc("POST /characters/{id}/purge", s.purge)
	mux.HandleFunc("GET /c/{id}/export.json", s.export)
	mux.HandleFunc("GET /c/{id}/standalone.html", s.standalone)
	mux.HandleFunc("GET /c/{id}/portrait", s.portrait)

	mux.HandleFunc("GET /api/characters", s.apiList)
	mux.HandleFunc("GET /api/characters/{id}", s.apiGet)
	mux.HandleFunc("PUT /api/characters/{id}", s.apiSave)
	mux.HandleFunc("DELETE /api/characters/{id}", s.apiDelete)
	mux.HandleFunc("POST /api/characters/{id}/restore", s.apiRestore)
	mux.HandleFunc("GET /api/characters/{id}/conflict", s.apiConflict)
	mux.HandleFunc("DELETE /api/characters/{id}/conflict", s.apiClearConflict)
	mux.HandleFunc("GET /api/characters/{id}/versions", s.apiVersions)
	mux.HandleFunc("GET /api/characters/{id}/versions/{v}", s.apiVersion)
	mux.HandleFunc("GET /api/ref/class-features", s.apiClassFeatures)
	mux.HandleFunc("GET /api/ref/search", s.apiRefSearch)
	mux.HandleFunc("GET /api/ref/{kind}/{name}", s.apiRefDetail)
	return logRequests(mux)
}

func logRequests(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			log.Printf("%s %s", r.Method, r.URL.Path)
		}
		h.ServeHTTP(w, r)
	})
}

// syncIn imports sheets saved offline since the last look, and rewrites
// their files so they carry the database's timestamp.
func (s *Server) syncIn(ctx context.Context) {
	for _, c := range s.ImportNewer(ctx) {
		if saved, err := store.Load(ctx, s.db, c.ID); err == nil {
			if _, err := s.WriteSheetFile(ctx, saved); err != nil {
				log.Printf("library: %v", err)
			}
		}
	}
}

func (s *Server) index(w http.ResponseWriter, r *http.Request) {
	s.syncIn(r.Context())
	list, err := store.List(r.Context(), s.db)
	if err != nil {
		httpError(w, err)
		return
	}
	var rows strings.Builder
	for _, c := range list {
		classes := c.Classes
		if classes == "" {
			classes = "—"
		}
		id := strconv.FormatInt(c.ID, 10)
		thumb := `<span class="pick-thumb" aria-hidden="true"></span>`
		if c.Portrait {
			thumb = `<img class="pick-thumb" src="/c/` + id + `/portrait" alt="">`
		}
		rows.WriteString(`<li data-theme="` + html.EscapeString(strings.ToLower(c.Theme)) + `"><a href="/c/` + id + `">` + thumb + `<span class="pick-name">` +
			html.EscapeString(c.Name) + `</span><span class="pick-meta">` +
			html.EscapeString(strings.TrimSpace(c.Species+" · "+classes)) + `</span><span class="pick-date">` +
			html.EscapeString(c.UpdatedAt) + `</span></a></li>`)
	}
	if len(list) == 0 {
		rows.WriteString(`<li class="empty">No characters yet.</li>`)
	}
	page, _ := web.FS.ReadFile("index.html")
	out := strings.Replace(string(page), "<!--CHARACTERS-->", rows.String(), 1)
	out = strings.Replace(out, "<!--ATTRIBUTION-->", s.attributionHTML(r.Context()), 1)
	if gone, err := store.Deleted(r.Context(), s.db); err == nil && len(gone) > 0 {
		var d strings.Builder
		d.WriteString(`<details class="deleted card" id="deleted"><summary>Recently deleted (` + strconv.Itoa(len(gone)) +
			`)</summary><p class="hint">Deleted characters stay here for ` + strconv.Itoa(PurgeAfterDays) + ` days, then are removed for good when the server starts.</p><ul class="deleted-list">`)
		for _, c := range gone {
			id := strconv.FormatInt(c.ID, 10)
			name := html.EscapeString(c.Name)
			d.WriteString(`<li><span class="pick-name">` + name + `</span><span class="pick-date">deleted ` + html.EscapeString(c.DeletedAt[:min(16, len(c.DeletedAt))]) + `</span>` +
				`<form method="post" action="/characters/` + id + `/restore"><button type="submit" class="small" title="Bring ` + name + ` back, with its history.">Restore</button></form>` +
				`<form method="post" action="/characters/` + id + `/purge" onsubmit="` + html.EscapeString("return confirm("+jsString("Delete "+c.Name+" forever? This removes it and its history from the database.")+")") + `">` +
				`<button type="submit" class="small danger-quiet" title="Remove ` + name + ` and its history from the database now.">Delete forever</button></form></li>`)
		}
		d.WriteString(`</ul></details>`)
		out = strings.Replace(out, "<!--DELETED-->", d.String(), 1)
	}
	if dir := s.Library(); dir != "" {
		out = strings.Replace(out, "<!--LIBRARY-->", `<p class="library">Sheets are also kept as files in <code>`+html.EscapeString(dir)+
			`</code>: open one to play offline, save it in place, and the server picks up your changes.</p>`, 1)
	}
	if !s.refReady(r.Context()) {
		out = strings.Replace(out, "<!--WARNING-->",
			`<p class="warn">No rules data is loaded. Load a data file with <code>tome import rules.jsonl</code> (see docs/data-format.md).</p>`, 1)
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Write([]byte(out))
}

func (s *Server) portrait(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		http.Error(w, "bad id", http.StatusBadRequest)
		return
	}
	img, typ, err := store.Portrait(r.Context(), s.db, id)
	if errors.Is(err, store.ErrNotFound) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		httpError(w, err)
		return
	}
	w.Header().Set("Content-Type", typ)
	w.Header().Set("Cache-Control", "no-cache")
	w.Write(img)
}

func (s *Server) create(w http.ResponseWriter, r *http.Request) {
	id, err := store.Create(r.Context(), s.db, r.FormValue("name"))
	if err != nil {
		httpError(w, err)
		return
	}
	http.Redirect(w, r, "/c/"+strconv.FormatInt(id, 10), http.StatusSeeOther)
}

func (s *Server) sheet(w http.ResponseWriter, r *http.Request) {
	s.syncIn(r.Context())
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if _, err := store.Load(r.Context(), s.db, id); errors.Is(err, store.ErrDeleted) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(http.StatusGone)
		fmt.Fprint(w, `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`+
			`<title>Deleted — Tome</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/static/sheet.css"></head><body class="index"><main class="picker">`+
			`<h1>Tome</h1><p class="lede">This character was deleted. It's in <a href="/#deleted">Recently deleted</a> on the character list, where you can restore it.</p></main></body></html>`)
		return
	}
	c, ok := s.load(w, r)
	if !ok {
		return
	}
	page, err := s.RenderSheet(r.Context(), c, false)
	if err != nil {
		httpError(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Write(page)
}

func (s *Server) export(w http.ResponseWriter, r *http.Request) {
	c, ok := s.load(w, r)
	if !ok {
		return
	}
	w.Header().Set("Content-Disposition", `attachment; filename="`+safeFilename(c.Name)+`.json"`)
	writeJSON(w, c)
}

func (s *Server) apiList(w http.ResponseWriter, r *http.Request) {
	list, err := store.List(r.Context(), s.db)
	if err != nil {
		httpError(w, err)
		return
	}
	writeJSON(w, list)
}

func (s *Server) apiGet(w http.ResponseWriter, r *http.Request) {
	if c, ok := s.load(w, r); ok {
		writeJSON(w, c)
	}
}

func (s *Server) apiSave(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		http.Error(w, "bad id", http.StatusBadRequest)
		return
	}
	var c store.Character
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<20))
	if err := dec.Decode(&c); err != nil {
		http.Error(w, "invalid character JSON: "+err.Error(), http.StatusBadRequest)
		return
	}
	c.ID = id
	label := strings.TrimSpace(r.URL.Query().Get("label"))
	if len(label) > 120 {
		label = label[:120]
	}
	if err := store.SaveLabeled(r.Context(), s.db, &c, label); err != nil {
		httpError(w, err)
		return
	}
	saved, err := store.Load(r.Context(), s.db, id)
	if err != nil {
		httpError(w, err)
		return
	}
	// Keep the library file in step; a failure here doesn't fail the save.
	if path, err := s.WriteSheetFile(r.Context(), saved); err != nil {
		log.Printf("library: %v", err)
		w.Header().Set("X-Tome-File-Error", err.Error())
	} else if path != "" {
		w.Header().Set("X-Tome-File", path)
	}
	writeJSON(w, saved)
}

func (s *Server) apiDelete(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		http.Error(w, "bad id", http.StatusBadRequest)
		return
	}
	del := store.Delete
	if r.URL.Query().Get("forever") == "1" {
		del = store.Purge
	}
	if err := del(r.Context(), s.db, id); err != nil {
		httpError(w, err)
		return
	}
	s.TrashSheetFile(id)
	w.WriteHeader(http.StatusNoContent)
}

// undelete restores a character and writes its library file again.
func (s *Server) undelete(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return 0, store.ErrNotFound
	}
	if err := store.Restore(r.Context(), s.db, id); err != nil {
		return 0, err
	}
	if c, err := store.Load(r.Context(), s.db, id); err == nil {
		if _, err := s.WriteSheetFile(r.Context(), c); err != nil {
			log.Printf("library: %v", err)
		}
	}
	return id, nil
}

func (s *Server) restore(w http.ResponseWriter, r *http.Request) {
	id, err := s.undelete(r)
	if err != nil {
		httpError(w, err)
		return
	}
	http.Redirect(w, r, "/c/"+strconv.FormatInt(id, 10), http.StatusSeeOther)
}

func (s *Server) apiRestore(w http.ResponseWriter, r *http.Request) {
	if _, err := s.undelete(r); err != nil {
		httpError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// apiConflict returns the character's undecided conflict, or 204.
func (s *Server) apiConflict(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	c, err := store.PendingConflict(r.Context(), s.db, id)
	if err != nil {
		httpError(w, err)
		return
	}
	if c == nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	writeJSON(w, c)
}

func (s *Server) apiClearConflict(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err := store.ClearConflict(r.Context(), s.db, id); err != nil {
		httpError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) purge(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		http.Error(w, "bad id", http.StatusBadRequest)
		return
	}
	// Only from Recently deleted: a live character must be deleted first.
	if _, err := store.Load(r.Context(), s.db, id); !errors.Is(err, store.ErrDeleted) {
		http.Error(w, "only a deleted character can be deleted forever", http.StatusConflict)
		return
	}
	if err := store.Purge(r.Context(), s.db, id); err != nil {
		httpError(w, err)
		return
	}
	http.Redirect(w, r, "/#deleted", http.StatusSeeOther)
}

func (s *Server) apiVersions(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		http.Error(w, "bad id", http.StatusBadRequest)
		return
	}
	vs, err := store.Versions(r.Context(), s.db, id)
	if err != nil {
		httpError(w, err)
		return
	}
	writeJSON(w, vs)
}

func (s *Server) apiVersion(w http.ResponseWriter, r *http.Request) {
	id, err1 := strconv.ParseInt(r.PathValue("id"), 10, 64)
	v, err2 := strconv.Atoi(r.PathValue("v"))
	if err1 != nil || err2 != nil {
		http.Error(w, "bad id or version", http.StatusBadRequest)
		return
	}
	c, err := store.LoadVersion(r.Context(), s.db, id, v)
	if err != nil {
		httpError(w, err)
		return
	}
	writeJSON(w, c)
}

func (s *Server) load(w http.ResponseWriter, r *http.Request) (*store.Character, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		http.Error(w, "bad id", http.StatusBadRequest)
		return nil, false
	}
	c, err := store.Load(r.Context(), s.db, id)
	if err != nil {
		httpError(w, err)
		return nil, false
	}
	return c, true
}

func httpError(w http.ResponseWriter, err error) {
	if errors.Is(err, store.ErrNotFound) {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	if errors.Is(err, store.ErrDeleted) {
		http.Error(w, err.Error(), http.StatusGone)
		return
	}
	log.Printf("error: %v", err)
	http.Error(w, err.Error(), http.StatusInternalServerError)
}

// jsString is s as a JavaScript string literal.
func jsString(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("write json: %v", err)
	}
}

func safeFilename(s string) string {
	s = strings.Map(func(r rune) rune {
		if r == '/' || r == '\\' || r == '"' || r < 32 {
			return '_'
		}
		return r
	}, s)
	if s == "" {
		return "character"
	}
	return s
}

func (s *Server) refReady(ctx context.Context) bool {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT count(*) FROM ref.sources`).Scan(&n)
	return err == nil && n > 0
}

// attributionHTML is the footer note for the loaded rules data: each
// source's title and license, and the attribution its license requires.
func (s *Server) attributionHTML(ctx context.Context) string {
	rows, err := s.db.QueryContext(ctx, `SELECT title, license, coalesce(attribution, '') FROM ref.sources ORDER BY title`)
	if err != nil {
		return ""
	}
	defer rows.Close()
	var b strings.Builder
	for rows.Next() {
		var title, license, attribution string
		if rows.Scan(&title, &license, &attribution) != nil {
			continue
		}
		b.WriteString(`<p class="attribution">Rules data: ` + html.EscapeString(title) + ` (` + html.EscapeString(license) + `).`)
		if attribution != "" {
			b.WriteString(" " + html.EscapeString(attribution))
		}
		b.WriteString(`</p>`)
	}
	return b.String()
}
