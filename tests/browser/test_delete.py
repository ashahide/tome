"""Delete moves a character to Recently deleted; it can be restored or deleted forever."""

from conftest import js


def test_delete_restore_and_purge(sheet, page, tome, errors):
    sheet("character")
    page.once("dialog", lambda d: d.accept())
    page.click("#btn-delete")
    page.wait_for_url(tome.base + "/")
    assert page.locator(".char-list li a").count() == 0
    assert page.inner_text("#deleted summary") == "Recently deleted (1)"

    # An open link to it says where it went.
    page.goto(tome.sheet())
    assert "Recently deleted" in page.inner_text("main")
    errors.clear()  # that page is a 410 Gone: expected

    page.goto(tome.base + "/")
    page.click("#deleted summary")
    page.click("#deleted button:text-is('Restore')")
    page.wait_for_url(tome.sheet())
    page.wait_for_function("typeof state === 'object'")
    assert js(page, "state.name") == "Test Paladin"
    assert len(list(tome.lib.glob("*.html"))) == 1  # its library file is back

    page.once("dialog", lambda d: d.accept())
    page.click("#btn-delete")
    page.wait_for_url(tome.base + "/")
    page.click("#deleted summary")
    page.once("dialog", lambda d: d.accept())
    page.click("#deleted button:text-is('Delete forever')")
    page.wait_for_url(tome.base + "/#deleted")
    assert page.locator("#deleted").count() == 0
    assert tome.api("GET", "/api/characters") == []


def test_autosave_after_delete_doesnt_revive(sheet, page, tome, context, errors):
    sheet("combat")
    tome.api("DELETE", f"/api/characters/{tome.char_id}")  # deleted in another tab
    page.fill("#hp-amount", "3")
    page.click("#btn-damage")
    page.wait_for_selector("#save-state.error", timeout=5000)
    errors.clear()  # the refused save logs a 410: expected
    assert tome.api("GET", "/api/characters") == []
