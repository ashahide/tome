# Rules data

Tome has no rules built in. Spells, classes, items, feats and the rest come from data files in Tome's [format](../data-format.md): one JSON record per line (`.jsonl`), or a JSON array (`.json`).

- **Choosing files:** on the start screen, or later with **Rules data** in the top bar (under **⋯** on a phone). New files replace all of a sheet's rules data. Before they do, Tome lists the character's class, species, background, spells and items that the new files don't define; those stay on the sheet as your own entries.
- **Checks:** every file is checked before it's used, and if any check fails, nothing changes. Each problem names its file and line (or record number in a `.json` file). A sheet's copy is checked again each time it opens.
- **Checking and fixing as you write:** `node scripts/lint-data.js FILE` runs the same checks with a hint for each problem, and `--fix` fixes what it safely can. See [checking data files](../data-format.md#checking-data-files).
- **Licenses and attribution:** a file's license is its own business. Each file starts with a `source` record giving its title, license and the attribution that license requires, which every sheet using it shows in its footer.

## Files to start with

- **SRD 5.2.1:** [`tests/data/srd-5.2.1.jsonl`](../../tests/data/srd-5.2.1.jsonl) is the System Reference Document 5.2.1 (CC-BY-4.0, with its attribution), checked against the official PDF. The tests use it, and you can use it to try Tome. Fuller SRD data is being built in a separate project.
- **Homebrew:** [`examples/homebrew.jsonl`](../../examples/homebrew.jsonl) is a small invented file with a few records of every kind. Choose it alongside other files to add your own content.
- **Your own files:** if you work in the repository, keep them in `rules/`, which git ignores.
