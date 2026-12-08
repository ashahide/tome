"""Preparing spells: the limit, the class's rule, usage counts, and after a long rest."""

from conftest import js, settled, MISSING_TIPS


def prep_row(page, name):
    return page.locator(f"#prepare-dialog .prep-row:has(.link:text-is('{name}'))")


def test_swap_one(sheet, page, tome):
    sheet("spells")
    page.click("#spellcasting button:text-is('Prepare spells…')")
    limit = js(page, "classRef('Paladin').prepared_spells[2]")
    assert f"4 of {limit} prepared" in page.inner_text("#prepare-dialog .prep-status")
    assert "replace one prepared spell" in page.inner_text("#prepare-dialog")  # the Paladin rule
    assert "Shield of Faith" in page.inner_text("#prepare-dialog .hint:has-text('Always prepared')")
    prep_row(page, "Command").locator("input").uncheck()
    page.click("#prepare-dialog .prep-more summary") if not page.is_visible("#prepare-dialog .prep-filter") else None
    page.fill("#prepare-dialog .prep-filter", "cure")
    prep_row(page, "Cure Wounds").locator("input").check()
    assert "−Command +Cure Wounds" in page.inner_text("#prepare-dialog .prep-status")
    assert page.locator("#prepare-dialog .hint.warn").count() == 0  # one swap is allowed
    assert page.evaluate(MISSING_TIPS, "#prepare-dialog") == []
    page.click("#prepare-dialog button:text-is('Prepare these')")
    spells = {s["name"]: s for s in js(page, "state.spells")}
    assert spells["Cure Wounds"]["prepared"] and spells["Cure Wounds"]["class"] == "Paladin"
    assert not spells["Command"]["prepared"]  # kept on the sheet, with its counts
    settled(page)
    assert tome.api("GET", f"/api/characters/{tome.char_id}/versions")[0]["label"].startswith("Prepared spells: ")
    page.keyboard.press("Control+z")
    assert js(page, "state.spells.find(s => s.name === 'Command').prepared") is True
    assert js(page, "state.spells.some(s => s.name === 'Cure Wounds')") is False


def test_two_swaps_warn(sheet, page):
    sheet("spells")
    page.click("#spellcasting button:text-is('Prepare spells…')")
    for n in ["Command", "Heroism"]:
        prep_row(page, n).locator("input").uncheck()
    page.fill("#prepare-dialog .prep-filter", "cure")
    prep_row(page, "Cure Wounds").locator("input").check()
    page.fill("#prepare-dialog .prep-filter", "searing")
    prep_row(page, "Searing Smite").locator("input").check()
    assert "one swap per long rest" in page.inner_text("#prepare-dialog .hint.warn")


def test_usage_counts_and_long_rest(sheet, page):
    sheet("spells")
    page.locator(".spell-row:has(.link:text-is('Bless')) button.cast").click()
    if page.locator(".cast-menu").count():
        page.locator(".cast-menu .cast-opt").first.click()
    bless = js(page, "state.spells.find(s => s.name === 'Bless')")
    assert bless["times_cast"] == 1 and bless["last_cast"] == 1
    page.click("#btn-more") if page.is_visible("#btn-more") else None
    page.click("#btn-long-rest")
    # Offered for a Paladin, but not ticked: a Paladin only swaps one spell.
    assert not page.is_checked("#rest-dialog .rest-prepare input")
    page.check("#rest-dialog .rest-prepare input")
    page.click("#rest-dialog button:text-is('Take long rest')")
    assert js(page, "state.long_rests") == 1
    assert "Long rest done" in page.inner_text("#prepare-dialog")
    assert "cast 1× · last before the last long rest" in prep_row(page, "Bless").inner_text()
    # Not cast for three long rests: marked as a candidate to swap out.
    js(page, "state.long_rests = 4; renderPrepare()")
    assert prep_row(page, "Bless").locator(".prep-use.stale").count() == 1
    assert prep_row(page, "Command").locator(".prep-use.stale").count() == 1  # never cast, 4 rests in


def test_ask(sheet, page):
    sheet()
    page.click("body", position={"x": 5, "y": 500})
    page.keyboard.press("?")
    page.fill("#ask-input", "which prepared spells am I not using")
    page.press("#ask-input", "Enter")
    card = page.locator(".ask-answer").last
    assert "Prepared spells" in card.inner_text() and "4 of 4" in card.inner_text()
    card.locator("button:text-is('Prepare spells…')").click()
    assert page.is_visible("#prepare-dialog")
