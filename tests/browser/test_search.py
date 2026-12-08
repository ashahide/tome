"""Search: the sheet and the rules, from the "/" key."""

from conftest import js


def search(page, q):
    page.fill("#search", "")
    page.type("#search", q, delay=10)
    page.wait_for_timeout(450)
    return [x.inner_text().replace("\n", " ") for x in page.locator(".search-row").all()]


def test_search(sheet, page):
    sheet("character")
    page.keyboard.press("/")
    assert js(page, "document.activeElement.id") == "search"
    assert any("Sacred Weapon" in r for r in search(page, "sacred"))
    assert any("Warhammer" in r for r in search(page, "warhammer"))
    assert any("Saint Velisande" in r for r in search(page, "velisande"))
    assert search(page, r"/\d+d\d+ radiant/")
    search(page, "/(bad/")  # a broken regex doesn't throw

    search(page, "channel divinity")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    page.wait_for_timeout(500)
    assert page.locator("#search-results").is_hidden()

    page.keyboard.press("/")
    search(page, "64 GP")
    page.keyboard.press("Enter")
    page.wait_for_timeout(400)
    assert js(page, "document.activeElement.tagName") == "TEXTAREA"
    assert "64 GP" in js(page, "document.activeElement.value.slice(document.activeElement.selectionStart - 10, document.activeElement.selectionEnd + 10)")

    page.keyboard.press("/")
    search(page, "grease")
    page.locator(".search-row:has(.search-tag.rules)").first.click()
    page.wait_for_timeout(400)
    assert page.inner_text("#drawer-title") == "Grease"
