# make build          dist/tome.html: the whole of Tome in one file
# make test           the JS unit tests (node), then the browser tests
# make test-js        the JS unit tests: the data loader, history, fuzzy matching
# make test-browser   the browser tests (Playwright); needs uv and Chromium.
#                     They open sheet files made from the built page with
#                     tests/data/srd-5.2.1.jsonl; nothing of yours is touched.
# make test-browser ARGS="-k history"   pass pytest arguments
# make lint           syntax-check the scripts, lint the tests (ruff, via uv), and run
#                     ESLint if npx is installed (CI always runs it)

.PHONY: build test test-js test-browser lint

build:
	node scripts/build.js

test-js:
	node --test tests/js/*.test.js

test-browser:
	uv run -q --no-project --with-requirements tests/browser/requirements.txt pytest tests/browser -q $(ARGS)

test: test-js test-browser

lint:
	for f in web/static/*.js scripts/*.js tests/js/*.js; do node --check "$$f" || exit 1; done
	uvx ruff check tests/
	@if command -v npx >/dev/null; then npx --yes eslint@10.16.0 .; else echo "npx not found: ESLint runs in CI"; fi
