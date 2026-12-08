// Package store reads and writes characters in the DuckDB database.
package store

import (
	"context"
	"database/sql"
	_ "embed"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"time"
)

//go:embed schema.sql
var schemaSQL string

// ErrNotFound is returned when a character id does not exist.
var ErrNotFound = errors.New("character not found")

// ErrDeleted is returned for a character in Recently deleted: it can be
// restored, but not loaded or saved until it is.
var ErrDeleted = errors.New("character is deleted (restore it from Recently deleted on the character list)")

// Migrate creates the character tables if they do not exist and brings the
// characters table of an older database up to the current columns.
func Migrate(ctx context.Context, db *sql.DB) error {
	if _, err := db.ExecContext(ctx, schemaSQL); err != nil {
		return err
	}
	cols := map[string]bool{} // "table.column"
	rows, err := db.QueryContext(ctx, `SELECT table_name || '.' || column_name FROM information_schema.columns
		WHERE table_schema = 'main'`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var c string
		if err := rows.Scan(&c); err != nil {
			rows.Close()
			return err
		}
		cols[c] = true
	}
	rows.Close()
	for _, m := range columnMigrations {
		if !m.applies(cols) {
			continue
		}
		if _, err := db.ExecContext(ctx, m.sql); err != nil {
			return fmt.Errorf("migrate (%s): %w", m.sql, err)
		}
	}
	return nil
}

// columnMigrations are applied in order when their condition holds.
// CREATE TABLE IF NOT EXISTS never changes an existing table, so every
// column change to schema.sql needs an entry here.
var columnMigrations = []struct {
	applies func(cols map[string]bool) bool
	sql     string
}{
	// 2014 -> 2024 rules: races became species with lineages.
	{func(c map[string]bool) bool { return c["characters.race"] && !c["characters.species"] },
		`ALTER TABLE characters RENAME COLUMN race TO species`},
	{func(c map[string]bool) bool { return c["characters.subrace"] && !c["characters.lineage"] },
		`ALTER TABLE characters RENAME COLUMN subrace TO lineage`},
	{func(c map[string]bool) bool { return !c["characters.size"] }, `ALTER TABLE characters ADD COLUMN size VARCHAR`},
	// Hit dice moved to character_hit_dice (per die size).
	{func(c map[string]bool) bool { return c["characters.hit_dice_used"] }, `ALTER TABLE characters DROP COLUMN hit_dice_used`},
	{func(c map[string]bool) bool { return !c["character_spells.always_prepared"] },
		`ALTER TABLE character_spells ADD COLUMN always_prepared BOOLEAN DEFAULT false`},
	{func(c map[string]bool) bool { return !c["characters.deity"] }, `ALTER TABLE characters ADD COLUMN deity VARCHAR`},
	{func(c map[string]bool) bool { return !c["characters.title"] }, `ALTER TABLE characters ADD COLUMN title VARCHAR`},
	{func(c map[string]bool) bool { return !c["characters.portrait"] }, `ALTER TABLE characters ADD COLUMN portrait VARCHAR`},
	{func(c map[string]bool) bool { return !c["characters.combat_round"] }, `ALTER TABLE characters ADD COLUMN combat_round INTEGER DEFAULT 0`},
	{func(c map[string]bool) bool { return !c["character_effects.rounds_left"] },
		`ALTER TABLE character_effects ADD COLUMN rounds_left INTEGER DEFAULT 0`},
	{func(c map[string]bool) bool { return !c["character_effects.target"] },
		`ALTER TABLE character_effects ADD COLUMN target VARCHAR`},
	{func(c map[string]bool) bool { return !c["character_effects.who"] },
		`ALTER TABLE character_effects ADD COLUMN who VARCHAR`},
	{func(c map[string]bool) bool { return !c["characters.deleted_at"] }, `ALTER TABLE characters ADD COLUMN deleted_at VARCHAR`},
	{func(c map[string]bool) bool { return !c["characters.conflict_version"] }, `ALTER TABLE characters ADD COLUMN conflict_version INTEGER`},
	{func(c map[string]bool) bool { return !c["character_money_log.journal_id"] }, `ALTER TABLE character_money_log ADD COLUMN journal_id INTEGER DEFAULT 0`},
	{func(c map[string]bool) bool { return !c["characters.long_rests"] }, `ALTER TABLE characters ADD COLUMN long_rests INTEGER DEFAULT 0`},
	{func(c map[string]bool) bool { return !c["character_spells.times_cast"] }, `ALTER TABLE character_spells ADD COLUMN times_cast INTEGER DEFAULT 0`},
	{func(c map[string]bool) bool { return !c["character_spells.last_cast"] }, `ALTER TABLE character_spells ADD COLUMN last_cast INTEGER DEFAULT 0`},
}

