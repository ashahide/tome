"""History compiled into the sheet file: listed and restorable offline."""

from conftest import js
from test_conflict import make_conflict


def open_file(browser, errors, path):
    ctx = browser.new_context()
    pg = errors.watch(ctx.new_page())
    pg.on("request", lambda r: r.url.startswith("http") and errors.append("network: " + r.url))
    pg.goto(path.as_uri())
    pg.wait_for_function("typeof state === 'object'")
    return ctx, pg


def save_labeled(tome, label, **changes):
    c = tome.character()
    c.update(changes)
    tome.api("PUT", f"/api/characters/{tome.char_id}?label={label}", body=c)


def test_history_and_restore_offline(browser, errors, tome):
    for i in range(12):
        save_labeled(tome, f"Step{i}", current_hp=10 + i)
    (path,) = tome.lib.glob("*.html")
    ctx, pg = open_file(browser, errors, path)
    try:
        pg.click("#btn-more") if pg.is_visible("#btn-more") else None
        pg.click("#btn-history")
        rows = pg.locator("#history-dialog .history-row")
        assert rows.count() == 10  # the newest 10
        assert "Step11" in rows.first.inner_text() and "current" in rows.first.inner_text()
        assert "Step2" in rows.last.inner_text()
        rows.nth(4).locator("button:text-is('Restore')").click()  # Step7: HP 17
        pg.wait_for_function("state.current_hp === 17")
        assert js(pg, "dirty") is True  # a change to save, like any other
        pg.keyboard.press("Control+z")
        assert js(pg, "state.current_hp") == 21
    finally:
        ctx.close()


def test_unsynced_saves_are_explained(browser, errors, tome):
    path = tome.library_file()
    ctx, pg = open_file(browser, errors, path)
    try:
        js(pg, "state.updated_at = '2099-01-01 00:00:00'")  # as after a save in the file
        pg.click("#btn-history")
        body = pg.inner_text("#history-dialog")
        assert "next tome sync" in body and "current" not in body
    finally:
        ctx.close()


def test_conflict_banner_in_the_file(browser, errors, tome):
    path = make_conflict(tome)  # the rewritten file carries the conflict
    ctx, pg = open_file(browser, errors, path)
    try:
        banner = pg.locator("#conflict-banner")
        assert "changed in two places" in banner.inner_text()
        banner.locator("button:text-is(\"Use the file's copy\")").click()
        pg.wait_for_function("state.current_hp === 5 && state.notes === 'Written offline'")
        pg.reload()
        pg.wait_for_function("typeof state === 'object'")
        assert pg.locator("#conflict-banner").count() == 0  # decided, in this browser
    finally:
        ctx.close()
