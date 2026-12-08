"""Every control and value on the sheet explains itself on hover."""

import pytest

from conftest import MISSING_TIPS, js, settled

# Everything visible that shows text or takes input must sit in something with a tooltip.
PAGE_AUDIT = """name => {
  const sel = 'button, input, select, textarea, a, .val, .mod, b, td, th, h2, h3, label, summary > span, .chip, .pip, .stat-value, .stat-label, .roll, .uses, .act-roll span, .act-effect span, span';
  const out = [];
  for (const el of document.querySelectorAll(sel.split(', ').map(s => '#page-' + name + ' ' + s).join(', '))) {
    if (!el.offsetParent) continue;
    if (el.closest('.has-tip, [data-help], .rules')) continue;
    if (el.matches('span, td, b, label, h2, h3') && el.querySelector('.has-tip, [data-help], input, select, textarea, button')) continue;
    if (!el.matches('input, select, textarea, button, .pip') && !el.textContent.trim()) continue;
    out.push(el.tagName.toLowerCase() + '.' + el.className + ': ' + (el.textContent || el.getAttribute('aria-label') || el.placeholder || '').trim().slice(0, 40));
  }
  return out;
}"""

PAGES = ["character", "abilities", "skills", "combat", "rolls", "proficiencies", "resources", "features", "inventory", "spells", "story", "notes"]


@pytest.mark.parametrize("name", PAGES)
def test_page(sheet, page, name):
    sheet(name)
    if not page.locator(f"#page-{name}").count():
        pytest.skip(f"no {name} page")
    assert js(page, "document.body.dataset.page") == name
    assert page.evaluate(PAGE_AUDIT, name) == []


def test_all_pages_covered(sheet, page):
    sheet()
    assert sorted(b.get_attribute("data-page") for b in page.locator(".pages button").all()) == sorted(PAGES)


def test_top_bar(sheet, page):
    sheet()
    assert page.evaluate(MISSING_TIPS, ".toolbar") == []


def test_dialogs(sheet, page):
    sheet("combat")
    page.locator("#actions .d20w").first.click()
    page.fill("#odds-dialog .odds-log input", "15")
    page.click("#odds-dialog button:text-is('It hit')")
    assert page.evaluate(MISSING_TIPS, "#odds-dialog") == []
    page.keyboard.press("Escape")
    for kind in ["short", "long"]:
        page.click(f"#btn-{kind}-rest")
        assert page.evaluate(MISSING_TIPS, "#rest-dialog") == []
        page.keyboard.press("Escape")
    assert page.evaluate(MISSING_TIPS, "#rest-card") == []
    page.click("#btn-save")  # a first save starts the history
    settled(page)
    page.click("#btn-history")
    page.wait_for_selector("#history-dialog .history-row")
    assert page.evaluate(MISSING_TIPS, "#history-dialog") == []
