"""Undo and redo, and the History panel of saved versions."""

from conftest import js, settled, text


def damage(page, n):
    page.fill("#hp-amount", str(n))
    page.click("#btn-damage")
    page.wait_for_timeout(1100)  # a new undo step: edits less than a second apart are one


def test_undo_redo(sheet, page):
    sheet("combat")
    assert page.is_disabled("#btn-undo")
    damage(page, 7)
    damage(page, 3)
    assert js(page, "state.current_hp") == 21
    page.click("body", position={"x": 5, "y": 400})
    page.keyboard.press("Control+z")
    assert js(page, "state.current_hp") == 24
    assert "HP 24 → 21" in page.inner_text(".toast")
    page.click("#btn-undo")
    assert js(page, "state.current_hp") == 31
    assert page.is_disabled("#btn-undo")
    page.keyboard.press("Control+Shift+z")
    assert js(page, "state.current_hp") == 24
    damage(page, 1)
    assert page.is_disabled("#btn-redo")  # a new edit drops what could be redone


def test_ctrl_z_in_a_field_is_the_fields_own(sheet, page):
    sheet("combat")
    damage(page, 5)
    field = page.locator("#hp-amount")
    field.fill("12")
    field.press("Control+z")
    assert js(page, "state.current_hp") == 26  # the sheet's undo didn't run


def test_labelled_steps_and_restore(sheet, page, tome):
    sheet("combat")
    damage(page, 20)
    page.click("#btn-long-rest")
    page.click("#rest-dialog button:text-is('Take long rest')")
    assert js(page, "state.current_hp") == 31
    assert "Long rest" in page.get_attribute("#btn-undo", "data-help")
    page.click("#btn-save")
    settled(page)
    page.click("#btn-undo")
    assert js(page, "state.current_hp") == 11
    assert "Undid Long rest" in page.inner_text(".toast")
    page.click("#btn-save")
    settled(page)

    page.click("#btn-history")
    page.wait_for_selector("#history-dialog .history-row")
    rows = [text(page, f"#history-dialog .history-row >> nth={i}") for i in range(page.locator("#history-dialog .history-row").count())]
    assert "HP 31 → 11" in rows[0] and "current" in rows[0]
    assert any("Long rest" in r for r in rows)
    page.locator("#history-dialog .history-row:has(b:text-is('Long rest')) button:text-is('Restore')").click()
    page.wait_for_function("state.current_hp === 31")
    settled(page)
    versions = tome.api("GET", f"/api/characters/{tome.char_id}/versions")
    assert versions[0]["label"].startswith("Restored the ")
    assert tome.character()["current_hp"] == 31

    page.keyboard.press("Control+z")  # a restore is undoable too
    assert js(page, "state.current_hp") == 11
