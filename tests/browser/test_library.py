"""The library folder: autosave writes the file; the file works offline and saves in place."""

import json
import re

from conftest import js, text


def file_character(path):
    html = path.read_text()
    return json.loads(re.search(r'<script id="character-data" type="application/json">(.*?)</script>', html, re.S).group(1))


def test_autosave_writes_the_library_file(sheet, page, tome):
    path = tome.library_file()
    sheet("combat")
    assert page.is_checked("#autosave")
    page.fill("#hp-amount", "3")
    page.click("#btn-damage")
    assert page.inner_text("#save-state") == "Unsaved changes"
    page.wait_for_selector("#save-state:text-matches('Autosaved')", timeout=5000)
    assert file_character(path)["current_hp"] == 28
    assert path.name in page.inner_text("#save-target")


def test_offline_file_saves_in_place_and_syncs_back(context, errors, sheet, page, tome):
    path = tome.library_file()
    off = errors.watch(context.new_page(), "offline")
    # A stand-in for the File System Access API that writes to the real file.
    off.expose_function("writeLib", lambda t: path.write_text(t))
    off.add_init_script("""
      window.showSaveFilePicker = async () => ({ name: 'file.html',
        queryPermission: async () => window.__perm || 'prompt', requestPermission: async () => (window.__perm = 'granted'),
        createWritable: async () => { let buf = ''; return { write: async (t) => { buf += t; }, close: async () => { await window.writeLib(buf); } }; } });
    """)
    off.goto(path.as_uri() + "#combat")
    off.fill("#hp-amount", "5")
    off.click("#btn-damage")
    off.click("#btn-save")
    off.wait_for_selector("#save-state:text-matches('Saved')")
    assert file_character(path)["current_hp"] == 26
    off.fill("#hp-amount", "1")
    off.click("#btn-damage")
    off.wait_for_function("document.querySelector('#save-state').textContent.startsWith('Saved')", timeout=5000)
    assert file_character(path)["current_hp"] == 25  # autosaved in place
    off.close()

    sheet("combat")  # the server imports the newer file when a sheet opens
    assert js(page, "state.current_hp") == 25
    versions = tome.api("GET", f"/api/characters/{tome.char_id}/versions")
    assert versions[0]["label"] == f"Imported from {path.name}"


def test_standalone_without_network(browser, errors, tome, tmp_path):
    path = tome.library_file()
    ctx = browser.new_context(accept_downloads=True)
    ctx.add_init_script("delete window.showSaveFilePicker;")  # the download fallback (Firefox, Safari)
    try:
        pg = errors.watch(ctx.new_page())
        pg.on("request", lambda r: r.url.startswith("http") and errors.append("network: " + r.url))
        pg.goto(path.as_uri())
        assert pg.locator("#features-auto summary").count() > 5
        assert pg.locator("#btn-history").count() == 1  # History is compiled into the file
        assert pg.evaluate("Ask.ask(\"what's my AC\")[0].value") == pg.inner_text("#ac")  # Ask works offline too
        pg.click(".pages button[data-page=features]")
        pg.click("#features-auto summary:has-text('Sacred Weapon')")
        assert "Charisma" in pg.text_content("#features-auto details[open] .feature-text")
        pg.click(".pages button[data-page=skills]")
        pg.click("#skills button.link:has-text('Athletics')")
        assert pg.text_content("#drawer-title") == "Athletics"
        pg.keyboard.press("Escape")
        pg.click(".pages button[data-page=combat]")
        pg.fill("[data-field=current_hp]", "22")
        with pg.expect_download() as dl:
            pg.click("#btn-save")
        saved = tmp_path / "copy.html"
        dl.value.save_as(saved)
        assert file_character(saved)["current_hp"] == 22
    finally:
        ctx.close()


def test_offline_file_has_the_whole_reference(browser, errors, tome):
    """Anything in the rules, not only what's on the sheet, works from the file."""
    path = tome.library_file()
    ctx = browser.new_context()
    try:
        pg = errors.watch(ctx.new_page())
        pg.on("request", lambda r: r.url.startswith("http") and errors.append("network: " + r.url))
        pg.goto(path.as_uri())
        pg.wait_for_function("typeof state === 'object'")
        assert "Cure Wounds" not in [s["name"] for s in pg.evaluate("state.spells")]
        # Look-ups the page makes, keyed as it makes them.
        assert "Hit Points" in pg.evaluate("fetchRef('spells', 'Cure Wounds').then(r => r.text)")
        assert pg.evaluate("fetchRef('species_variants', 'Drow Lineage', '?species=Elf').then(r => r && r.name)") == "Drow Lineage"
        assert pg.evaluate("fetchRef('feats', 'Alert').then(r => r && r.name)") == "Alert"
        # Search finds rules the sheet doesn't use.
        pg.fill("#search", "cure wounds")
        pg.wait_for_selector("#search-results .search-row:has-text('Cure Wounds')")
        pg.keyboard.press("Escape")
        # Ask answers about it.
        assert pg.evaluate("Ask.ask('what is cure wounds')[0].entry.name") == "Cure Wounds"
        # Adding it: the spell list shows it with its rules text.
        pg.click(".pages button[data-page=spells]")
        pg.fill("#spell-add", "Cure Wounds")
        pg.press("#spell-add", "Enter")
        assert "Cure Wounds" in [s["name"] for s in pg.evaluate("state.spells")]
        # Another class's features come from the file too.
        pg.evaluate("state.classes = [{class: 'Fighter', subclass: '', level: 3}]; markDirty(); recompute(); loadClassFeatures()")
        pg.wait_for_function("classFeatures.some(f => f.name === 'Second Wind')")
        assert not pg.evaluate("classFeatures.some(f => f.class === 'Paladin')")
    finally:
        ctx.close()