// Character is the whole sheet as one document: the shape embedded in the
// HTML page and posted back on save.
type Character struct {
	ID              int64  `json:"id"`
	Name            string `json:"name"`
	Player          string `json:"player"`
	Species         string `json:"species"`
	Lineage         string `json:"lineage"`
	Size            string `json:"size"`
	Background      string `json:"background"`
	Alignment       string `json:"alignment"`
	Deity           string `json:"deity"`
	Title           string `json:"title"`
	Portrait        string `json:"portrait"` // data: URL, "" for none
	XP              int    `json:"xp"`
	Str             int    `json:"str"`
	Dex             int    `json:"dex"`
	Con             int    `json:"con"`
	Int             int    `json:"int"`
	Wis             int    `json:"wis"`
	Cha             int    `json:"cha"`
	MaxHP           int    `json:"max_hp"`
	CurrentHP       int    `json:"current_hp"`
	TempHP          int    `json:"temp_hp"`
	DeathSuccesses  int    `json:"death_successes"`
	DeathFailures   int    `json:"death_failures"`
	ACBonus         int    `json:"ac_bonus"`
	Speed           int    `json:"speed"`
	InitiativeBonus int    `json:"initiative_bonus"`
	Inspiration     bool   `json:"inspiration"`
	Exhaustion      int    `json:"exhaustion"`
	CombatRound     int    `json:"combat_round"` // 0 = not in combat
	LongRests       int    `json:"long_rests"`   // long rests taken (for how long ago a spell was cast)
	CP              int    `json:"cp"`
	SP              int    `json:"sp"`
	EP              int    `json:"ep"`
	GP              int    `json:"gp"`
	PP              int    `json:"pp"`
	Personality     string `json:"personality"`
	Ideals          string `json:"ideals"`
	Bonds           string `json:"bonds"`
	Flaws           string `json:"flaws"`
	Appearance      string `json:"appearance"`
	Backstory       string `json:"backstory"`
	Notes           string `json:"notes"`
	UpdatedAt       string `json:"updated_at"`

	Classes       []Class        `json:"classes"`
	Saves         []string       `json:"saves"`
	Conditions    []string       `json:"conditions"` // Prone, Poisoned... in play
	MoneyLog      []MoneyEntry   `json:"money_log"`  // oldest first
	Journal       []JournalEntry `json:"journal"`    // oldest first
	Skills        []Skill        `json:"skills"`
	Proficiencies []Proficiency  `json:"proficiencies"`
	Items         []Item         `json:"items"`
	Spells        []Spell        `json:"spells"`
	SpellSlots    map[int]int    `json:"spell_slots"`   // slot level -> used; 0 = pact slots
	HitDiceUsed   map[int]int    `json:"hit_dice_used"` // die size -> used
	Resources     []Resource     `json:"resources"`
	Features      []Feature      `json:"features"`

	AbilityOrigins map[string]AbilityOrigin `json:"ability_origins"` // ability -> base score and background increase
	Effects        []Effect                 `json:"effects"`         // active effects switched on
	Casts          []Cast                   `json:"casts"`           // spells cast since the last long rest
}

// Cast is one spell cast: which slot or free use it spent.
type Cast struct {
	Spell     string `json:"spell"`
	SlotLevel int    `json:"slot_level"` // 1-9; 0 = pact slot; -1 = no slot
	Resource  string `json:"resource"`   // free-cast resource spent instead of a slot
	Round     int    `json:"round"`      // combat round; 0 = outside combat
}

// Effect is a spell or feature switched on in play (Shield of Faith, Rage...).
type Effect struct {
	Name       string `json:"name"`
	RoundsLeft int    `json:"rounds_left"` // rounds until it runs out (10 per minute); 0 = not timed
	Target     string `json:"target"`      // "" or "me" = on you; "other" = someone else; "both"
	Who        string `json:"who"`         // who else it's on
}

