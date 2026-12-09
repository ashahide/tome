"""Browser tests for Tome.

The tests build dist/tome.html (scripts/build.js) into a temporary folder and
open sheet files made from it: the page with the test character in
fixtures/paladin.json and the SRD 5.2.1 test data in tests/data/srd-5.2.1.jsonl
filled in. Saving goes to a stand-in for the browser's file picker that
keeps what was written in the page (window.__saves), so tests can read a save
back or open it as a file. Run them with `make test-browser`.

Set $TOME_CHROMIUM to use a particular Chromium, or to "playwright" for
Playwright's own (`playwright install chromium`, as CI does); otherwise
/usr/bin/chromium if it exists, else Playwright's own.
"""

import json
import os
import re
import subprocess
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = Path(__file__).parent / "fixtures" / "paladin.json"
RULES = ROOT / "tests" / "data" / "srd-5.2.1.jsonl"

# Stands in for the File System Access API: "files" are kept in the page, and
# every write is appended to window.__saves.
FAKE_FILES = """
(() => {
  window.__saves = [];
  const handle = (name) => ({
    kind: "file", name,
    queryPermission: async () => "granted",
    requestPermission: async () => "granted",
    createWritable: async () => {
      let text = "";
      return { write: async (t) => { text += t; }, close: async () => { window.__saves.push({ name, text }); } };
    },
    getFile: async () => new File([window.__openText || ""], name, { type: "text/html" }),
  });
  window.__handle = handle;
  window.showSaveFilePicker = async (opts) => handle(opts?.suggestedName || "sheet.html");
  window.showOpenFilePicker = async () => [handle(window.__openName || "opened.html")];
})();
"""


def embed(page, ident, value):
    """Put a JSON value into one of the page's <script type="application/json"> blocks."""
    body = json.dumps(value).replace("<", "\\u003c")
    out, n = re.subn(rf'(<script id="{ident}" type="application/json">).*?(</script>)',
                     lambda m: m.group(1) + body + m.group(2), page, count=1, flags=re.S)
    assert n == 1, ident
    return out


def page_data(page_text, ident):
    """A JSON block of a saved page."""
    m = re.search(rf'<script id="{ident}" type="application/json">(.*?)</script>', page_text, re.S)
    return json.loads(m.group(1))


@pytest.fixture(scope="session")
def blank(tmp_path_factory):
    """dist/tome.html, built fresh: the page with no character in it."""
    out = tmp_path_factory.mktemp("dist") / "tome.html"
    subprocess.run(["node", "scripts/build.js", str(out)], cwd=ROOT, check=True, capture_output=True)
    return out


@pytest.fixture(scope="session")
def rules_data():
    """The SRD test data as a sheet keeps it, loaded and checked by rules.js."""
    script = "const R = require('./web/static/rules.js'); const fs = require('fs');" \
             f"process.stdout.write(JSON.stringify(R.load([{{name: 'srd-5.2.1.jsonl', data: fs.readFileSync({json.dumps(str(RULES))})}}])))"
    return json.loads(subprocess.run(["node", "-e", script], cwd=ROOT, check=True, capture_output=True, text=True).stdout)


class Tome:
    """The test character's sheet file, and what saving it wrote."""

    def __init__(self, path):
        self.path = Path(path)

    def url(self, page_name=""):
        return self.path.as_uri() + (f"#{page_name}" if page_name else "")

    @staticmethod
    def saves(page):
        return page.evaluate("window.__saves")

    def saved(self, page):
        """The page as last saved."""
        saves = self.saves(page)
        assert saves, "nothing was saved"
        return saves[-1]["text"]

    def character(self, page):
        """The character as last saved."""
        return page_data(self.saved(page), "character-data")

    def versions(self, page):
        """The history as last saved, newest first."""
        return page_data(self.saved(page), "history-data")["versions"]


@pytest.fixture
def tome(blank, rules_data, tmp_path):
    char = json.loads(FIXTURE.read_text())
    char["id"] = "test-paladin"
    page = blank.read_text()
    page = embed(page, "character-data", char)
    page = embed(page, "rules-data", rules_data)
    path = tmp_path / "test-paladin.html"
    path.write_text(page)
    return Tome(path)


@pytest.fixture(scope="session")
def browser():
    exe = os.environ.get("TOME_CHROMIUM") or ("/usr/bin/chromium" if Path("/usr/bin/chromium").exists() else None)
    if exe == "playwright":
        exe = None
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
        yield b
        b.close()


class Errors(list):
    """Page errors, console errors and network requests seen during a test."""

    def watch(self, page, name=""):
        tag = f"{name}: " if name else ""
        page.on("pageerror", lambda e: self.append(f"{tag}{e}\n{(e.stack or '')[:600]}"))
        page.on("console", lambda m: m.type == "error" and self.append(f"{tag}console: {m.text}"))
        # Tome never goes online.
        page.on("request", lambda r: r.url.startswith(("http:", "https:")) and self.append(f"{tag}network: {r.url}"))
        return page


@pytest.fixture
def errors():
    errs = Errors()
    yield errs
    assert not errs, "errors in the page:\n" + "\n".join(errs)


@pytest.fixture
def context(browser):
    ctx = browser.new_context(viewport={"width": 1600, "height": 1000}, accept_downloads=True)
    ctx.add_init_script(FAKE_FILES)
    yield ctx
    ctx.close()


@pytest.fixture
def page(context, errors):
    return errors.watch(context.new_page())


def open_sheet(page, url, ready="true"):
    """Open a sheet file, with saves going to a stand-in file."""
    page.goto(url)
    page.wait_for_function(f"() => typeof state === 'object' && state && !document.querySelector('.layout').hidden && ({ready})")
    page.evaluate("fileHandle = window.__handle('test-paladin.html')")
    return page


@pytest.fixture
def sheet(page, tome):
    """Open the test character's sheet: sheet("combat")."""
    return lambda name="": open_sheet(page, tome.url(name), ready="document.querySelector('#features-auto details')")


# Helpers shared by the tests.

def text(page, selector):
    """The element's text on one line."""
    return " | ".join(x.strip() for x in page.inner_text(selector).splitlines() if x.strip())


def tip(page, selector):
    """Hover an element and return its tooltip text."""
    page.mouse.move(0, 0)
    page.wait_for_timeout(150)
    page.hover(selector)
    page.wait_for_selector("#tip:not([hidden])", timeout=3000)
    return text(page, "#tip")


def settled(page):
    """Wait until the sheet has nothing unsaved and no save in flight."""
    page.wait_for_timeout(100)
    page.wait_for_function("() => !dirty && !saving", timeout=8000)


def js(page, expr):
    return page.evaluate(expr)


def effect(page, name):
    return page.locator(f".effect-block:has(.effect-name:text-is('{name}'))")


def act_row(page, name):
    return page.locator(f"#actions .act-row:has(.act-name :text-is('{name}'))")


MISSING_TIPS = """sel => [...document.querySelectorAll(sel + ' button, ' + sel + ' input, ' + sel + ' select')]
  .filter(e => e.offsetParent && !e.closest('.has-tip,[data-help]') && !e.matches('.cast-opt'))
  .map(e => e.outerHTML.slice(0, 100))"""
