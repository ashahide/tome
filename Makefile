# make test           Go tests, the JS unit tests (node), then the browser tests
# make test-browser   the browser tests (Playwright); needs uv and Chromium.
#                     They load tests/data/srd-5.2.1.jsonl into their own
#                     databases; yours is never touched.
# make test-browser ARGS="-k history"   pass pytest arguments

.PHONY: build test test-go test-js test-browser vet

build:
	go build -o tome .

vet:
	go vet ./...

test-go: vet
	go test ./...

test-browser:
	uv run -q --with pytest --with playwright pytest tests/browser -q $(ARGS)

test-js:
	node --test tests/js/*.test.js

test: test-go test-js test-browser