type AbilityOrigin struct {
	Base       int `json:"base"`
	Background int `json:"background"`
}

type Class struct {
	Class    string `json:"class"`
	Subclass string `json:"subclass"`
	Level    int    `json:"level"`
}

type Skill struct {
	Skill     string `json:"skill"`
	Expertise bool   `json:"expertise"`
}

type Proficiency struct {
	Kind string `json:"kind"`
	Name string `json:"name"`
}

type Item struct {
	Name     string   `json:"name"`
	Quantity int      `json:"quantity"`
	Weight   *float64 `json:"weight"`
	Equipped bool     `json:"equipped"`
	Attuned  bool     `json:"attuned"`
	Notes    string   `json:"notes"`
}

// MoneyEntry is one line of the money log.
type MoneyEntry struct {
	At   string `json:"at"`
	Kind string `json:"kind"` // bought, sold, found, spent
	Text string `json:"text"`
	CP   int64  `json:"cp"` // change in copper; negative for money out
	// Journal is the JournalEntry.ID it was logged from; 0 = none.
	Journal int `json:"journal,omitempty"`
}

// JournalEntry is one session's notes.
type JournalEntry struct {
	ID    int    `json:"id"`
	Date  string `json:"date"`
	Title string `json:"title"`
	Text  string `json:"text"`
	XP    int    `json:"xp"` // already added to the character's XP
}

type Spell struct {
	Name           string `json:"name"`
	Class          string `json:"class"`
	Prepared       bool   `json:"prepared"`
	AlwaysPrepared bool   `json:"always_prepared"` // from a feature; not counted against the limit
	Notes          string `json:"notes"`
	TimesCast      int    `json:"times_cast"` // times cast with the Cast button
	LastCast       int    `json:"last_cast"`  // long rest it was last cast after: LongRests+1 then; 0 = never
}

type Resource struct {
	Name  string `json:"name"`
	Max   int    `json:"max"`
	Used  int    `json:"used"`
	Reset string `json:"reset"`
}

type Feature struct {
	Name   string `json:"name"`
	Source string `json:"source"`
	Text   string `json:"text"`
}

// Summary is one row of the character list.
type Summary struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	Species   string `json:"species"`
	Classes   string `json:"classes"`
	Level     int    `json:"level"`
	UpdatedAt string `json:"updated_at"`
	Theme     string `json:"theme"`                // main class (highest level), which picks the sheet's colors
	Portrait  bool   `json:"has_portrait"`         // served by GET /c/{id}
	DeletedAt string `json:"deleted_at,omitempty"` // only in Deleted()/portrait
}

// scalar columns of characters, in Character field order (excluding id/updated_at).
var scalarCols = []string{
	"name", "player", "species", "lineage", "size", "background", "alignment", "deity", "title", "portrait", "xp",
	"str", "dex", "con", "int", "wis", "cha",
	"max_hp", "current_hp", "temp_hp", "death_successes", "death_failures",
	"ac_bonus", "speed", "initiative_bonus", "inspiration", "exhaustion", "combat_round", "long_rests",
	"cp", "sp", "ep", "gp", "pp",
	"personality", "ideals", "bonds", "flaws", "appearance", "backstory", "notes",
}

func (c *Character) scalarPtrs() []any {
	return []any{
		&c.Name, &c.Player, &c.Species, &c.Lineage, &c.Size, &c.Background, &c.Alignment, &c.Deity, &c.Title, &c.Portrait, &c.XP,
		&c.Str, &c.Dex, &c.Con, &c.Int, &c.Wis, &c.Cha,
		&c.MaxHP, &c.CurrentHP, &c.TempHP, &c.DeathSuccesses, &c.DeathFailures,
		&c.ACBonus, &c.Speed, &c.InitiativeBonus, &c.Inspiration, &c.Exhaustion, &c.CombatRound, &c.LongRests,
		&c.CP, &c.SP, &c.EP, &c.GP, &c.PP,
		&c.Personality, &c.Ideals, &c.Bonds, &c.Flaws, &c.Appearance, &c.Backstory, &c.Notes,
	}
}

