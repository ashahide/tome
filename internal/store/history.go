package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"sort"
	"strings"
	"time"
)

// History settings: saves closer together than VersionWindow fold into one
// version, and each character keeps its newest MaxVersions.
var (
	VersionWindow = 3 * time.Minute
	MaxVersions   = 200
)

// Version is one entry of a character's history (without its data).
type Version struct {
	Version   int      `json:"version"`
	StartedAt string   `json:"started_at"`
	SavedAt   string   `json:"saved_at"`
	Label     string   `json:"label"`
	Changes   []Change `json:"changes"`
}

// Change is one field that differs between two versions. Scalars carry
// From and To; lists of named things carry the names added, removed and
// changed; maps carry the keys that changed.
type Change struct {
	Field   string   `json:"field"`
	From    string   `json:"from,omitempty"`
	To      string   `json:"to,omitempty"`
	Added   []string `json:"added,omitempty"`
	Removed []string `json:"removed,omitempty"`
	Changed []string `json:"changed,omitempty"`
}

// SaveLabeled saves c and records a version labelled with what happened
// ("Long rest"); an empty label is an ordinary edit.
func SaveLabeled(ctx context.Context, db *sql.DB, c *Character, label string) error {
	if err := ensureBaseline(ctx, db, c.ID); err != nil {
		return err
	}
	if err := Save(ctx, db, c); err != nil {
		return err
	}
	saved, err := Load(ctx, db, c.ID)
	if err != nil {
		return err
	}
	return addVersion(ctx, db, saved, label, false)
}

// ensureBaseline records what was there before history began, the first
// time a character gets a version.
func ensureBaseline(ctx context.Context, db *sql.DB, id int64) error {
	var n int
	if err := db.QueryRowContext(ctx, `SELECT count(*) FROM character_versions WHERE character_id = ?`, id).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		if before, err := Load(ctx, db, id); err == nil {
			return addVersion(ctx, db, before, "Before history began", true)
		}
	}
	return nil
}

// SameData reports whether two copies of a character hold the same sheet
// (ignoring id, timestamps and portrait).
func SameData(a, b *Character) bool {
	x, _, err1 := versionData(a)
	y, _, err2 := versionData(b)
	if err1 != nil || err2 != nil {
		return false
	}
	// A list or map a copy doesn't have yet (a file saved before the field
	// existed) is the same as an empty one.
	for _, m := range []map[string]any{x, y} {
		for k, v := range m {
			switch t := v.(type) {
			case nil:
				delete(m, k)
			case []any:
				if len(t) == 0 {
					delete(m, k)
				}
			case map[string]any:
				if len(t) == 0 {
					delete(m, k)
				}
			}
		}
	}
	xs, err1 := json.Marshal(x)
	ys, err2 := json.Marshal(y)
	return err1 == nil && err2 == nil && string(xs) == string(ys)
}

// KeepConflict records another copy of a character (one changed somewhere
// else since the two last agreed) as a labelled version, without applying
// it, then records the current copy after it, and flags the character so
// the sheet can ask which to keep.
func KeepConflict(ctx context.Context, db *sql.DB, id int64, other *Character, label string) error {
	if err := ensureBaseline(ctx, db, id); err != nil {
		return err
	}
	cur, err := Load(ctx, db, id)
	if err != nil {
		return err
	}
	cp := *other
	cp.ID = id
	if err := addVersion(ctx, db, &cp, label, false); err != nil {
		return err
	}
	var v int
	if err := db.QueryRowContext(ctx, `SELECT max(version) FROM character_versions WHERE character_id = ?`, id).Scan(&v); err != nil {
		return err
	}
	if err := addVersion(ctx, db, cur, "Kept this copy", false); err != nil {
		return err
	}
	_, err = db.ExecContext(ctx, `UPDATE characters SET conflict_version = ? WHERE id = ?`, v, id)
	return err
}

// Conflict is the other copy KeepConflict recorded, and how it differs from
// the current one; nil if there is nothing to decide.
type Conflict struct {
	Version
	Differences []Change `json:"differences"` // from the current copy to the other one
}

// PendingConflict returns the character's undecided conflict, or nil.
func PendingConflict(ctx context.Context, db *sql.DB, id int64) (*Conflict, error) {
	var v sql.NullInt64
	if err := db.QueryRowContext(ctx, `SELECT conflict_version FROM characters WHERE id = ?`, id).Scan(&v); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if !v.Valid {
		return nil, nil
	}
	other, err := LoadVersion(ctx, db, id, int(v.Int64))
	if errors.Is(err, ErrNotFound) {
		return nil, nil // pruned from history: nothing left to choose
	}
	if err != nil {
		return nil, err
	}
	cur, err := Load(ctx, db, id)
	if err != nil {
		return nil, err
	}
	vs, err := Versions(ctx, db, id)
	if err != nil {
		return nil, err
	}
	c := &Conflict{}
	for _, x := range vs {
		if x.Version == int(v.Int64) {
			c.Version = x
		}
	}
	a, _, _ := versionData(cur)
	b, _, _ := versionData(other)
	c.Differences = Diff(a, b)
	return c, nil
}

