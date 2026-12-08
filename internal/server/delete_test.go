package server

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/ashahide/tome/internal/store"
)

func TestSoftDeleteRoutes(t *testing.T) {
	ctx := context.Background()
	s, db, dir := newLibraryServer(t)
	id, _ := store.Create(ctx, db, "O'Brien")
	c, _ := store.Load(ctx, db, id)
	if _, err := s.WriteSheetFile(ctx, c); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(dir, SheetFilename(c.Name))
	srv := httptest.NewServer(s.Handler())
	defer srv.Close()
	noRedirect := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	do := func(method, path string) (int, string) {
		t.Helper()
		req, _ := http.NewRequest(method, srv.URL+path, nil)
		if method == "POST" {
			req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
			req.Body = io.NopCloser(strings.NewReader(url.Values{}.Encode()))
		}
		res, err := noRedirect.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(b)
	}
	sid := "/" + strconv.FormatInt(id, 10)

	// Purging a live character is refused.
	if code, _ := do("POST", "/characters"+sid+"/purge"); code != http.StatusConflict {
		t.Errorf("purge of a live character: %d", code)
	}

	if code, _ := do("DELETE", "/api/characters"+sid); code != http.StatusNoContent {
		t.Fatalf("delete: %d", code)
	}
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Errorf("the library file should move to .trash")
	}
	if code, body := do("GET", "/c"+sid); code != http.StatusGone || !strings.Contains(body, "Recently deleted") {
		t.Errorf("sheet of a deleted character: %d", code)
	}
	if code, _ := do("GET", "/api/characters"+sid); code != http.StatusGone {
		t.Errorf("api get of a deleted character: %d", code)
	}
	_, index := do("GET", "/")
	if !strings.Contains(index, "Recently deleted (1)") || !strings.Contains(index, "O&#39;Brien") {
		t.Errorf("index should list it under Recently deleted:\n%s", index)
	}
	if !strings.Contains(index, `confirm(&#34;Delete O&#39;Brien forever?`) {
		t.Errorf("the confirm message should survive the apostrophe:\n%s", index)
	}

	// A stray copy of its file in the library doesn't bring it back.
	if _, err := s.WriteSheetFile(ctx, c); err != nil {
		t.Fatal(err)
	}
	s.syncIn(ctx)
	if list, _ := store.List(ctx, db); len(list) != 0 {
		t.Errorf("a stray library file brought the character back: %+v", list)
	}
	os.Remove(file)

	if code, _ := do("POST", "/characters"+sid+"/restore"); code != http.StatusSeeOther {
		t.Fatalf("restore: %d", code)
	}
	if _, err := store.Load(ctx, db, id); err != nil {
		t.Errorf("after restore: %v", err)
	}
	if _, err := os.Stat(file); err != nil {
		t.Errorf("restore should write the library file again: %v", err)
	}

	do("DELETE", "/api/characters"+sid)
	if code, _ := do("POST", "/characters"+sid+"/purge"); code != http.StatusSeeOther {
		t.Fatalf("purge: %d", code)
	}
	if _, err := store.Load(ctx, db, id); err != store.ErrNotFound {
		t.Errorf("after purge: %v", err)
	}
}
