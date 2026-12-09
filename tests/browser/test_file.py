"""The page as a program: the start screen, rules data, and sheet files that
save into themselves and open again with their history."""

import json
from pathlib import Path

from conftest import ROOT, RULES, embed, open_sheet, page_data, settled, text

HOMEBREW = ROOT / "examples" / "homebrew.jsonl"


def reopen(context, errors, tmp_path, saved_text, name="reopened.html"):
    """Write a saved page to disk and open it in a new tab."""
    path = tmp_path / name
    path.write_text(saved_text)
    return open_sheet(errors.watch(context.new_page(), name), path.as_uri())


def test_new_character_from_the_start_screen(page, context, errors, blank, tmp_path):
    page.goto(blank.as_uri())
    assert page.is_visible("#start") and page.is_hidden(".layout") and page.is_hidden("#ask-fab")
    page.set_input_files("#start-rules", str(RULES))
    page.wait_for_selector("#start-rules-status .rules-sources")
    assert "SRD 5.2.1" in text(page, "#start-rules-status")
    page.fill("#start-name", "Mira Thornfield")
    page.press("#start-name", "Enter")
    page.wait_for_selector(".layout:not([hidden])")
    assert page.title() == "Mira Thornfield — Tome"
    assert "System Reference Document 5.2.1" in text(page, "#attribution")
    page.select_option("#classes select >> nth=0", "Wizard") if page.locator("#classes select").count() else None

    page.click("#btn-save")
    settled(page)
    (save,) = page.evaluate("window.__saves")
    assert save["name"] == "mira-thornfield.html"
    assert "<title>Mira Thornfield — Tome</title>" in save["text"]
    assert page_data(save["text"], "rules-data")["sources"][0]["title"] == "SRD 5.2.1"
    char = page_data(save["text"], "character-data")
    assert char["name"] == "Mira Thornfield" and char["id"]

    # The saved file is the sheet: it opens on its own, rules and all.
    again = reopen(context, errors, tmp_path, save["text"])
    assert again.evaluate("state.name") == "Mira Thornfield"
    assert again.evaluate("REF.classes.length") == 12
    assert again.is_hidden("#start")


def test_bad_rules_files_are_explained(page, blank, tmp_path):
    bad = tmp_path / "bad.jsonl"
    bad.write_text('{"kind":"source","title":"T","license":"none"}\n{"kind":"spell","name":"X","level":12}\n')
    page.goto(blank.as_uri())
    page.set_input_files("#start-rules", str(bad))
    page.wait_for_selector("#start-rules-status .rules-problems")
    assert "bad.jsonl line 2: spell \"X\": level: 12 is not between 0 and 9" in text(page, "#start-rules-status")
    # Nothing was loaded: a character made now has no rules.
    page.fill("#start-name", "Nobody")
    page.click("#start-create")
    page.wait_for_selector(".layout:not([hidden])")
    assert page.evaluate("REF.empty") is True
    assert "no rules data" in page.inner_text(".toast")


def test_open_an_older_sheet_and_save_it_back(page, blank, tmp_path):
    # A sheet from before files kept their rules data: character and history only.
    old = blank.read_text()
    old = embed(old, "character-data", {"id": 7, "name": "Old Friend", "current_hp": 9, "max_hp": 12})
    old = embed(old, "history-data", {"versions": [{"version": 3, "started_at": "2026-12-01 10:00:00", "saved_at": "2026-12-01 10:00:00",
                                                     "label": "Long rest", "changes": [], "data": {"name": "Old Friend", "current_hp": 12}}],
                                      "updated_at": "2026-12-01 10:00:00"})
    page.goto(blank.as_uri())
    page.evaluate("([t, n]) => { window.__openText = t; window.__openName = n; }", [old, "old-friend.html"])
    page.set_input_files("#start-rules", str(RULES))
    page.wait_for_selector("#start-rules-status .rules-sources")
    page.click("#start-open")
    page.wait_for_selector(".layout:not([hidden])")
    assert page.evaluate("state.name") == "Old Friend"
    assert "now uses the files you picked" in page.inner_text(".toast")

    # Saving writes this version of Tome, with the character, into the opened file.
    page.click("#btn-save")
    settled(page)
    save = page.evaluate("window.__saves")[-1]
    assert save["name"] == "old-friend.html"
    versions = page_data(save["text"], "history-data")["versions"]
    assert versions[-1]["label"] == "Long rest"  # the old history came along
    assert page_data(save["text"], "rules-data")["sources"][0]["title"] == "SRD 5.2.1"


