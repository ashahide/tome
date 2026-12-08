// Command tome keeps 5E-compatible character sheets in a DuckDB database
// and compiles each one into a standalone HTML file. Rules come from data
// files the user provides (docs/data-format.md).
//
//	tome import   load rules data files into ref.*
//	tome          sync the library: import file edits, rebuild the files
//	tome html     write one character's file
//	tome serve    serve the sheets in the browser (optional)
package main

import (
	"context"
	"database/sql"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	_ "github.com/duckdb/duckdb-go/v2"

	"github.com/ashahide/tome/internal/ref"
	"github.com/ashahide/tome/internal/server"
	"github.com/ashahide/tome/internal/store"
)

func usage() {
	fmt.Fprint(os.Stderr, `usage: tome [-db file] <command> [flags]

commands:
  sync     bring sheet files saved offline back into the database, then rewrite
           every file with the current sheet and rules (default)
  html     the same for one character: html [-o file] <id or name>
  new      create a character and write its sheet file: new "Name"
  list     the characters, their ids and files
  import   load rules data files (.json or .jsonl, docs/data-format.md),
           replacing the rules reference: import rules.jsonl [more.jsonl ...]
  serve    serve the character sheets in the browser (optional)

`)
	flag.PrintDefaults()
}

func main() {
	log.SetFlags(log.Ltime)
	dbPath := flag.String("db", "tome.duckdb", "DuckDB database file")
	libDir := flag.String("library", server.DefaultLibrary(), "folder of standalone sheets kept in sync with the database (\"\" to turn off)")
	keep := flag.Int("backups", 10, "copies of the database kept in a backups folder next to it, made before any command that changes it (0: none)")
	flag.Usage = usage
	flag.Parse()

	cmd, args := "sync", flag.Args()
	if len(args) > 0 {
		cmd, args = args[0], args[1:]
	}

	// Back up before opening: DuckDB holds the file while it's open.
	if *keep > 0 && cmd != "list" {
		dir := filepath.Join(filepath.Dir(*dbPath), "backups")
		if path, err := store.Backup(*dbPath, dir, *keep); err != nil {
			log.Printf("backup: %v", err)
		} else if path != "" {
			log.Printf("backup: %s", path)
		}
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	db, err := sql.Open("duckdb", *dbPath)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	if err := store.Migrate(ctx, db); err != nil {
		log.Fatalf("migrate: %v", err)
	}

	switch cmd {
	case "import":
		if len(args) == 0 {
			log.Fatal("usage: tome import <file.jsonl or file.json> [more files ...]")
		}
		files, err := ref.ReadFiles(args)
		if err != nil {
			log.Fatal(err)
		}
		rep, err := ref.Load(ctx, db, files)
		if err != nil {
			log.Fatal(err)
		}
		printImport(rep, *dbPath)

	case "serve":
		fs := flag.NewFlagSet("serve", flag.ExitOnError)
		addr := fs.String("addr", "127.0.0.1:8080", "listen address")
		fs.Parse(args)
		app := server.New(db)
		purge(ctx, db)
		if *libDir != "" {
			app.SetLibrary(*libDir)
			if err := app.SyncLibrary(ctx); err != nil {
				log.Printf("library: %v", err)
			}
		}
		srv := &http.Server{Addr: *addr, Handler: app.Handler()}
		go func() {
			<-ctx.Done()
			shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			srv.Shutdown(shutdown)
		}()
		log.Printf("tome: http://%s  (database %s)", *addr, *dbPath)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatal(err)
		}

	case "sync":
		if *libDir == "" {
			log.Fatal("sync needs a library folder (-library dir)")
		}
		purge(ctx, db)
		app := server.New(db)
		app.SetLibrary(*libDir)
		if err := app.SyncLibrary(ctx); err != nil {
			log.Fatal(err)
		}

	case "html":
		fs := flag.NewFlagSet("html", flag.ExitOnError)
		out := fs.String("o", "", "also write a copy to this file")
		fs.Parse(args)
		if fs.NArg() != 1 {
			log.Fatal("usage: tome html [-o file] <id or name>")
		}
		app := server.New(db)
		if *libDir != "" {
			app.SetLibrary(*libDir)
			app.ImportNewer(ctx) // offline saves first, so the rewrite can't lose them
		}
		c, err := findCharacter(ctx, db, fs.Arg(0))
		if err != nil {
			log.Fatal(err)
		}
		if *libDir != "" {
			path, err := app.WriteSheetFile(ctx, c)
			if err != nil {
				log.Fatal(err)
			}
			log.Printf("wrote %s", path)
		}
		if *out != "" || *libDir == "" {
			if *out == "" {
				*out = filepath.Join("exports", server.SheetFilename(c.Name))
			}
			page, err := app.RenderSheet(ctx, c, true)
			if err != nil {
				log.Fatal(err)
			}
			if err := os.MkdirAll(filepath.Dir(*out), 0o755); err != nil {
				log.Fatal(err)
			}
			if err := os.WriteFile(*out, page, 0o644); err != nil {
				log.Fatal(err)
			}
			log.Printf("wrote %s (%d KB)", *out, len(page)/1024)
		}

	case "new":
		if len(args) != 1 || strings.TrimSpace(args[0]) == "" {
			log.Fatal(`usage: tome new "Name"`)
		}
		id, err := store.Create(ctx, db, strings.TrimSpace(args[0]))
		if err != nil {
			log.Fatal(err)
		}
		c, err := store.Load(ctx, db, id)
		if err != nil {
			log.Fatal(err)
		}
		app := server.New(db)
		dir := *libDir
		if dir == "" {
			dir = "exports"
		}
		app.SetLibrary(dir)
		path, err := app.WriteSheetFile(ctx, c)
		if err != nil {
			log.Fatal(err)
		}
		log.Printf("created %s (id %d): %s", c.Name, id, path)

	case "list":
		list, err := store.List(ctx, db)
		if err != nil {
			log.Fatal(err)
		}
		for _, c := range list {
			file := ""
			if *libDir != "" {
				if p := filepath.Join(*libDir, server.SheetFilename(c.Name)); fileExists(p) {
					file = p
				}
			}
			fmt.Printf("%3d  %-24s %-28s %s\n", c.ID, c.Name, strings.TrimSpace(c.Species+" "+c.Classes), file)
		}
		if gone, _ := store.Deleted(ctx, db); len(gone) > 0 {
			fmt.Printf("\nRecently deleted: %d (restore them with tome serve, on the character list)\n", len(gone))
		}

	default:
		usage()
		os.Exit(2)
	}
}

