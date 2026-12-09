# Contributing

Tome is a personal project, but changes are welcome. Please read [LEGAL.md](LEGAL.md) first: what may and may not go into this repository matters as much as the code.

## Branches

| Branch | What it is | How changes get in |
|---|---|---|
| `main` | Released. Every push publishes the wiki; a `v*` tag publishes `tome.html` as a release. | Pull requests from `develop` only. |
| `develop` | The next release. | Pull requests from feature branches. |
| anything else | Your work. | Push it and open a pull request into `develop`. |

Nobody pushes to `main` or `develop` directly: both take changes only through pull requests, and can't be force-pushed or deleted. Repository admins can bypass these rules when they must, for example to merge a pull request that's waiting on a review.

## Checks

GitHub Actions runs these on every pull request (`.github/workflows/ci.yml`). A pull request can merge only when the checks its target branch requires have passed.

| Check | What it does | Required into |
|---|---|---|
| `lint` | `node --check` on every script, ESLint (`eslint.config.js`), ruff on the browser tests (`ruff.toml`) | `develop`, `main` |
| `unit tests` | `node --test tests/js/*.test.js`: the data loader against every rule of the data format, history, fuzzy matching; then the build | `develop`, `main` |
| `security` | zizmor audits the workflows; pip-audit checks the browser tests' pinned packages for known vulnerabilities | `develop`, `main` |
| `browser tests` | the whole sheet in Chromium (Playwright), on the built `tome.html` | `main` |
| `wiki build` | builds the wiki from the docs (`scripts/wiki.js`), checking every link | `main` |
| `source branch` | a pull request into `main` comes from this repository's `develop` | `main` |
| `codeql`, `dependency review` | GitHub code scanning and dependency review; they run once the repository is public | — |

Dependabot (`.github/dependabot.yml`) opens pull requests into `develop` to keep the pinned actions and test packages current.

## Before you push

```sh
make lint            # ESLint too, if npx is installed (CI always runs it)
make test            # unit tests, then the browser tests
make build           # dist/tome.html
```

Linting and the browser tests need [uv](https://docs.astral.sh/uv/); the browser tests also need Chromium. See [Development](docs/wiki/Development.md).

## What goes in the repository

- **No rules content beyond the SRD.** Tome contains no rules data. The only rules text in the repository is the SRD 5.2.1 test data in `tests/data/` (CC-BY-4.0, with its attribution). Don't add names, text or examples from any other book, even in tests, comments or commit messages. Use invented names ("Starfall Chant", "Mira Thornfield") for examples that aren't in the SRD.
- **No campaign settings.** No setting-specific names (deities, places, characters) anywhere.
- **No personal data.** Keep your own rules files in `rules/` and your sheets out of the repository; both are ignored.
- **Commit with your GitHub no-reply address** (Settings → Emails → "Keep my email addresses private") so your email isn't published in the history.

## Writing

- User-facing text is plain and specific: say what happens, not what the code does.
- Every control and value on the sheet has a tooltip (`data-help`); the browser tests check this.
