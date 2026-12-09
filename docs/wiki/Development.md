# Development

## Layout

```
web/tome.html            the page: the sheet and the start screen
web/static/              sheet.js and sheet.css, rules.js (reading and checking data
                         files), history.js (saved versions), fuzzy.js, ask.js, whatif.js
scripts/build.js         inlines everything into dist/tome.html (Node, no dependencies)
scripts/wiki.js          builds this wiki from docs/wiki/ and the repository's docs
docs/data-format.md      the rules data format
docs/wiki/               this wiki's pages and images
examples/                an invented example data file
tests/js/                unit tests (node --test): the data loader, history, fuzzy matching
tests/browser/           browser tests (pytest + Playwright) and their test character
tests/data/              SRD 5.2.1 rules data for the tests
.github/                 CI, the wiki and releases; the pull request template
```

## Building and testing

```sh
make build           # dist/tome.html
make test            # the unit tests (node), then the browser tests
make test-browser ARGS="-k history"
make lint            # node --check, ruff (needs uv), and ESLint when npx is installed
```

- **Unit tests** check the data loader against every rule of the [data format](../data-format.md), the history and fuzzy matching.
- **Browser tests** drive the built `tome.html` in Chromium, with the test character in `tests/browser/fixtures/paladin.json` and the [SRD test data](../../tests/data/README.md). Saving goes to a stand-in for the file picker; nothing of yours is touched.
- **Requirements:** [uv](https://docs.astral.sh/uv/) and Chromium. `/usr/bin/chromium` is used if it exists; set `TOME_CHROMIUM` to the path of another. For Playwright's own, run `uv run --no-project --with-requirements tests/browser/requirements.txt playwright install chromium` and set `TOME_CHROMIUM=playwright`.
- **Coverage:** tooltips on every control and value; combat, casting and concentration; conditions; roll odds; rests; undo and history; Ask (each answer equals the sheet's number, and what-ifs never change the sheet); the start screen, rules data checks, saving and opening files; Settings; the phone layout, including with wide fonts; search.

## Pull requests

See [Contributing](../../CONTRIBUTING.md) for the branches, the checks each requires, and what may go into the repository.