def test_change_the_rules_data(sheet, page, tome):
    sheet()
    page.click("#btn-more") if page.is_visible("#btn-more") else None
    page.click("#btn-rules")
    assert "SRD 5.2.1" in text(page, "#rules-dialog")
    page.set_input_files("#rules-files", str(HOMEBREW))
    page.wait_for_selector("#rules-use")
    body = text(page, "#rules-dialog")
    assert "Example homebrew" in body
    assert "class: Paladin" in body  # what the character uses that these files don't have
    page.click("#rules-use")
    assert page.evaluate("REF.classes.map(c => c.name)") == ["Lampwarden"]
    assert "Example homebrew" in text(page, "#attribution")
    settled(page)
    saved = tome.character(page)
    assert saved["classes"][0]["class"] == "Paladin"  # the character itself didn't change
    assert page_data(tome.saved(page), "rules-data")["sources"][0]["title"] == "Example homebrew"
    assert tome.versions(page)[0]["label"] == "Changed the rules data"


def test_history_travels_with_the_file(sheet, page, context, errors, tome, tmp_path):
    sheet("combat")
    for hp in (30, 20, 10):
        page.evaluate(f"labelEdit('HP {hp}'); state.current_hp = {hp}; markDirty(); renderAll()")
        page.click("#btn-save")
        settled(page)
    assert [v["label"] for v in tome.versions(page)][:3] == ["HP 10", "HP 20", "HP 30"]

    other = reopen(context, errors, tmp_path, tome.saved(page))
    other.click("#btn-history")
    rows = other.locator("#history-dialog .history-row")
    assert "HP 10" in rows.first.inner_text() and "current" in rows.first.inner_text()
    other.locator("#history-dialog .history-row:has(b:text-is('HP 30')) button:text-is('Restore')").click()
    other.wait_for_function("() => state.current_hp === 30")
    settled(other)
    other.keyboard.press("Control+z")
    assert other.evaluate("state.current_hp") == 10


def test_markup_in_names_stays_text(sheet, page, context, errors, tome, tmp_path):
    sheet()
    evil = "Eve</script><script>window.__pwned = 1</script><img src=x onerror=window.__pwned=2>"
    page.evaluate("n => { state.name = n; markDirty(); }", evil)
    page.click("#btn-save")
    settled(page)
    saved = tome.saved(page)
    assert "<script>window.__pwned" not in saved and "<img src=x" not in saved
    other = reopen(context, errors, tmp_path, saved)
    assert other.evaluate("state.name") == evil
    assert other.evaluate("window.__pwned") is None
    assert other.title().startswith("Eve</script>")


def test_browsers_without_file_access_download_a_copy(page, tome):
    page.add_init_script("delete window.showSaveFilePicker")
    page.goto(tome.url())
    page.wait_for_function("() => typeof state === 'object' && state")
    page.evaluate("state.notes = 'offline'; markDirty()")
    with page.expect_download() as dl:
        page.click("#btn-save")
    assert dl.value.suggested_filename == "test-paladin.html"
    saved = Path(dl.value.path()).read_text()
    assert page_data(saved, "character-data")["notes"] == "offline"
    assert json.dumps(page_data(saved, "history-data"))


def sent_sheet(tome, tmp_path, change):
    """The test character's file as someone might send it: changed by `change`."""
    page_text = tome.path.read_text()
    char = page_data(page_text, "character-data")
    rules = page_data(page_text, "rules-data")
    change(char, rules)
    path = tmp_path / "sent.html"
    path.write_text(embed(embed(page_text, "character-data", char), "rules-data", rules))
    return path


def test_a_sheet_never_contacts_a_server(page, errors, tome, tmp_path):
    def remote_portrait(char, _rules):
        char["portrait"] = "http://127.0.0.1:9/pixel.png"
    open_sheet(page, sent_sheet(tome, tmp_path, remote_portrait).as_uri())
    assert page.evaluate("state.portrait") == ""
    assert page.locator("img[src^='http']").count() == 0
    # The page forbids loading anything, and saved sheets keep that rule.
    csp = page.get_attribute('meta[http-equiv="Content-Security-Policy"]', "content")
    assert "default-src 'none'" in csp and "img-src data: blob:" in csp
    page.click("#btn-save")
    settled(page)
    assert "default-src 'none'" in page.evaluate("window.__saves")[-1]["text"]
    # (The errors fixture fails the test on any web request.)


def test_rules_data_in_a_sheet_is_checked(page, tome, tmp_path):
    def tamper(_char, rules):
        rules["records"][0]["fields"]["onload"] = "alert(1)"
    open_sheet(page, sent_sheet(tome, tmp_path, tamper).as_uri())
    assert page.evaluate("REF.empty") is True
    assert "rules data failed a check" in text(page, "#toast") and "unknown field onload" in text(page, "#toast")


def test_opening_a_tampered_sheet_from_the_start_screen_is_refused(page, blank, tome, tmp_path):
    def tamper(_char, rules):
        rules["records"][1]["kind"] = "constructor"
    sent = sent_sheet(tome, tmp_path, tamper).read_text()
    page.goto(blank.as_uri())
    page.evaluate("([t, n]) => { window.__openText = t; window.__openName = n; }", [sent, "sent.html"])
    page.click("#start-open")
    page.wait_for_function("() => document.querySelector('#toast').textContent.includes('unknown kind')")
    assert page.is_visible("#start") and page.is_hidden(".layout")