// purge removes characters deleted over PurgeAfterDays ago.
func purge(ctx context.Context, db *sql.DB) {
	if gone, err := store.PurgeDeleted(ctx, db, time.Now().AddDate(0, 0, -server.PurgeAfterDays)); err != nil {
		log.Printf("purge: %v", err)
	} else if len(gone) > 0 {
		log.Printf("removed for good (deleted over %d days ago): %s", server.PurgeAfterDays, strings.Join(gone, ", "))
	}
}

// findCharacter finds a character by id, by name (any case), or by the
// start of a name if only one matches.
func findCharacter(ctx context.Context, db *sql.DB, arg string) (*store.Character, error) {
	if id, err := strconv.ParseInt(arg, 10, 64); err == nil {
		return store.Load(ctx, db, id)
	}
	list, err := store.List(ctx, db)
	if err != nil {
		return nil, err
	}
	var prefix []store.Summary
	for _, c := range list {
		if strings.EqualFold(c.Name, arg) {
			return store.Load(ctx, db, c.ID)
		}
		if strings.HasPrefix(strings.ToLower(c.Name), strings.ToLower(arg)) {
			prefix = append(prefix, c)
		}
	}
	switch len(prefix) {
	case 1:
		return store.Load(ctx, db, prefix[0].ID)
	case 0:
		return nil, fmt.Errorf("no character called %q (tome list shows them)", arg)
	}
	names := make([]string, len(prefix))
	for i, c := range prefix {
		names[i] = c.Name
	}
	return nil, fmt.Errorf("%q could be %s: use more of the name, or the id", arg, strings.Join(names, ", "))
}

func fileExists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// printImport tells the user what an import loaded, the attribution its
// sources require, and which character entries it doesn't cover.
func printImport(rep *ref.Report, dbPath string) {
	kinds := make([]string, 0, len(rep.Counts))
	for k := range rep.Counts {
		kinds = append(kinds, k)
	}
	sort.Strings(kinds)
	for _, k := range kinds {
		fmt.Printf("  %-17s %5d\n", k, rep.Counts[k])
	}
	for _, s := range rep.Sources {
		fmt.Printf("source: %s (%s), %d records from %s\n", s.Title, s.License, s.Records, s.File)
		if s.Attribution != "" {
			fmt.Printf("  %s\n", s.Attribution)
		}
	}
	whats := make([]string, 0, len(rep.Missing))
	for w := range rep.Missing {
		whats = append(whats, w)
	}
	sort.Strings(whats)
	for _, w := range whats {
		fmt.Printf("not in the new data (kept on the sheets as the player's own): %s: %s\n", w, strings.Join(rep.Missing[w], ", "))
	}
	fmt.Printf("rules reference written to %s\n", dbPath)
}
