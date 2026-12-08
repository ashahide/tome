"""The Combat page: HP, effects, casting, concentration, weapons."""

from conftest import act_row, effect, js, text, tip


def test_damage_slots_and_pools(sheet, page):
    sheet("actions")
    assert js(page, "location.hash") == "#combat"  # old page name goes to Combat
    page.click("text=Start combat")
    effect(page, "Bless").locator("button.effect").click()
    page.fill("#hp-amount", "13")
    page.click("#btn-damage")
    assert js(page, "state.current_hp") == 31 - 13
    assert "Bless" in text(page, "#combat-status")

    page.locator("#slot-card .slot-box").first.click()
    assert js(page, "state.spell_slots[1]") == 1
    assert "2 left" in act_row(page, "Divine Favor").locator(".uses").first.inner_text()

    page.fill("#quick-uses input[aria-label='Lay on Hands (HP pool) amount']", "5")
    page.click("#quick-uses .pool button:text-is('Spend')")
    assert js(page, "state.resources.find(r => r.name.startsWith('Lay on Hands')).used") == 5


def test_effect_rounds_and_expiry(sheet, page):
    sheet("combat")
    page.click("text=Start combat")
    for name in ["Bless", "Sacred Weapon", "Dodge"]:
        effect(page, name).locator("button.effect").click()
    assert js(page, "state.effects.map(e => e.name).sort()") == ["Bless", "Dodge", "Sacred Weapon"]
    page.click("text=Next round")
    assert "Dodge" not in js(page, "state.effects.map(e => e.name)")  # until the start of your next turn
    for _ in range(9):
        page.click("text=Next round")
    names = js(page, "state.effects.map(e => e.name)")
    assert "Bless" not in names and "Sacred Weapon" in names  # 1 minute = 10 rounds; Sacred Weapon lasts 10 minutes

    page.click("#combat-status button:text-is('End')")
    assert js(page, "state.combat_round") == 0


def test_concentration_replaces(sheet, page):
    sheet("combat")
    effect(page, "Bless").locator("button.effect").click()
    effect(page, "Heroism").locator("button.effect").click()
    names = js(page, "state.effects.map(e => e.name)")
    assert "Heroism" in names and "Bless" not in names


def test_shield_of_faith_on_an_ally(sheet, page):
    sheet("combat")
    ac = int(page.inner_text("#ac"))
    act_row(page, "Shield of Faith").locator("button.cast").click()
    page.locator(".cast-menu .target-opt:text-is('Someone else')").click()
    page.fill(".cast-menu .target-who", "Brother Aldric")
    page.locator(".cast-menu .cast-opt").first.click()
    assert int(page.inner_text("#ac")) == ac  # it's on the ally, not me
    sof = effect(page, "Shield of Faith")
    assert "Aldric" in sof.locator(".effect-status").inner_text()
    assert js(page, "state.spell_slots[1]") == 1
    sof.locator(".target-opt:text-is('Me')").click()
    assert int(page.inner_text("#ac")) == ac + 2


def test_cast_and_undo_last(sheet, page):
    sheet("combat")
    page.click("#combat-status button:text-is('Start combat')")
    act_row(page, "Bless").locator("button.cast").click()
    page.locator(".cast-menu .cast-opt").first.click()
    assert js(page, "state.effects.map(e => e.name)") == ["Bless"]
    assert js(page, "state.spell_slots[1]") == 1
    assert js(page, "state.casts.length") == 1
    page.click("#slot-card button:text-is('Undo last')")
    assert js(page, "state.effects") == []
    assert js(page, "state.spell_slots[1] || 0") == 0
    assert js(page, "state.casts.length") == 0


def test_concentration_save_prompt(sheet, page):
    sheet("combat")
    effect(page, "Bless").locator("button.effect").click()
    assert page.locator("#conc-check").is_hidden()
    page.fill("#hp-amount", "25")
    page.click("#btn-damage")
    prompt = text(page, "#conc-check")
    assert "Bless" in prompt and "DC 12" in prompt  # half of 25, rounded down
    page.click("#conc-check button:text-is('Passed')")
    assert page.locator("#conc-check").is_hidden()
    assert js(page, "state.effects.map(e => e.name)") == ["Bless"]

    page.fill("#hp-amount", "4")
    page.click("#btn-damage")
    assert "DC 10" in text(page, "#conc-check")
    page.click("#conc-check button.danger")  # failed: concentration ends
    assert js(page, "state.effects") == []


def test_thrown_weapon_rows(sheet, page):
    sheet("combat")
    assert act_row(page, "Javelin").count() == 1
    assert act_row(page, "Javelin, thrown").count() == 1
    assert "30/120" in tip(page, "#actions .act-row:has(.act-name :text-is('Javelin, thrown')) .act-roll .has-tip") or \
        "thrown" in tip(page, "#actions .act-row:has(.act-name :text-is('Javelin, thrown')) .act-roll .has-tip").lower()


def test_long_rest_clears_effects_and_casts(sheet, page):
    sheet("combat")
    act_row(page, "Bless").locator("button.cast").click()
    page.locator(".cast-menu .cast-opt").first.click()
    page.click("#btn-long-rest")
    page.click("#rest-dialog button:text-is('Take long rest')")
    assert js(page, "state.effects") == []
    assert js(page, "state.casts") == []
    assert js(page, "state.spell_slots[1] || 0") == 0
