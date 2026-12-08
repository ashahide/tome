"""The session journal: entries, XP, linked loot, search, Ask and Markdown."""

from conftest import js, settled, MISSING_TIPS


def new_session(page, title, text="", xp=None):
    page.click("#btn-new-session")
    entry = page.locator("#journal .journal-entry").first  # newest first
    entry.locator("[data-k=title]").fill(title)
    if text:
        entry.locator("textarea").fill(text)
    if xp is not None:
        entry.locator("[data-k=xp]").fill(str(xp))
    return entry


def test_entries_xp_and_loot(sheet, page, tome):
    sheet("notes")
    xp0 = js(page, "state.xp")
    assert "No sessions yet" in page.inner_text("#journal")
    new_session(page, "The road north", "Met Captain Vell at the toll bridge.")
    entry = new_session(page, "Goblin camp", "We met the dragon in the ravine.\nIt wants the silver bell.", xp=300)
    assert js(page, "state.xp") == xp0 + 300
    assert "Added to your XP" in entry.inner_text()
    assert entry.locator("summary").inner_text().startswith("Session 2: Goblin camp")
    entry.locator("[data-k=xp]").fill("250")  # a correction moves the total too
    assert js(page, "state.xp") == xp0 + 250
    assert page.evaluate(MISSING_TIPS, "#journal") == []
    # Loot from the entry is logged with it, and the money log links back.
    entry.locator("button:text-is('Loot…')").click()
    assert page.input_value("#trade-dialog [data-k=from]") == "Goblin camp"
    assert "Logged with Session 2: Goblin camp" in page.inner_text("#trade-dialog")
    page.fill("#trade-dialog [data-k=loot-gp]", "12")
    page.click("#trade-dialog .rest-actions button.primary")
    assert js(page, "state.money_log.at(-1).journal") == js(page, "state.journal[1].id")
    assert "+12 gp" in page.locator("#journal .journal-entry").first.inner_text()
    settled(page)
    saved = tome.api("GET", f"/api/characters/{tome.char_id}")
    assert [e["title"] for e in saved["journal"]] == ["The road north", "Goblin camp"] and saved["journal"][1]["xp"] == 250
    assert saved["money_log"][-1]["journal"] == saved["journal"][1]["id"]
    js(page, "showPage('inventory')")
    page.click("#money-log summary")
    page.click("#money-log button.link:text-is('Session 2')")
    assert js(page, "document.body.dataset.page") == "notes"
    # Removing an entry takes its XP back; Undo restores both.
    page.locator("#journal .journal-entry").first.locator("button:text-is('Remove')").click()
    assert js(page, "state.xp") == xp0 and js(page, "state.journal.length") == 1
    assert js(page, "state.money_log.at(-1).journal || 0") == 0
    page.keyboard.press("Control+z")
    assert js(page, "state.xp") == xp0 + 250 and js(page, "state.journal.length") == 2


def test_search_ask_and_markdown(sheet, page):
    sheet("notes")
    new_session(page, "The road north", "Met Captain Vell at the toll bridge.")
    new_session(page, "Goblin camp", "We met the dragon in the ravine.\nIt wants the silver bell.", xp=300)
    page.locator("#journal .journal-entry").last.locator("summary").click()  # close the older one... search must open it
    # Top-bar search finds journal lines.
    page.fill("#search", "toll bridge")
    page.wait_for_selector("#search-results >> text=toll bridge")
    page.locator("#search-results .search-row", has_text="toll bridge").first.click()
    page.wait_for_timeout(400)
    assert js(page, "document.activeElement.tagName") == "TEXTAREA"
    assert "toll bridge" in js(page, "document.activeElement.value")
    # Ask.
    page.click("body", position={"x": 5, "y": 500})
    page.keyboard.press("Escape")
    page.keyboard.press("?")
    page.fill("#ask-input", "when did we meet the dragon?")
    page.press("#ask-input", "Enter")
    card = page.locator(".ask-answer").last
    assert card.locator(".ask-value").inner_text().startswith("Session 2: Goblin camp")
    assert "dragon in the ravine" in card.inner_text()
    page.fill("#ask-input", "which session had captain vell")
    page.press("#ask-input", "Enter")
    assert page.locator(".ask-answer").last.locator(".ask-value").inner_text().startswith("Session 1: The road north")
    page.fill("#ask-input", "what happened last session?")
    page.press("#ask-input", "Enter")
    assert page.locator(".ask-answer").last.locator(".ask-value").inner_text() == "Session 2: Goblin camp"
    # Markdown.
    md = js(page, "journalMarkdown()")
    assert "## Session 2: Goblin camp" in md and "300 XP" in md and "silver bell" in md
    with page.expect_download() as dl:
        js(page, "$('#btn-journal-md').click()")
    assert dl.value.suggested_filename.endswith("journal.md")
