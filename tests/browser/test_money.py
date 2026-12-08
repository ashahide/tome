"""Buying, selling and loot, the money log, and Ask about money."""

from conftest import js, settled, MISSING_TIPS


def coins(page):
    return js(page, "({cp: state.cp, sp: state.sp, ep: state.ep, gp: state.gp, pp: state.pp})")


def test_making_change(sheet, page):
    sheet("inventory")
    # Smallest coins first; a bigger coin is broken when nothing smaller fits.
    assert js(page, "payCoins(15, {sp: 2}).coins") == {"cp": 5, "sp": 0, "ep": 0, "gp": 0, "pp": 0}
    assert js(page, "payCoins(60, {sp: 2, ep: 1}).coins") == {"cp": 0, "sp": 1, "ep": 0, "gp": 0, "pp": 0}
    assert js(page, "payCoins(150, {gp: 1, pp: 1}).coins") == {"cp": 0, "sp": 5, "ep": 0, "gp": 9, "pp": 0}
    assert js(page, "payCoins(1001, {pp: 1})") is None
    assert js(page, "[parseCost('5 gp'), parseCost('2 sp 5 cp'), parseCost('1.5'), parseCost('1,500 gp'), parseCost('lots')]") == [500, 25, 150, 150000, None]
    assert js(page, "fmtCp(12345)") == "123 gp 4 sp 5 cp"


def test_buy(sheet, page, tome):
    sheet("inventory")
    page.click("#btn-buy")
    page.fill("#trade-dialog [data-k=item]", "50 ft of rope")
    assert page.input_value("#trade-dialog [data-k=price]") == "1 gp"
    page.fill("#trade-dialog [data-k=qty]", "2")
    assert page.input_value("#trade-dialog [data-k=price]") == "2 gp"
    assert "83 gp → 81 gp" in page.inner_text("#trade-dialog .trade-sum")
    assert page.evaluate(MISSING_TIPS, "#trade-dialog") == []
    page.click("#trade-dialog .rest-actions button.primary")
    assert coins(page)["gp"] == 81 and page.input_value("#currency [data-field=gp]") == "81"
    assert js(page, "state.items.find(i => i.name === 'Rope').quantity") == 2
    log = js(page, "state.money_log")
    assert log[-1]["kind"] == "bought" and log[-1]["text"] == "2 × Rope" and log[-1]["cp"] == -200
    assert "2 × Rope" in page.text_content("#money-log")
    settled(page)
    assert tome.api("GET", f"/api/characters/{tome.char_id}")["money_log"][-1]["cp"] == -200
    page.keyboard.press("Control+z")
    assert coins(page)["gp"] == 83 and js(page, "state.money_log.length") == 0


def test_expense_short_and_heavy(sheet, page):
    sheet("inventory")
    page.click("#btn-buy")
    page.fill("#trade-dialog [data-k=item]", "Plate Armor")
    assert "1,417 gp short" in page.inner_text("#trade-dialog .warn")
    assert page.is_disabled("#trade-dialog .rest-actions button.primary")
    page.fill("#trade-dialog [data-k=item]", "Anvil")  # no SRD price: type one
    page.fill("#trade-dialog [data-k=qty]", "3")
    page.fill("#trade-dialog [data-k=price]", "1 gp")
    js(page, "refItems.set('anvil', {name: 'Anvil', weight: 200})"); page.fill("#trade-dialog [data-k=price]", "1 gp ")
    assert "over your 225 lb capacity" in page.inner_text("#trade-dialog")
    page.uncheck("#trade-dialog .trade-check input")  # a service: nothing to carry
    page.fill("#trade-dialog [data-k=item]", "A night at the inn")
    page.fill("#trade-dialog [data-k=qty]", "1")
    page.fill("#trade-dialog [data-k=price]", "5 sp")
    page.click("#trade-dialog .rest-actions button.primary")
    assert coins(page) == {"cp": 0, "sp": 5, "ep": 0, "gp": 82, "pp": 0}
    assert js(page, "state.money_log.at(-1).kind") == "spent"
    assert not js(page, "state.items.some(i => /inn/.test(i.name))")


def test_sell(sheet, page):
    sheet("inventory")
    page.click("#btn-sell")
    idx = js(page, "state.items.findIndex(i => i.name === 'Javelin')")
    page.select_option("#trade-dialog select", str(idx))
    page.fill("#trade-dialog [data-k=qty]", "4")
    assert page.input_value("#trade-dialog [data-k=price]") == "1 gp"  # 4 × 5 sp at half price
    page.fill("#trade-dialog [data-k=rate]", "100")
    assert page.input_value("#trade-dialog [data-k=price]") == "2 gp"
    page.click("#trade-dialog .rest-actions button.primary")
    assert js(page, "state.items.find(i => i.name === 'Javelin').quantity") == 2
    assert coins(page)["gp"] == 85
    assert js(page, "state.money_log.at(-1)")["text"] == "4 × Javelin"


def test_loot_split(sheet, page):
    sheet("inventory")
    page.click("#btn-loot")
    page.fill("#trade-dialog [data-k=loot-gp]", "25")
    page.fill("#trade-dialog [data-k=loot-sp]", "8")
    page.fill("#trade-dialog [data-k=split]", "4")
    page.fill("#trade-dialog [data-k=lootItems]", "2 torches, Silver ring")
    page.fill("#trade-dialog [data-k=from]", "Goblin camp")
    text = page.inner_text("#trade-dialog .trade-sum")
    assert "Your share: 6 gp 2 sp + 2 × torches, Silver ring" in text and "1 gp doesn't split evenly" in text
    page.click("#trade-dialog .rest-actions button.primary")
    assert coins(page)["gp"] == 89 and coins(page)["sp"] == 2
    items = {i["name"]: i["quantity"] for i in js(page, "state.items")}
    assert items["Torch"] == 2 and items["Silver ring"] == 1
    entry = js(page, "state.money_log.at(-1)")
    assert entry["kind"] == "found" and entry["cp"] == 620 and entry["text"].startswith("Goblin camp · share of 4")


def test_ask_money(sheet, page):
    sheet("inventory")
    page.click("body", position={"x": 5, "y": 500})
    page.keyboard.press("?")
    page.fill("#ask-input", "can I afford plate armor?")
    page.press("#ask-input", "Enter")
    card = page.locator(".ask-answer").last
    assert card.locator(".ask-value").inner_text() == "No" and "1,417 gp short" in card.inner_text()
    page.fill("#ask-input", "can I afford 2 rope")
    page.press("#ask-input", "Enter")
    card = page.locator(".ask-answer").last
    assert card.locator(".ask-value").inner_text() == "Yes"
    card.locator("button:text-is('Buy…')").click()
    assert page.input_value("#trade-dialog [data-k=price]") == "2 gp"
    page.click("#trade-dialog .rest-actions button.primary")
    page.click("body", position={"x": 5, "y": 500})
    page.keyboard.press("?")
    page.fill("#ask-input", "how much did I spend this session?")
    page.press("#ask-input", "Enter")
    card = page.locator(".ask-answer").last
    assert card.locator(".ask-value").inner_text() == "2 gp" and "today" in card.inner_text()
