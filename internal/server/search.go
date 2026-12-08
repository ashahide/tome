package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode"
)

// Full-text search over the reference rules, ripgrep style:
//
//	fire bolt     every word must appear (in the name or the text)
//	Fire          smart case: any capital letter makes the search case-sensitive
//	/\dd\d+ fire/ a regular expression (RE2 syntax) between slashes
//
// The sheet runs the same matcher in sheet.js over its own text.

// Query is a parsed search: every pattern must match.
type Query struct {
	all []*regexp.Regexp
	any *regexp.Regexp // alternation of all patterns, for snippets and highlighting
}

// ParseQuery parses a search string. It returns nil for an empty search.
func ParseQuery(q string) (*Query, error) {
	q = strings.TrimSpace(q)
	if q == "" {
		return nil, nil
	}
	var pats []string
	if len(q) >= 2 && strings.HasPrefix(q, "/") {
		p := strings.TrimSuffix(q[1:], "/")
		if p == "" {
			return nil, nil
		}
		pats = []string{p}
	} else {
		for _, w := range strings.Fields(q) {
			pats = append(pats, regexp.QuoteMeta(w))
		}
	}
	flags := ""
	if !hasUpper(q) {
		flags = "(?i)"
	}
	out := &Query{}
	for _, p := range pats {
		re, err := regexp.Compile(flags + p)
		if err != nil {
			return nil, errors.New("bad regular expression: " + strings.TrimPrefix(err.Error(), "error parsing regexp: "))
		}
		out.all = append(out.all, re)
	}
	out.any = regexp.MustCompile(flags + "(?:" + strings.Join(pats, ")|(?:") + ")")
	return out, nil
}

func hasUpper(s string) bool {
	// Escapes like \D or \S in a regex aren't capitals the user typed.
	s = regexp.MustCompile(`\\.`).ReplaceAllString(s, "")
	return strings.IndexFunc(s, unicode.IsUpper) >= 0
}

// Match reports whether every pattern matches somewhere in the texts.
func (q *Query) Match(texts ...string) bool {
	for _, re := range q.all {
		found := false
		for _, t := range texts {
			if re.MatchString(t) {
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}
	return true
}

// Snippet returns the line of text around the first match, cut to about
// width characters, or the start of the text if nothing in it matches.
func (q *Query) Snippet(text string, width int) string {
	loc := q.any.FindStringIndex(text)
	if loc == nil {
		loc = []int{0, 0}
	}
	start := strings.LastIndex(text[:loc[0]], "\n") + 1
	end := len(text)
	if i := strings.IndexByte(text[loc[1]:], '\n'); i >= 0 {
		end = loc[1] + i
	}
	line := []rune(text[start:end])
	at := len([]rune(text[start:loc[0]]))
	from := 0
	if at > width/2 { // keep the match in view, starting on a word
		from = at - width/3
		for from < at && line[from-1] != ' ' {
			from++
		}
	}
	to := min(len(line), from+width)
	s := strings.TrimSpace(string(line[from:to]))
	if from > 0 {
		s = "…" + s
	}
	if to < len(line) {
		s += "…"
	}
	return s
}

// searchDoc is one searchable rules entry.
type searchDoc struct {
	Kind  string `json:"kind"` // the /api/ref/{kind} kind, or class_features
	Name  string `json:"name"`
	Extra string `json:"extra,omitempty"` // class features: "Paladin (Devotion) 3"
	Text  string `json:"-"`
}

const searchDocsSQL = `
	SELECT 'spells', name, '', coalesce(text, '') FROM ref.spells
	UNION ALL SELECT 'items', name, '', coalesce(text, '') FROM ref.items
	UNION ALL SELECT 'feats', name, '', coalesce(text, '') FROM ref.feats
	UNION ALL SELECT 'species', name, '', coalesce(text, '') FROM ref.species
	UNION ALL SELECT 'backgrounds', name, '', coalesce(text, '') FROM ref.backgrounds
	UNION ALL SELECT 'conditions', name, '', coalesce(text, '') FROM ref.conditions
	UNION ALL SELECT 'skills', name, '', coalesce(text, '') FROM ref.skills
	UNION ALL SELECT 'optional_features', name, '', coalesce(text, '') FROM ref.optional_features
	UNION ALL SELECT 'weapon_masteries', name, '', coalesce(text, '') FROM ref.weapon_masteries
	UNION ALL SELECT 'languages', name, '', '' FROM ref.languages
	UNION ALL SELECT 'class_features', name, class || coalesce(' (' || subclass || ')', '') || ' ' || level, coalesce(text, '')
		FROM ref.class_features`

// searchDocuments loads the rules text once and keeps it in memory.
func (s *Server) searchDocuments(ctx context.Context) ([]searchDoc, error) {
	s.refMu.Lock()
	defer s.refMu.Unlock()
	if s.docs != nil {
		return s.docs, nil
	}
	if !s.refReady(ctx) {
		return nil, nil
	}
	rows, err := s.db.QueryContext(ctx, searchDocsSQL)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	docs := []searchDoc{}
	for rows.Next() {
		var d searchDoc
		if err := rows.Scan(&d.Kind, &d.Name, &d.Extra, &d.Text); err != nil {
			return nil, err
		}
		docs = append(docs, d)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	s.docs = docs
	return docs, nil
}

type searchHit struct {
	searchDoc
	Snippet string `json:"snippet"`
	Text    string `json:"text,omitempty"` // class features only: there is no /api/ref page for them
	inName  int    // how many of the search's patterns match the name
}

// NameScore counts the patterns that match the name, for ranking.
func (q *Query) NameScore(name string) int {
	n := 0
	for _, re := range q.all {
		if re.MatchString(name) {
			n++
		}
	}
	return n
}

// apiRefSearch serves GET /api/ref/search?q=...&limit=40.
func (s *Server) apiRefSearch(w http.ResponseWriter, r *http.Request) {
	q, err := ParseQuery(r.URL.Query().Get("q"))
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if limit <= 0 || limit > 200 {
		limit = 40
	}
	docs, err := s.searchDocuments(r.Context())
	if err != nil {
		httpError(w, err)
		return
	}
	hits := []searchHit{}
	if q != nil {
		for _, d := range docs {
			if !q.Match(d.Name, d.Text) {
				continue
			}
			h := searchHit{searchDoc: d, inName: q.NameScore(d.Name), Snippet: q.Snippet(d.Text, 140)}
			if d.Kind == "class_features" {
				h.Text = d.Text
			}
			hits = append(hits, h)
		}
	}
	// Most search words in the name first, then shorter names (closer matches), then A-Z.
	sort.SliceStable(hits, func(i, j int) bool {
		a, b := hits[i], hits[j]
		if a.inName != b.inName {
			return a.inName > b.inName
		}
		if len(a.Name) != len(b.Name) {
			return len(a.Name) < len(b.Name)
		}
		return a.Name < b.Name
	})
	total := len(hits)
	if len(hits) > limit {
		hits = hits[:limit]
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"total": total, "hits": hits})
}
