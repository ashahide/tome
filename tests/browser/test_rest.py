"""Short and long rests, and the rest rules from class, species and feats."""

from conftest import effect, js, text


def test_short_rest_hit_dice_and_cancel(sheet, page):
    sheet("combat")
    page.fill("#hp-amount", "20")
    page.click("#btn-damage")
    js(page, "state.resources.find(r => r.name === 'Channel Divinity').used = 2; state.spell_slots[1] = 2; renderAll()")
    page.click("#btn-short-rest")
    page.fill("#rest-dialog .rest-hd input", "6")
    page.press("#rest-dialog .rest-hd input", "Enter")
    assert js(page, "state.current_hp") > 11
    page.click("#rest-dialog button:text-is('Cancel')")
    assert js(page, "state.current_hp") == 11  # the Hit Die comes back
    assert js(page, "state.hit_dice_used") == {}

    page.click("#btn-short-rest")
    page.click("#rest-dialog .rest-hd button:text-is('Roll one')")
    page.click("#rest-dialog button:text-is('Finish short rest')")
    assert js(page, "state.resources.find(r => r.name === 'Channel Divinity').used") == 1  # one back
    assert js(page, "state.spell_slots[1]") == 2  # slots wait for a long rest
    assert js(page, "state.hit_dice_used[10]") == 1


def test_long_rest(sheet, page):
    sheet("combat")
    page.fill("#hp-amount", "20")
    page.click("#btn-damage")
    js(page, "state.spell_slots[1] = 2; state.hit_dice_used = {10: 2}; renderAll()")
    page.click("#btn-long-rest")
    assert "spell slots\tall back" in text(page, "#rest-dialog .rest-gains").lower()
    page.keyboard.press("Escape")
    assert js(page, "state.current_hp") == 11  # Esc cancels
    page.click("#btn-long-rest")
    page.click("#rest-dialog button:text-is('Take long rest')")
    assert js(page, "state.current_hp") == 31
    assert js(page, "state.spell_slots") == {}
    assert js(page, "state.hit_dice_used") == {}


def test_uses_from_features(sheet, page):
    sheet("resources")
    assert page.locator("#use-checks .use-check.ok").count() == 5
    js(page, "state.resources.find(r => r.name === 'Channel Divinity').reset = 'long';"
             "state.resources.find(r => r.name.startsWith('Lay on')).max = 10; renderResources()")
    page.click("#use-checks button:text-is('Fix all (2)')")
    res = {r["name"]: (r["max"], r["reset"]) for r in js(page, "state.resources")}
    assert res["Channel Divinity"] == (2, "short-one")
    assert res["Lay on Hands (HP pool)"] == (15, "long")  # 5 x Paladin level


def test_wizard_arcane_recovery_and_human_inspiration(sheet, page):
    sheet("resources")
    js(page, "state.classes = [{class: 'Wizard', subclass: '', level: 5}]; state.species = 'Human';"
             "state.spell_slots = {1: 2, 2: 1, 3: 1}; state.inspiration = false; renderAll(); loadClassFeatures(); loadOriginTexts()")
    page.wait_for_selector("#use-checks .uc-name:text-is('Arcane Recovery')")
    page.locator("#use-checks .use-check:has(.uc-name:text-is('Arcane Recovery')) button:text-is('Add')").click()

    page.click("#btn-short-rest")
    rows = page.locator("#rest-dialog .rest-pick-row")
    rows.nth(1).locator("button:text-is('+')").click()  # a 2nd-level slot
    rows.nth(0).locator("button:text-is('+')").click()  # and a 1st: 3 of 3 levels
    assert rows.nth(2).locator("button:text-is('+')").is_disabled()  # a 3rd would go over budget
    page.click("#rest-dialog button:text-is('Finish short rest')")
    assert js(page, "state.spell_slots") == {"1": 1, "2": 0, "3": 1}
    page.click("#btn-short-rest")
    assert "Already used" in text(page, "#rest-dialog .rest-features")

    page.click("#rest-dialog button:text-is('Long rest')")
    assert "Resourceful" in text(page, "#rest-dialog .rest-features")
    page.click("#rest-dialog button:text-is('Take long rest')")
    assert js(page, "state.inspiration") is True