func (c *Character) scalarVals() []any {
	ptrs := c.scalarPtrs()
	vals := make([]any, len(ptrs))
	for i, p := range ptrs {
		switch v := p.(type) {
		case *string:
			vals[i] = *v
		case *int:
			vals[i] = *v
		case *bool:
			vals[i] = *v
		}
	}
	return vals
}

// List returns every character, most recently updated first.
func List(ctx context.Context, db *sql.DB) ([]Summary, error) {
	rows, err := db.QueryContext(ctx, `
		SELECT c.id, c.name, coalesce(c.species, ''),
		       coalesce(string_agg(cc.class || ' ' || cc.level, ' / ' ORDER BY cc.position), ''),
		       coalesce(sum(cc.level), 0)::INTEGER,
		       strftime(c.updated_at, '%Y-%m-%d %H:%M'),
		       coalesce(arg_max(cc.class, cc.level * 1000 - cc.position), ''),
		       coalesce(c.portrait, '') <> ''
		FROM characters c
		LEFT JOIN character_classes cc ON cc.character_id = c.id
		WHERE c.deleted_at IS NULL
		GROUP BY c.id, c.name, c.species, c.updated_at, c.portrait
		ORDER BY c.updated_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Summary{}
	for rows.Next() {
		var s Summary
		if err := rows.Scan(&s.ID, &s.Name, &s.Species, &s.Classes, &s.Level, &s.UpdatedAt, &s.Theme, &s.Portrait); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// Create inserts a blank character and returns its id.
func Create(ctx context.Context, db *sql.DB, name string) (int64, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		name = "New Character"
	}
	var id int64
	now := localNow()
	err := db.QueryRowContext(ctx,
		`INSERT INTO characters (name, created_at, updated_at) VALUES (?, ?, ?) RETURNING id`, name, now, now).Scan(&id)
	return id, err
}

// Delete moves a character to Recently deleted: hidden from the list, not
// loadable or savable, and restorable until it is purged.
func Delete(ctx context.Context, db *sql.DB, id int64) error {
	res, err := db.ExecContext(ctx, `UPDATE characters SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`, localNow(), id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		var exists int
		if db.QueryRowContext(ctx, `SELECT count(*) FROM characters WHERE id = ?`, id).Scan(&exists); exists > 0 {
			return nil // already deleted
		}
		return ErrNotFound
	}
	return nil
}

// Restore brings a character back from Recently deleted.
func Restore(ctx context.Context, db *sql.DB, id int64) error {
	res, err := db.ExecContext(ctx, `UPDATE characters SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

func deletedAt(ctx context.Context, tx *sql.Tx, id int64) string {
	var at string
	tx.QueryRowContext(ctx, `SELECT coalesce(deleted_at, '') FROM characters WHERE id = ?`, id).Scan(&at)
	return at
}

// Deleted lists the characters in Recently deleted, newest first.
func Deleted(ctx context.Context, db *sql.DB) ([]Summary, error) {
	rows, err := db.QueryContext(ctx, `SELECT id, name, deleted_at FROM characters WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Summary{}
	for rows.Next() {
		var s Summary
		if err := rows.Scan(&s.ID, &s.Name, &s.DeletedAt); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// PurgeDeleted removes for good the characters deleted before the cutoff,
// and returns their names.
func PurgeDeleted(ctx context.Context, db *sql.DB, before time.Time) ([]string, error) {
	list, err := Deleted(ctx, db)
	if err != nil {
		return nil, err
	}
	var gone []string
	cut := before.Format("2006-01-02 15:04:05")
	for _, s := range list {
		if s.DeletedAt < cut {
			if err := Purge(ctx, db, s.ID); err != nil {
				return gone, err
			}
			gone = append(gone, s.Name)
		}
	}
	return gone, nil
}

// Purge removes a character, its rows and its history for good.
func Purge(ctx context.Context, db *sql.DB, id int64) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := deleteChildren(ctx, tx, id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM character_versions WHERE character_id = ?`, id); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `DELETE FROM characters WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return tx.Commit()
}

var childTables = []string{
	"character_classes", "character_saves", "character_skills", "character_proficiencies",
	"character_items", "character_spells", "character_spell_slots", "character_hit_dice", "character_resources",
	"character_features", "character_ability_origins", "character_effects", "character_casts",
	"character_conditions", "character_money_log", "character_journal",
}

func deleteChildren(ctx context.Context, tx *sql.Tx, id int64) error {
	for _, t := range childTables {
		if _, err := tx.ExecContext(ctx, "DELETE FROM "+t+" WHERE character_id = ?", id); err != nil {
			return fmt.Errorf("clear %s: %w", t, err)
		}
	}
	return nil
}

// Load reads one character with all of its child rows.
func Load(ctx context.Context, db *sql.DB, id int64) (*Character, error) {
	c := &Character{ID: id}
	sel := make([]string, len(scalarCols))
	for i, col := range scalarCols {
		sel[i] = col
		switch col {
		case "name", "player", "species", "lineage", "size", "background", "alignment", "deity", "title", "portrait",
			"personality", "ideals", "bonds", "flaws", "appearance", "backstory", "notes":
			sel[i] = "coalesce(" + col + ", '')"
		case "inspiration":
			sel[i] = "coalesce(inspiration, false)"
		default:
			sel[i] = "coalesce(" + col + ", 0)"
		}
	}
	var deleted string
	dest := append(c.scalarPtrs(), &c.UpdatedAt, &deleted)
	err := db.QueryRowContext(ctx,
		"SELECT "+strings.Join(sel, ", ")+", strftime(updated_at, '%Y-%m-%d %H:%M:%S'), coalesce(deleted_at, '') FROM characters WHERE id = ?", id).
		Scan(dest...)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if deleted != "" {
		return nil, ErrDeleted
	}

	c.Classes = []Class{}
	err = each(ctx, db, `SELECT class, coalesce(subclass, ''), level FROM character_classes WHERE character_id = ? ORDER BY position`, id,
		func(r *sql.Rows) error {
			var x Class
			if err := r.Scan(&x.Class, &x.Subclass, &x.Level); err != nil {
				return err
			}
			c.Classes = append(c.Classes, x)
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.MoneyLog = []MoneyEntry{}
	err = each(ctx, db, `SELECT coalesce(logged_at, ''), coalesce(kind, ''), coalesce(text, ''), coalesce(cp, 0), coalesce(journal_id, 0)
		FROM character_money_log WHERE character_id = ? ORDER BY position`, id,
		func(r *sql.Rows) error {
			var x MoneyEntry
			if err := r.Scan(&x.At, &x.Kind, &x.Text, &x.CP, &x.Journal); err != nil {
				return err
			}
			c.MoneyLog = append(c.MoneyLog, x)
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.Journal = []JournalEntry{}
	err = each(ctx, db, `SELECT coalesce(entry_id, 0), coalesce(session_date, ''), coalesce(title, ''), coalesce(text, ''), coalesce(xp, 0)
		FROM character_journal WHERE character_id = ? ORDER BY position`, id,
		func(r *sql.Rows) error {
			var x JournalEntry
			if err := r.Scan(&x.ID, &x.Date, &x.Title, &x.Text, &x.XP); err != nil {
				return err
			}
			c.Journal = append(c.Journal, x)
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.Conditions = []string{}
	err = each(ctx, db, `SELECT condition FROM character_conditions WHERE character_id = ? ORDER BY condition`, id,
		func(r *sql.Rows) error {
			var x string
			if err := r.Scan(&x); err != nil {
				return err
			}
			c.Conditions = append(c.Conditions, x)
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.Saves = []string{}
	err = each(ctx, db, `SELECT ability FROM character_saves WHERE character_id = ? ORDER BY ability`, id,
		func(r *sql.Rows) error {
			var a string
			if err := r.Scan(&a); err != nil {
				return err
			}
			c.Saves = append(c.Saves, a)
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.Skills = []Skill{}
	err = each(ctx, db, `SELECT skill, coalesce(expertise, false) FROM character_skills WHERE character_id = ? ORDER BY skill`, id,
		func(r *sql.Rows) error {
			var x Skill
			if err := r.Scan(&x.Skill, &x.Expertise); err != nil {
				return err
			}
			c.Skills = append(c.Skills, x)
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.Proficiencies = []Proficiency{}
	err = each(ctx, db, `SELECT kind, name FROM character_proficiencies WHERE character_id = ? ORDER BY kind, name`, id,
		func(r *sql.Rows) error {
			var x Proficiency
			if err := r.Scan(&x.Kind, &x.Name); err != nil {
				return err
			}
			c.Proficiencies = append(c.Proficiencies, x)
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.Items = []Item{}
	err = each(ctx, db, `SELECT name, coalesce(quantity, 1), weight, coalesce(equipped, false), coalesce(attuned, false), coalesce(notes, '')
		FROM character_items WHERE character_id = ? ORDER BY position`, id,
		func(r *sql.Rows) error {
			var x Item
			var w sql.NullFloat64
			if err := r.Scan(&x.Name, &x.Quantity, &w, &x.Equipped, &x.Attuned, &x.Notes); err != nil {
				return err
			}
			if w.Valid {
				x.Weight = &w.Float64
			}
			c.Items = append(c.Items, x)
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.Spells = []Spell{}
	err = each(ctx, db, `SELECT name, coalesce(class, ''), coalesce(prepared, false), coalesce(always_prepared, false), coalesce(notes, ''),
		coalesce(times_cast, 0), coalesce(last_cast, 0)
		FROM character_spells WHERE character_id = ? ORDER BY position`, id,
		func(r *sql.Rows) error {
			var x Spell
			if err := r.Scan(&x.Name, &x.Class, &x.Prepared, &x.AlwaysPrepared, &x.Notes, &x.TimesCast, &x.LastCast); err != nil {
				return err
			}
			c.Spells = append(c.Spells, x)
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.SpellSlots = map[int]int{}
	err = each(ctx, db, `SELECT level, used FROM character_spell_slots WHERE character_id = ?`, id,
		func(r *sql.Rows) error {
			var lvl, used int
			if err := r.Scan(&lvl, &used); err != nil {
				return err
			}
			c.SpellSlots[lvl] = used
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.HitDiceUsed = map[int]int{}
	err = each(ctx, db, `SELECT die, used FROM character_hit_dice WHERE character_id = ?`, id,
		func(r *sql.Rows) error {
			var die, used int
			if err := r.Scan(&die, &used); err != nil {
				return err
			}
			c.HitDiceUsed[die] = used
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.Resources = []Resource{}
	err = each(ctx, db, `SELECT name, coalesce(max, 0), coalesce(used, 0), coalesce(reset, 'long')
		FROM character_resources WHERE character_id = ? ORDER BY position`, id,
		func(r *sql.Rows) error {
			var x Resource
			if err := r.Scan(&x.Name, &x.Max, &x.Used, &x.Reset); err != nil {
				return err
			}
			c.Resources = append(c.Resources, x)
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.Features = []Feature{}
	err = each(ctx, db, `SELECT name, coalesce(source, ''), coalesce(text, '')
		FROM character_features WHERE character_id = ? ORDER BY position`, id,
		func(r *sql.Rows) error {
			var x Feature
			if err := r.Scan(&x.Name, &x.Source, &x.Text); err != nil {
				return err
			}
			c.Features = append(c.Features, x)
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.AbilityOrigins = map[string]AbilityOrigin{}
	err = each(ctx, db, `SELECT ability, coalesce(base, 0), coalesce(background, 0) FROM character_ability_origins WHERE character_id = ?`, id,
		func(r *sql.Rows) error {
			var a string
			var x AbilityOrigin
			if err := r.Scan(&a, &x.Base, &x.Background); err != nil {
				return err
			}
			c.AbilityOrigins[a] = x
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.Casts = []Cast{}
	err = each(ctx, db, `SELECT spell, coalesce(slot_level, -1), coalesce(resource, ''), coalesce(round, 0)
		FROM character_casts WHERE character_id = ? ORDER BY position`, id,
		func(r *sql.Rows) error {
			var x Cast
			if err := r.Scan(&x.Spell, &x.SlotLevel, &x.Resource, &x.Round); err != nil {
				return err
			}
			c.Casts = append(c.Casts, x)
			return nil
		})
	if err != nil {
		return nil, err
	}

	c.Effects = []Effect{}
	err = each(ctx, db, `SELECT name, coalesce(rounds_left, 0), coalesce(target, ''), coalesce(who, '') FROM character_effects WHERE character_id = ? ORDER BY name`, id,
		func(r *sql.Rows) error {
			var x Effect
			if err := r.Scan(&x.Name, &x.RoundsLeft, &x.Target, &x.Who); err != nil {
				return err
			}
			c.Effects = append(c.Effects, x)
			return nil
		})
	if err != nil {
		return nil, err
	}
	return c, nil
}

func each(ctx context.Context, db *sql.DB, q string, id int64, fn func(*sql.Rows) error) error {
	rows, err := db.QueryContext(ctx, q, id)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err := fn(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}

// Save writes the whole character in one transaction: the characters row is
// updated in place and every child table is replaced.
func Save(ctx context.Context, db *sql.DB, c *Character) error {
	if strings.TrimSpace(c.Name) == "" {
		return errors.New("name is required")
	}
	if err := checkPortrait(c.Portrait); err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	set := make([]string, len(scalarCols))
	for i, col := range scalarCols {
		set[i] = col + " = ?"
	}
	args := append(c.scalarVals(), localNow(), c.ID)
	res, err := tx.ExecContext(ctx,
		"UPDATE characters SET "+strings.Join(set, ", ")+", updated_at = ? WHERE id = ? AND deleted_at IS NULL", args...)
	if err != nil {
		return fmt.Errorf("update character: %w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		if deletedAt(ctx, tx, c.ID) != "" {
			return ErrDeleted
		}
		return ErrNotFound
	}
	if err := deleteChildren(ctx, tx, c.ID); err != nil {
		return err
	}

	ins := func(q string, args ...any) error {
		_, err := tx.ExecContext(ctx, q, append([]any{c.ID}, args...)...)
		return err
	}
	for i, x := range c.Classes {
		if x.Class == "" {
			continue
		}
		if err := ins(`INSERT INTO character_classes VALUES (?, ?, ?, ?, ?)`, i, x.Class, nullStr(x.Subclass), max(x.Level, 1)); err != nil {
			return err
		}
	}
	for _, a := range c.Saves {
		if err := ins(`INSERT INTO character_saves VALUES (?, ?)`, a); err != nil {
			return err
		}
	}
	for i, x := range c.MoneyLog {
		if err := ins(`INSERT INTO character_money_log (character_id, position, logged_at, kind, text, cp, journal_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			i, x.At, x.Kind, x.Text, x.CP, x.Journal); err != nil {
			return err
		}
	}
	for i, x := range c.Journal {
		if err := ins(`INSERT INTO character_journal (character_id, position, entry_id, session_date, title, text, xp) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			i, x.ID, x.Date, x.Title, x.Text, x.XP); err != nil {
			return err
		}
	}
	seen := map[string]bool{}
	for _, x := range c.Conditions {
		if x == "" || seen[x] {
			continue
		}
		seen[x] = true
		if err := ins(`INSERT INTO character_conditions VALUES (?, ?)`, x); err != nil {
			return err
		}
	}
	for _, x := range c.Skills {
		if err := ins(`INSERT INTO character_skills VALUES (?, ?, ?)`, x.Skill, x.Expertise); err != nil {
			return err
		}
	}
	for _, x := range c.Proficiencies {
		if strings.TrimSpace(x.Name) == "" {
			continue
		}
		if err := ins(`INSERT INTO character_proficiencies VALUES (?, ?, ?)`, x.Kind, strings.TrimSpace(x.Name)); err != nil {
			return err
		}
	}
	for i, x := range c.Items {
		if strings.TrimSpace(x.Name) == "" {
			continue
		}
		var w any
		if x.Weight != nil {
			w = *x.Weight
		}
		if err := ins(`INSERT INTO character_items VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			i, strings.TrimSpace(x.Name), x.Quantity, w, x.Equipped, x.Attuned, x.Notes); err != nil {
			return err
		}
	}
	for i, x := range c.Spells {
		if strings.TrimSpace(x.Name) == "" {
			continue
		}
		if err := ins(`INSERT INTO character_spells (character_id, position, name, class, prepared, notes, always_prepared, times_cast, last_cast)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, i, strings.TrimSpace(x.Name), nullStr(x.Class), x.Prepared, x.Notes, x.AlwaysPrepared, x.TimesCast, x.LastCast); err != nil {
			return err
		}
	}
	for lvl, used := range c.SpellSlots {
		if used <= 0 {
			continue
		}
		if err := ins(`INSERT INTO character_spell_slots VALUES (?, ?, ?)`, lvl, used); err != nil {
			return err
		}
	}
	for die, used := range c.HitDiceUsed {
		if used <= 0 {
			continue
		}
		if err := ins(`INSERT INTO character_hit_dice VALUES (?, ?, ?)`, die, used); err != nil {
			return err
		}
	}
	for i, x := range c.Resources {
		if strings.TrimSpace(x.Name) == "" {
			continue
		}
		if err := ins(`INSERT INTO character_resources VALUES (?, ?, ?, ?, ?, ?)`,
			i, strings.TrimSpace(x.Name), x.Max, x.Used, x.Reset); err != nil {
			return err
		}
	}
	for i, x := range c.Features {
		if strings.TrimSpace(x.Name) == "" {
			continue
		}
		if err := ins(`INSERT INTO character_features VALUES (?, ?, ?, ?, ?)`,
			i, strings.TrimSpace(x.Name), x.Source, x.Text); err != nil {
			return err
		}
	}
	for a, x := range c.AbilityOrigins {
		if x.Base <= 0 {
			continue
		}
		if err := ins(`INSERT INTO character_ability_origins VALUES (?, ?, ?, ?)`, a, x.Base, x.Background); err != nil {
			return err
		}
	}
	for i, x := range c.Casts {
		if strings.TrimSpace(x.Spell) == "" {
			continue
		}
		if err := ins(`INSERT INTO character_casts VALUES (?, ?, ?, ?, ?, ?)`,
			i, strings.TrimSpace(x.Spell), x.SlotLevel, nullStr(x.Resource), x.Round); err != nil {
			return err
		}
	}
	for _, x := range c.Effects {
		if strings.TrimSpace(x.Name) == "" {
			continue
		}
		if err := ins(`INSERT INTO character_effects (character_id, name, rounds_left, target, who) VALUES (?, ?, ?, ?, ?)`,
			strings.TrimSpace(x.Name), max(x.RoundsLeft, 0), nullStr(x.Target), nullStr(strings.TrimSpace(x.Who))); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// MaxPortrait is the largest portrait accepted, as a data: URL. The sheet
// downscales images to about 100-200 KB before saving.
const MaxPortrait = 2 << 20

var portraitTypes = []string{"image/jpeg", "image/png", "image/webp", "image/gif"}

func checkPortrait(p string) error {
	if p == "" {
		return nil
	}
	if len(p) > MaxPortrait {
		return fmt.Errorf("portrait is too large (%d KB; at most %d KB)", len(p)/1024, MaxPortrait/1024)
	}
	for _, t := range portraitTypes {
		if strings.HasPrefix(p, "data:"+t+";base64,") {
			return nil
		}
	}
	return errors.New("portrait must be a base64 data: URL of a JPEG, PNG, WebP or GIF image")
}

// Portrait returns a character's portrait image and its content type, or
// ErrNotFound if it has none.
func Portrait(ctx context.Context, db *sql.DB, id int64) ([]byte, string, error) {
	var p sql.NullString
	err := db.QueryRowContext(ctx, `SELECT portrait FROM characters WHERE id = ?`, id).Scan(&p)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && p.String == "") {
		return nil, "", ErrNotFound
	}
	if err != nil {
		return nil, "", err
	}
	head, data, ok := strings.Cut(p.String, ",")
	if !ok || !strings.HasSuffix(head, ";base64") {
		return nil, "", errors.New("stored portrait is not a base64 data: URL")
	}
	img, err := base64.StdEncoding.DecodeString(data)
	if err != nil {
		return nil, "", err
	}
	return img, strings.TrimSuffix(strings.TrimPrefix(head, "data:"), ";base64"), nil
}

// localNow is the wall-clock time as a naive timestamp string, so the
// TIMESTAMP columns read back as the time shown on the user's clock.
func localNow() string { return time.Now().Format("2006-01-02 15:04:05.000000") }

// Stamp is when a character was last saved, to the microsecond: it tells
// two saves in the same second apart (UpdatedAt shows only seconds).
func Stamp(ctx context.Context, db *sql.DB, id int64) string {
	var s string
	db.QueryRowContext(ctx, `SELECT coalesce(strftime(updated_at, '%Y-%m-%d %H:%M:%S.%f'), '') FROM characters WHERE id = ?`, id).Scan(&s)
	return s
}

func nullStr(s string) any {
	if s == "" {
		return nil
	}
	return s
}
