"""The sheet on a phone (390 × 844, touch): no sideways scrolling, a ⋯ menu,
a pinned summary, Ask full screen, and tooltips by tap."""

import pytest

from conftest import FAKE_FILES, js

PAGES = ["character", "abilities", "skills", "combat", "rolls", "resources", "features",
         "proficiencies", "spells", "inventory", "story", "notes"]


@pytest.fixture
def context(browser):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    ctx.add_init_script(FAKE_FILES)
    yield ctx
    ctx.close()


# Fonts differ between machines (CI has none of the sheet's own), so check with
# the default fonts and with a wide one: a row that can't shrink shows up there.
WIDE_FONT = "* { font-family: 'DejaVu Sans', sans-serif !important; letter-spacing: 0.02em; }"


@pytest.mark.parametrize("font", ["default", "wide"])
def test_no_sideways_scrolling(sheet, page, font):
    sheet()
    if font == "wide":
        page.add_style_tag(content=WIDE_FONT)
    for name in PAGES:
        page.evaluate(f"showPage('{name}')")
        assert js(page, "document.documentElement.scrollWidth") <= 390, name


def test_more_menu(sheet, page):
    sheet("combat")
    assert page.is_visible("#btn-save") and page.is_visible("#btn-undo")
    assert page.is_hidden("#btn-history")
    page.tap("#btn-more")
    assert page.is_visible("#btn-history") and page.is_visible("#btn-settings") and page.is_visible("#autosave")
    assert page.is_hidden("#tip")  # the ⋯ button's own tooltip doesn't cover the menu
    page.tap("#btn-settings")
    assert page.is_visible("#settings-dialog") and page.is_hidden("#toolbar-more")
    box = page.locator("#settings-dialog").bounding_box()
    assert box["width"] == 390 and box["y"] + box["height"] == pytest.approx(844, abs=2)  # a sheet from the bottom


def test_summary_stays(sheet, page):
    sheet("combat")
    page.evaluate("scrollTo(0, 1200)")
    assert page.locator("#summary").bounding_box()["y"] == 0
    assert page.locator(".sum-item.hp").bounding_box()["x"] + 60 < 390  # HP is on screen beside the name


def test_ask_full_screen(sheet, page):
    sheet("combat")
    page.tap("#ask-fab")
    box = page.locator("#ask-panel").bounding_box()
    assert (box["width"], box["height"]) == (390, 844)
    assert page.is_hidden("#ask-fab")
    page.fill("#ask-input", "what's my AC")
    page.press("#ask-input", "Enter")
    assert page.locator(".ask-answer .ask-value").last.inner_text() == "18"
    page.tap("#ask-panel button:text-is('×')")
    assert page.is_visible("#ask-fab")


def test_tap_targets_and_tooltips(sheet, page):
    sheet("combat")
    for sel in [".pip", ".slot-box", ".cond"]:
        box = page.locator(sel).first.bounding_box()
        assert box["height"] >= 24, sel
    page.tap("#conditions-card h2 span")
    assert "condition" in page.inner_text("#tip").lower()


def test_opening_a_page_starts_at_the_top(page, tome):
    page.goto(tome.url("skills"))
    page.wait_for_function("() => typeof state === 'object' && state")
    page.wait_for_timeout(200)
    assert js(page, "scrollY") == 0
