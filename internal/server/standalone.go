package server

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"sort"
	"strings"

	"github.com/ashahide/tome/internal/store"
	"github.com/ashahide/tome/web"
)

// RenderSheet builds the sheet page for a character. With standalone set,
// the CSS and JS are inlined and the whole rules reference is embedded too,
// so the file works opened straight from disk.
func (s *Server) RenderSheet(ctx context.Context, c *store.Character, standalone bool) ([]byte, error) {
	charJSON, err := json.Marshal(c) // escapes <, > and & so it is safe inside <script>
	if err != nil {
		return nil, err
	}
	refJSON, err := s.refSummary(ctx)
	if err != nil {
		return nil, err
	}
	page, _ := web.FS.ReadFile("sheet.html")
	repl := []string{
		"{{TITLE}}", html.EscapeString(c.Name),
		"/*CHARACTER*/null", string(charJSON),
		"/*REFERENCE*/null", string(refJSON),
		"<!--ATTRIBUTION-->", s.attributionHTML(ctx),
	}
	if standalone {
		// The copy the file was written from: if both it and the database
		// change after this, the library sync sees a conflict.
		repl = append(repl, `<meta charset="utf-8">`, `<meta charset="utf-8">`+"\n"+`<meta name="tome-base" content="`+html.EscapeString(store.Stamp(ctx, s.db, c.ID))+`">`)
		css, _ := web.FS.ReadFile("static/sheet.css")
		offline, err := s.offlineData(ctx, c)
		if err != nil {
			return nil, err
		}
		inline := func(name string) string {
			js, _ := web.FS.ReadFile("static/" + name)
			return "<script>\n" + strings.ReplaceAll(string(js), "</script", `<\/script`) + "</script>"
		}
		history, err := s.fileHistory(ctx, c)
		if err != nil {
			return nil, err
		}
		repl = append(repl,
			`<link rel="stylesheet" href="/static/sheet.css">`, "<style>\n"+string(css)+"</style>",
			`<script src="/static/fuzzy.js"></script>`, inline("fuzzy.js"),
			`<script src="/static/sheet.js"></script>`,
			`<script id="offline-data" type="application/json">`+offline+"</script>\n"+
				`<script id="history-data" type="application/json">`+history+"</script>\n"+inline("sheet.js"),
			`<script src="/static/whatif.js"></script>`, inline("whatif.js"),
			`<script src="/static/ask.js"></script>`, inline("ask.js"),
		)
	}
	return []byte(strings.NewReplacer(repl...).Replace(string(page))), nil
}

// FileHistoryVersions is how many saved versions a sheet file carries.
const FileHistoryVersions = 10

// fileHistory is what a sheet file carries of the character's History: the
// newest versions (as deltas), any undecided "changed in both places"
// conflict, and the save it was compiled from (later saves in the file
// aren't in History until the next sync).
func (s *Server) fileHistory(ctx context.Context, c *store.Character) (string, error) {
	out := map[string]any{"versions": []store.FileVersion{}, "updated_at": c.UpdatedAt}
	if c.ID > 0 {
		vs, err := store.FileHistory(ctx, s.db, c.ID, FileHistoryVersions)
		if err != nil {
			return "", err
		}
		out["versions"] = vs
		if conf, err := store.PendingConflict(ctx, s.db, c.ID); err == nil && conf != nil {
			out["conflict"] = conf
		}
	}
	b, err := json.Marshal(out) // escapes <, > and &: safe inside <script>
	return string(b), err
}

// offlineData is the whole rules reference, so a standalone file can look
// up, search and add anything without the server: every row the page's
// fetchRef can ask for, keyed as it asks ("kind/name?query", lower-cased),
// and every class and subclass feature (the page picks its own).
func (s *Server) offlineData(ctx context.Context, _ *store.Character) (string, error) {
	if !s.refReady(ctx) {
		// No rules imported yet: the sheet still works, just without rules text.
		return `{"class_features":[],"refs":{}}`, nil
	}
	s.refMu.Lock()
	defer s.refMu.Unlock()
	if s.offlineJSON != "" {
		return s.offlineJSON, nil
	}
	refs := map[string]json.RawMessage{}
	collect := func(q string, key func(name, extra string) string) error {
		rows, err := s.db.QueryContext(ctx, `SELECT name, extra, to_json(t)::VARCHAR FROM (`+q+`) t ORDER BY name`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var name, extra, js string
			if err := rows.Scan(&name, &extra, &js); err != nil {
				return err
			}
			k := strings.ToLower(key(name, extra))
			if _, dup := refs[k]; !dup {
				refs[k] = json.RawMessage(js)
			}
		}
		return rows.Err()
	}
	kinds := make([]string, 0, len(refTables))
	for kind := range refTables {
		kinds = append(kinds, kind)
	}
	sort.Strings(kinds)
	for _, kind := range kinds {
		err := collect(`SELECT *, '' AS extra FROM `+refTables[kind], func(name, _ string) string { return kind + "/" + name })
		if err != nil {
			return "", fmt.Errorf("offline %s: %w", kind, err)
		}
	}
	// As the page asks: ?species=<species> and ?class=<class>, encoded like URLSearchParams.
	if err := collect(`SELECT *, species AS extra FROM ref.species_variants`, func(name, species string) string {
		return "species_variants/" + name + "?" + url.Values{"species": {species}}.Encode()
	}); err != nil {
		return "", err
	}
	// Subclasses are looked up by short name, not name.
	rows, err := s.db.QueryContext(ctx, `SELECT short_name, class, to_json(t)::VARCHAR FROM (SELECT * FROM ref.subclasses) t`)
	if err != nil {
		return "", err
	}
	for rows.Next() {
		var short, class, js string
		if err := rows.Scan(&short, &class, &js); err != nil {
			rows.Close()
			return "", err
		}
		refs[strings.ToLower("subclasses/"+short+"?"+url.Values{"class": {class}}.Encode())] = json.RawMessage(js)
	}
	rows.Close()

	var features sql.NullString
	if err := s.db.QueryRowContext(ctx, `
		SELECT to_json(coalesce(list(t), []))::VARCHAR FROM (
			SELECT class, subclass, name, level, text FROM ref.class_features
			ORDER BY class, level, subclass NULLS FIRST, name) t`).Scan(&features); err != nil {
		return "", err
	}
	out, err := json.Marshal(map[string]any{"class_features": json.RawMessage(features.String), "refs": refs})
	if err != nil {
		return "", err
	}
	s.offlineJSON = string(out)
	return s.offlineJSON, nil
}

func (s *Server) standalone(w http.ResponseWriter, r *http.Request) {
	c, ok := s.load(w, r)
	if !ok {
		return
	}
	page, err := s.RenderSheet(r.Context(), c, true)
	if err != nil {
		httpError(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.html"`, safeFilename(c.Name)))
	w.Write(page)
}
