"""Browser tests for the Tome sheet.

Each test gets its own server on a fresh copy of a template database: the
SRD 5.2.1 test data in tests/data/srd-5.2.1.jsonl, loaded with `tome import`,
and the test character in fixtures/paladin.json. Your own database is never
touched. Run them with `make test-browser`.

Set $TOME_CHROMIUM to use a particular Chromium; otherwise /usr/bin/chromium
if it exists, else Playwright's own (`playwright install chromium`).
"""

import json
import os
import shutil
import signal
import socket
import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = Path(__file__).parent / "fixtures" / "paladin.json"
RULES = ROOT / "tests" / "data" / "srd-5.2.1.jsonl"


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Tome:
    """A tome server running on its own database and library folder."""

    def __init__(self, binary, db, lib):
        self.db, self.lib = Path(db), Path(lib)
        self.port = free_port()
        self.base = f"http://127.0.0.1:{self.port}"
        self.log = self.db.with_suffix(".log")
        self.char_id = None
        self.proc = subprocess.Popen(
            [str(binary), "-db", str(db), "-library", str(lib), "-backups", "0", "serve", "-addr", f"127.0.0.1:{self.port}"],
            stdout=open(self.log, "w"), stderr=subprocess.STDOUT, cwd=ROOT)
        for _ in range(100):
            try:
                urllib.request.urlopen(self.base + "/", timeout=1)
                return
            except OSError:
                if self.proc.poll() is not None:
                    break
                time.sleep(0.1)
        raise RuntimeError(f"tome didn't start:\n{self.log.read_text()}")

    def stop(self):
        # SIGINT shuts down cleanly, so DuckDB checkpoints the database.
        self.proc.send_signal(signal.SIGINT)
        try:
            self.proc.wait(10)
        except subprocess.TimeoutExpired:
            self.proc.kill()

    def api(self, method, path, body=None, form=None):
        data, headers = None, {}
        if body is not None:
            data, headers = json.dumps(body).encode(), {"Content-Type": "application/json"}
        elif form is not None:
            data, headers = urllib.parse.urlencode(form).encode(), {"Content-Type": "application/x-www-form-urlencoded"}
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=headers)
        with urllib.request.urlopen(req, timeout=10) as res:
            text = res.read().decode()
            return json.loads(text) if text and res.headers.get("Content-Type", "").startswith("application/json") else text

    def character(self):
        return self.api("GET", f"/api/characters/{self.char_id}")

    def sheet(self, page_name=""):
        return f"{self.base}/c/{self.char_id}" + (f"#{page_name}" if page_name else "")

    def library_file(self):
        """Save the character once through the API, so its library file exists; return the path."""
        self.api("PUT", f"/api/characters/{self.char_id}", body=self.character())
        files = list(self.lib.glob("*.html"))
        assert len(files) == 1, files
        return files[0]


@pytest.fixture(scope="session")
def tome_bin(tmp_path_factory):
    out = tmp_path_factory.mktemp("bin") / "tome"
    subprocess.run(["go", "build", "-o", str(out), "."], cwd=ROOT, check=True)
    return out


@pytest.fixture(scope="session")
def template(tome_bin, tmp_path_factory):
    d = tmp_path_factory.mktemp("template")
    db = d / "template.duckdb"
    subprocess.run([str(tome_bin), "-db", str(db), "-backups", "0", "import", str(RULES)],
                   check=True, capture_output=True, cwd=ROOT)
    t = Tome(tome_bin, db, d / "lib")
    try:
        assert t.api("GET", "/api/ref/class-features?c=Paladin:"), "the test data has no Paladin features"
        t.api("POST", "/characters", form={"name": "Test Paladin"})
        (only,) = t.api("GET", "/api/characters")
        char = json.loads(FIXTURE.read_text())
        char["id"] = only["id"]
        t.api("PUT", f"/api/characters/{only['id']}", body=char)
    finally:
        t.stop()
    return db, only["id"]


@pytest.fixture
def tome(template, tome_bin, tmp_path):
    src, char_id = template
    db = tmp_path / "test.duckdb"
    shutil.copy(src, db)
    t = Tome(tome_bin, db, tmp_path / "lib")
    t.char_id = char_id
    yield t
    t.stop()


@pytest.fixture(scope="session")
def browser():
    exe = os.environ.get("TOME_CHROMIUM") or ("/usr/bin/chromium" if Path("/usr/bin/chromium").exists() else None)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
        yield b
        b.close()


class Errors(list):
    """Page errors and console errors seen during a test."""

    def watch(self, page, name=""):
        tag = f"{name}: " if name else ""
        page.on("pageerror", lambda e: self.append(f"{tag}{e}\n{(e.stack or '')[:600]}"))
        page.on("console", lambda m: m.type == "error" and self.append(f"{tag}console: {m.text}"))
        return page


@pytest.fixture
def errors():
    errs = Errors()
    yield errs
    assert not errs, "errors in the page:\n" + "\n".join(errs)


@pytest.fixture
def context(browser):
    ctx = browser.new_context(viewport={"width": 1600, "height": 1000}, accept_downloads=True)
    yield ctx
    ctx.close()


@pytest.fixture
def page(context, errors):
    return errors.watch(context.new_page())


@pytest.fixture
def sheet(page, tome):
    """Open the test character's sheet: sheet("combat")."""
    def open_(name=""):
        page.goto(tome.sheet(name), wait_until="networkidle")
        page.wait_for_function("typeof state === 'object' && document.querySelector('#features-auto details')")
        return page
    return open_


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
    page.wait_for_function("!dirty && !saving", timeout=8000)


def js(page, expr):
    return page.evaluate(expr)


def effect(page, name):
    return page.locator(f".effect-block:has(.effect-name:text-is('{name}'))")


def act_row(page, name):
    return page.locator(f"#actions .act-row:has(.act-name :text-is('{name}'))")


MISSING_TIPS = """sel => [...document.querySelectorAll(sel + ' button, ' + sel + ' input, ' + sel + ' select')]
  .filter(e => e.offsetParent && !e.closest('.has-tip,[data-help]') && !e.matches('.cast-opt'))
  .map(e => e.outerHTML.slice(0, 100))"""
