"""Settings (kept in this browser) and the keyboard shortcuts list."""

from conftest import MISSING_TIPS, js


def bg(page):
    return js(page, "getComputedStyle(document.body).backgroundColor")


def test_colours(sheet, page):
    page.emulate_media(color_scheme="light")
    sheet("combat")
    light = bg(page)
    page.click("#btn-settings")
    page.check("#settings-dialog input[value='dark']")
    dark = bg(page)
    assert dark != light
    page.reload(wait_until="networkidle")  # remembered, and applied before the page draws
    assert js(page, "document.documentElement.dataset.scheme") == "dark" and bg(page) == dark

    # "Light" wins over a dark system setting; "Match the system" follows it.
    page.emulate_media(color_scheme="dark")
    page.click("#btn-settings")
    page.check("#settings-dialog input[value='light']")
    assert bg(page) == light
    page.check("#settings-dialog input[value='']")
    assert bg(page) == dark and js(page, "document.documentElement.hasAttribute('data-scheme')") is False


def test_odds_bars_and_autosave(sheet, page):
    sheet("combat")
    assert page.locator(".d20w:visible").count() > 0
    page.click("#btn-settings")
    page.uncheck("#set-odds")
    assert page.locator(".d20w:visible").count() == 0
    page.reload(wait_until="networkidle")
    assert page.locator(".d20w:visible").count() == 0

    page.click("#btn-settings")
    page.check("#set-odds")
    assert page.locator(".d20w:visible").count() > 0
    was = page.is_checked("#autosave")
    page.click("#set-autosave")
    assert page.is_checked("#autosave") is not was  # the same setting as the top bar's box
    assert js(page, "localStorage.getItem('tome-autosave')") == ("off" if was else "on")


def test_shortcuts(sheet, page):
    sheet("combat")
    page.click("#btn-settings")
    page.click("#settings-dialog button:text-is('Keyboard shortcuts')")
    text = page.inner_text("#shortcuts-dialog")
    for want in ["Save", "Undo", "Search the sheet", "Ask a question", "take damage"]:
        assert want in text
    assert page.evaluate(MISSING_TIPS, "#shortcuts-dialog") == []
    page.keyboard.press("Escape")

    page.click("#ask-fab")  # also reachable from Ask
    page.click("#ask-panel button:text-is('Shortcuts')")
    assert page.is_visible("#shortcuts-dialog") and page.is_hidden("#ask-panel")


def test_settings_tips(sheet, page):
    sheet("combat")
    page.click("#btn-settings")
    assert page.evaluate(MISSING_TIPS, "#settings-dialog") == []
