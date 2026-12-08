"""A library file and the sheet both changed: the sheet keeps its copy and asks."""

import json
import re
import time

from conftest import js

DATA = re.compile(r'(<script id="character-data" type="application/json">)(.*?)(</script>)', re.S)


def edit_offline(path, **changes):
    """Change the character inside a library file, as an offline save does."""
    html = path.read_text()
    c = json.loads(DATA.search(html).group(2))
    c.update(changes, updated_at=time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(time.time() + 60)))
    path.write_text(DATA.sub(lambda m: m.group(1) + json.dumps(c) + m.group(3), html, count=1))


def make_conflict(tome):
    path = tome.library_file()
    edit_offline(path, current_hp=5, notes="Written offline")
    live = tome.character()
    live["current_hp"] = 9
    tome.api("PUT", f"/api/characters/{tome.char_id}", body=live)  # overwrites the file: both changed
    return path


def test_keep_this_copy(sheet, page, tome):
    make_conflict(tome)
    sheet("combat")
    banner = page.locator("#conflict-banner")
    assert "changed in two places" in banner.inner_text()
    page.click("#conflict-banner summary")
    diff = page.inner_text(".conflict-diff")
    assert "HP 9 → 5" in diff and "Notes edited" in diff
    assert js(page, "state.current_hp") == 9
    banner.locator("button:text-is('Keep this copy')").click()
    banner.wait_for(state="detached")
    assert js(page, "state.current_hp") == 9
    page.reload(wait_until="networkidle")
    assert page.locator("#conflict-banner").count() == 0  # decided: not asked again


def test_use_the_files_copy(sheet, page, tome):
    make_conflict(tome)
    sheet("combat")
    page.click("#conflict-banner button:text-is(\"Use the file's copy\")")
    page.wait_for_function("state.current_hp === 5 && state.notes === 'Written offline'")
    page.wait_for_function("!dirty && !saving")
    assert tome.character()["current_hp"] == 5
    assert page.locator("#conflict-banner").count() == 0
    page.keyboard.press("Control+z")  # back to the copy the sheet kept
    assert js(page, "state.current_hp") == 9


def test_no_conflict_when_only_the_file_changed(sheet, page, tome):
    path = tome.library_file()
    edit_offline(path, current_hp=4)
    sheet("combat")
    assert js(page, "state.current_hp") == 4  # imported
    assert page.locator("#conflict-banner").count() == 0
