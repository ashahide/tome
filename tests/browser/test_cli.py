"""The binary compiles sheet files from DuckDB and brings offline edits back, with no server."""

import json
import re
import shutil
import subprocess

import pytest

from test_conflict import DATA, edit_offline


@pytest.fixture
def cli(template, tome_bin, tmp_path):
    src, char_id = template
    db = tmp_path / "tome.duckdb"
    shutil.copy(src, db)
    lib = tmp_path / "Tome"

    def run(*args, backups=0, ok=True):
        r = subprocess.run([str(tome_bin), "-db", str(db), "-library", str(lib), "-backups", str(backups), *args],
                           capture_output=True, text=True, timeout=120)
        if ok:
            assert r.returncode == 0, r.stderr
        return r.stdout + r.stderr

    run.db, run.lib, run.char_id = db, lib, char_id
    return run


def character(path):
    return json.loads(DATA.search(path.read_text()).group(2))


def test_sync_brings_offline_edits_back(cli, tmp_path):
    out = cli()  # sync is the default command
    (path,) = cli.lib.glob("*.html")
    assert "1 sheet(s)" in out and character(path)["current_hp"] == 31

    edit_offline(path, current_hp=12, notes="Saved offline")
    out = cli("sync")
    assert "imported Test Paladin" in out
    copy = tmp_path / "copy.html"
    cli("html", "-o", str(copy), str(cli.char_id))
    assert character(copy)["current_hp"] == 12 and character(copy)["notes"] == "Saved offline"


def test_html_never_loses_unsynced_edits(cli):
    cli()
    (path,) = cli.lib.glob("*.html")
    edit_offline(path, current_hp=7)
    cli("html", "test pal")  # by the start of the name, any case
    assert character(path)["current_hp"] == 7  # imported first, then rewritten


def test_new_list_and_names(cli, page, errors):
    out = cli("new", "Zed the Bold")
    zed = cli.lib / "zed-the-bold.html"
    assert zed.exists() and "created Zed the Bold" in out
    listing = cli("list")
    assert re.search(r"Zed the Bold .*zed-the-bold\.html", listing) and "Test Paladin" in listing
    out = cli("html", "nobody", ok=False)
    assert "no character called" in out
    cli("new", "Zed the Small")
    assert "could be" in cli("html", "zed", ok=False)
    page.goto(zed.as_uri())  # the new file opens with no errors
    page.wait_for_function("typeof state === 'object'")
    assert page.evaluate("state.name") == "Zed the Bold"


def test_commands_back_up_first(cli):
    cli("sync", backups=3)
    assert len(list((cli.db.parent / "backups").glob("tome-*.duckdb"))) == 1
    cli("list", backups=3)  # read-only: no backup
    assert len(list((cli.db.parent / "backups").glob("tome-*.duckdb"))) == 1
