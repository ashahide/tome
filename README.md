# Tome

> [!IMPORTANT]
> **Tome is a free, non-commercial fan tool for personal use, not affiliated with, endorsed, sponsored or approved by Wizards of the Coast LLC.** It contains no game rules: it reads them from data files you provide, under those files' own licenses. Any views in it are my own, not those of any employer or organization. Details: [LEGAL.md](LEGAL.md).

A 5E-compatible character sheet that does the bookkeeping for you, in **one HTML file**. Open it in a browser, choose your rules data, make a character and save: the file you save holds the character, its rules data and its history. No server, no install, no account, and nothing leaves your computer.

- **Every number explained:** hover or tap any value for its calculation and the rule behind it.
- **Combat:** HP, conditions, concentration, active effects, spell slots, roll odds, and rests that know your class.
- **Ask:** answers and what-ifs in plain words, from the sheet's own numbers ("AC with Shield of Faith?"). No language model.
- **Between sessions:** spell preparation, buying and selling with change, a money log and a session journal.
- **Safe and portable:** undo, saved versions kept in the file, dark mode and a phone layout.

**Status:** an ongoing personal project, used every week at the table. Screenshots and the full guide are in the **[wiki](https://github.com/ashahide/tome/wiki)**.

## Quick start

1. Download `tome.html` from the [latest release](https://github.com/ashahide/tome/releases/latest), or build it with `node scripts/build.js`.
2. Open it, choose rules data (to try it, [`tests/data/srd-5.2.1.jsonl`](tests/data/srd-5.2.1.jsonl)), type a name and press **Create**.
3. Press **Save**. That file is your character: open it next time.

Open sheets other people send you with **Open a sheet file…** in your own Tome, not directly. More in [Getting started](https://github.com/ashahide/tome/wiki/Getting-started) and [Files and history](https://github.com/ashahide/tome/wiki/Files-and-history).

## Rules data

Tome reads rules from `.jsonl` or `.json` files in its [data format](docs/data-format.md), and checks every file before using it. Each file names its own license and attribution, which sheets show. See [Rules data](https://github.com/ashahide/tome/wiki/Rules-data).

## Development

```sh
make build    # dist/tome.html (Node, no dependencies)
make test     # unit tests, then browser tests (needs uv and Chromium)
make lint
```

See [Development](https://github.com/ashahide/tome/wiki/Development) for the layout and tests, and [CONTRIBUTING.md](CONTRIBUTING.md) for branches and checks.

## License

Tome's code is under the [MIT License](LICENSE). It covers the code only: rules data is under whatever license its file states.

The test data in `tests/data/` includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd, licensed under the Creative Commons Attribution 4.0 International License (https://creativecommons.org/licenses/by/4.0/legalcode). See [LEGAL.md](LEGAL.md).