// ClearConflict marks a character's conflict as decided.
func ClearConflict(ctx context.Context, db *sql.DB, id int64) error {
	_, err := db.ExecContext(ctx, `UPDATE characters SET conflict_version = NULL WHERE id = ?`, id)
	return err
}

// versionData is the character as stored in history: no portrait (it is
// large and rarely changes), no id or timestamps.
func versionData(c *Character) (map[string]any, string, error) {
	cp := *c
	cp.Portrait, cp.ID, cp.UpdatedAt = "", 0, ""
	b, err := json.Marshal(cp)
	if err != nil {
		return nil, "", err
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		return nil, "", err
	}
	delete(m, "portrait")
	delete(m, "id")
	delete(m, "updated_at")
	out, err := json.Marshal(m)
	return m, string(out), err
}

type versionRow struct {
	version   int
	startedAt string
	label     string
	data      string
}

func latestVersions(ctx context.Context, db *sql.DB, id int64, n int) ([]versionRow, error) {
	rows, err := db.QueryContext(ctx, `SELECT version, started_at, coalesce(label, ''), data FROM character_versions
		WHERE character_id = ? ORDER BY version DESC LIMIT ?`, id, n)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []versionRow
	for rows.Next() {
		var v versionRow
		if err := rows.Scan(&v.version, &v.startedAt, &v.label, &v.data); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func addVersion(ctx context.Context, db *sql.DB, c *Character, label string, baseline bool) error {
	cur, data, err := versionData(c)
	if err != nil {
		return err
	}
	last, err := latestVersions(ctx, db, c.ID, 2)
	if err != nil {
		return err
	}
	now := time.Now()
	stamp := now.Format("2006-01-02 15:04:05")
	decode := func(s string) map[string]any {
		var m map[string]any
		json.Unmarshal([]byte(s), &m)
		return m
	}
	// Fold into the newest version: an unlabelled edit within the window.
	if len(last) > 0 && label == "" && last[0].label == "" && !baseline {
		if started, err := time.ParseInLocation("2006-01-02 15:04:05", last[0].startedAt, time.Local); err == nil && now.Sub(started) < VersionWindow {
			var prev map[string]any
			if len(last) > 1 {
				prev = decode(last[1].data)
			}
			changes := Diff(prev, cur)
			if len(last) > 1 && len(changes) == 0 { // edited back to the version before: drop this one
				_, err := db.ExecContext(ctx, `DELETE FROM character_versions WHERE character_id = ? AND version = ?`, c.ID, last[0].version)
				return err
			}
			cj, _ := json.Marshal(changes)
			_, err := db.ExecContext(ctx, `UPDATE character_versions SET saved_at = ?, changes = ?, data = ?
				WHERE character_id = ? AND version = ?`, stamp, string(cj), data, c.ID, last[0].version)
			return err
		}
	}
	next := 1
	var changes []Change
	if len(last) > 0 {
		next = last[0].version + 1
		changes = Diff(decode(last[0].data), cur)
		if len(changes) == 0 && label == "" {
			return nil // nothing changed
		}
	}
	cj, _ := json.Marshal(changes)
	if _, err := db.ExecContext(ctx, `INSERT INTO character_versions VALUES (?, ?, ?, ?, ?, ?, ?)`,
		c.ID, next, stamp, stamp, nullStr(label), string(cj), data); err != nil {
		return fmt.Errorf("record version: %w", err)
	}
	_, err = db.ExecContext(ctx, `DELETE FROM character_versions WHERE character_id = ? AND version <= ?`, c.ID, next-MaxVersions)
	return err
}

// Versions lists a character's history, newest first.
func Versions(ctx context.Context, db *sql.DB, id int64) ([]Version, error) {
	rows, err := db.QueryContext(ctx, `SELECT version, started_at, saved_at, coalesce(label, ''), coalesce(changes, '[]')
		FROM character_versions WHERE character_id = ? ORDER BY version DESC`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Version{}
	for rows.Next() {
		var v Version
		var changes string
		if err := rows.Scan(&v.Version, &v.StartedAt, &v.SavedAt, &v.Label, &changes); err != nil {
			return nil, err
		}
		json.Unmarshal([]byte(changes), &v.Changes)
		if v.Changes == nil {
			v.Changes = []Change{}
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// LoadVersion returns the character as it was at a version. The portrait,
// which history doesn't keep, is the current one.
func LoadVersion(ctx context.Context, db *sql.DB, id int64, version int) (*Character, error) {
	var data string
	err := db.QueryRowContext(ctx, `SELECT data FROM character_versions WHERE character_id = ? AND version = ?`, id, version).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	var c Character
	if err := json.Unmarshal([]byte(data), &c); err != nil {
		return nil, err
	}
	c.ID = id
	if err := db.QueryRowContext(ctx, `SELECT coalesce(portrait, ''), coalesce(updated_at, '') FROM characters WHERE id = ?`, id).Scan(&c.Portrait, &c.UpdatedAt); err != nil {
		return nil, err
	}
	return &c, nil
}

// Diff lists the top-level fields that differ between two characters as
// decoded JSON. A nil "a" (no earlier version) gives no changes.
func Diff(a, b map[string]any) []Change {
	if a == nil {
		return []Change{}
	}
	keys := map[string]bool{}
	for k := range a {
		keys[k] = true
	}
	for k := range b {
		keys[k] = true
	}
	names := make([]string, 0, len(keys))
	for k := range keys {
		names = append(names, k)
	}
	sort.Strings(names)
	out := []Change{}
	for _, k := range names {
		x, y := a[k], b[k]
		if reflect.DeepEqual(x, y) || (isEmpty(x) && isEmpty(y)) {
			continue
		}
		out = append(out, diffField(k, x, y))
	}
	return out
}

func isEmpty(v any) bool {
	switch t := v.(type) {
	case nil:
		return true
	case []any:
		return len(t) == 0
	case map[string]any:
		return len(t) == 0
	case string:
		return t == ""
	}
	return false
}

func diffField(field string, x, y any) Change {
	ch := Change{Field: field}
	xl, xok := x.([]any)
	yl, yok := y.([]any)
	if (xok || x == nil) && (yok || y == nil) {
		xk, xNamed := keyed(xl)
		yk, yNamed := keyed(yl)
		if xNamed && yNamed {
			for k, v := range yk {
				if old, ok := xk[k]; !ok {
					ch.Added = append(ch.Added, k)
				} else if !reflect.DeepEqual(old, v) {
					ch.Changed = append(ch.Changed, k)
				}
			}
			for k := range xk {
				if _, ok := yk[k]; !ok {
					ch.Removed = append(ch.Removed, k)
				}
			}
			sort.Strings(ch.Added)
			sort.Strings(ch.Removed)
			sort.Strings(ch.Changed)
			return ch
		}
		ch.From, ch.To = fmt.Sprint(len(xl)), fmt.Sprint(len(yl)) // a count, e.g. casts
		return ch
	}
	xm, xok := x.(map[string]any)
	ym, yok := y.(map[string]any)
	if (xok || x == nil) && (yok || y == nil) {
		seen := map[string]bool{}
		for k, v := range ym {
			seen[k] = true
			if !reflect.DeepEqual(xm[k], v) {
				ch.Changed = append(ch.Changed, k)
			}
		}
		for k := range xm {
			if !seen[k] {
				ch.Changed = append(ch.Changed, k)
			}
		}
		sort.Strings(ch.Changed)
		return ch
	}
	ch.From, ch.To = short(x), short(y)
	return ch
}

// keyed indexes a list by each element's name. Lists of plain strings are
// keyed by the strings themselves; anything else isn't named.
func keyed(l []any) (map[string]any, bool) {
	m := map[string]any{}
	for i, e := range l {
		switch t := e.(type) {
		case string:
			m[t] = true
		case map[string]any:
			k := ""
			for _, f := range []string{"name", "class", "skill"} {
				if s, ok := t[f].(string); ok && s != "" {
					k = s
					break
				}
			}
			if k == "" {
				return nil, false
			}
			if _, dup := m[k]; dup {
				k = fmt.Sprintf("%s (%d)", k, i+1)
			}
			m[k] = t
		default:
			return nil, false
		}
	}
	return m, true
}

func short(v any) string {
	if v == nil {
		return ""
	}
	s := strings.Join(strings.Fields(fmt.Sprint(v)), " ")
	if r := []rune(s); len(r) > 40 {
		s = string(r[:39]) + "…"
	}
	return s
}

// FileVersion is a version as compiled into a sheet file: the newest
// carries the whole character (Data); each older one only the top-level
// fields that differ from the version after it (Delta), so replaying the
// deltas from the newest down rebuilds any of them.
type FileVersion struct {
	Version
	Data  json.RawMessage            `json:"data,omitempty"`
	Delta map[string]json.RawMessage `json:"delta,omitempty"`
}

// FileHistory returns a character's newest n versions for a sheet file.
func FileHistory(ctx context.Context, db *sql.DB, id int64, n int) ([]FileVersion, error) {
	vs, err := Versions(ctx, db, id)
	if err != nil {
		return nil, err
	}
	if len(vs) > n {
		vs = vs[:n]
	}
	out := make([]FileVersion, 0, len(vs))
	var newer map[string]json.RawMessage
	for _, v := range vs {
		var data string
		if err := db.QueryRowContext(ctx, `SELECT data FROM character_versions WHERE character_id = ? AND version = ?`, id, v.Version).Scan(&data); err != nil {
			return nil, err
		}
		var fields map[string]json.RawMessage
		if err := json.Unmarshal([]byte(data), &fields); err != nil {
			return nil, err
		}
		fv := FileVersion{Version: v}
		if newer == nil {
			fv.Data = json.RawMessage(data)
		} else {
			fv.Delta = map[string]json.RawMessage{}
			for k, x := range fields {
				if string(newer[k]) != string(x) {
					fv.Delta[k] = x
				}
			}
			for k := range newer {
				if _, ok := fields[k]; !ok {
					fv.Delta[k] = json.RawMessage("null")
				}
			}
		}
		out = append(out, fv)
		newer = fields
	}
	return out, nil
}
