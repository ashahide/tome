"""Roll odds: the d20 widgets and the attack odds popup."""

from conftest import act_row, effect, js, text


def test_math(sheet, page):
    sheet("combat")
    assert round(js(page, "hitOdds(4, [], 13, 'normal').hit"), 2) == 0.60
    marks = js(page, "d20Stats({bonus: 4, attack: true}).marks")
    assert [(m["t"], round(m["p"], 2)) for m in marks][:3] == [(10, 0.75), (15, 0.50), (20, 0.25)]


def test_widgets_everywhere(sheet, page):
    sheet("combat")
    for name in ["Warhammer", "Javelin", "Javelin, thrown"]:
        assert act_row(page, name).locator(".d20w").count() == 1, name
    assert act_row(page, "Sacred Flame").locator(".d20w").count() == 0  # the target rolls the save, not you
    page.click(".pages button[data-page=skills]")
    assert page.locator("#page-skills .d20w").count() == 18 + 6  # skills and saves
    page.click(".pages button[data-page=rolls]")
    assert page.locator("#page-rolls .d20w").count() > 0


def test_bless_moves_the_widget(sheet, page):
    sheet("combat")
    w = act_row(page, "Warhammer").locator(".d20w")
    before = w.inner_text()
    effect(page, "Bless").locator("button.effect").click()
    assert w.inner_text() != before


def test_odds_popup_learns_ac(sheet, page):
    sheet("combat")
    act_row(page, "Warhammer").locator(".d20w").click()
    assert js(page, "$('#odds-dialog').open")
    for total, outcome in [("17", "It hit"), ("14", "It missed"), ("16", "It missed")]:
        page.fill("#odds-dialog .odds-log input", total)
        page.click(f"#odds-dialog button:text-is('{outcome}')")
    assert "17" in text(page, "#odds-dialog .odds-big")  # its AC is most likely 17
    page.keyboard.press("Escape")
    assert not js(page, "$('#odds-dialog').open")
