"""What-if questions: worked out on a scratch copy, never on the sheet."""

import pytest

from conftest import js

ASK = """q => Ask.ask(q).map(a => ({kind: a.kind, name: a.entry?.name, value: a.value, lines: (a.lines || []).join(' / ')}))"""


def what_if(page, q):
    (a,) = page.evaluate(ASK, q)
    assert a["kind"] == "answer" and a["name"].startswith(("What if", "Chance")), (q, a)
    return a


@pytest.fixture
def ready(sheet, page):
    sheet("combat")
    before = js(page, "JSON.stringify(state)")
    yield page
    assert js(page, "JSON.stringify(state)") == before, "a what-if question changed the sheet"
    assert js(page, "dirty") is False


def test_effects(ready):
    page = ready
    ac = js(page, "computeAC().ac")
    assert what_if(page, "AC with Shield of Faith?")["value"] == f"{ac} → {ac + 2}"
    a = what_if(page, "what's my AC if I cast shield of faith")
    assert a["value"] == f"{ac} → {ac + 2}" and "Spends a 1st-level slot" in a["lines"]
    a = what_if(page, "what if i cast shield of faith on aldric")
    assert "Your own numbers don't change" in a["lines"] and a["value"] == "3 of 3 left → 2 of 3 left"
    a = what_if(page, "what if i cast bless while concentrating on shield of faith")
    assert f"AC {ac + 2} → {ac}" in a["lines"]  # Bless ends Shield of Faith
    assert "Shield of Faith would end" in a["lines"]
    a = what_if(page, "speed with longstrider")
    assert a["value"] == "30 ft → 40 ft" and "isn't one of yours" in a["lines"]
    assert "1d8+4" in what_if(page, "what if I rage")["value"]  # Rage damage +2 at low level


def test_damage_and_healing(ready):
    page = ready
    assert what_if(page, "what if I take 14 damage")["value"] == "31 / 31 → 17 / 31"
    a = what_if(page, "what if I take 14 poison damage")
    assert a["value"] == "31 / 31 → 24 / 31" and "Dwarven Resilience" in a["lines"]  # resistance halves it
    a = what_if(page, "what if I take 40 damage")
    assert a["value"] == "31 / 31 → 0 / 31" and "Unconscious" in a["lines"]
    assert "instant death" in what_if(page, "what if I take 62 damage")["lines"]  # 31 left over = HP maximum
    js(page, "state.effects = [{name: 'Bless', rounds_left: 10, target: ''}]")
    assert "DC 10" in what_if(page, "what if I take 14 damage")["lines"]  # concentration save
    assert "DC 12" in what_if(page, "what if I take 25 damage")["lines"]
    js(page, "state.effects = []")
    a = what_if(page, "what if I heal 10")
    assert a["value"] == "No change" and "wasted" in a["lines"]


def test_abilities_and_gear(ready):
    page = ready
    a = what_if(page, "what if my strength was 18")
    assert a["value"] == "+4 → +6" and "1d8+4 bludgeoning" in a["lines"]  # Warhammer first
    assert what_if(page, "athletics with 18 strength")["value"] == "+4 → +6"
    assert what_if(page, "what if i had +2 charisma")["value"] == "15 (+2) → 17 (+3)"
    assert what_if(page, "spell save dc with 18 charisma")["value"] == "12 → 14"
    assert what_if(page, "AC without my shield")["value"] == "18 → 16"
    a = what_if(page, "what if I wear plate armor")
    assert a["value"] == "18 → 20" and "Takes off Chain Mail" in a["lines"]
    a = what_if(page, "with 2 levels of exhaustion")
    assert a["value"] == "30 ft → 20 ft" and "Initiative: −1 → −5" in a["lines"]


def test_odds(ready):
    page = ready
    assert what_if(page, "chance to hit AC 15 with my warhammer")["value"] == "50%"  # +4 needs an 11
    assert what_if(page, "chance to hit AC 15 with advantage")["value"] == "75%"
    assert what_if(page, "chance to hit AC 15 with disadvantage")["value"] == "25%"
    assert what_if(page, "chance to hit AC 13 with bless")["value"] == "60% → 72%"


def test_rest(ready):
    page = ready
    a = what_if(page, "what if I take a short rest")
    assert a["value"] == "Short rest" and "Hit points: already full" in a["lines"]


def test_not_what_if(ready):
    page = ready
    (a,) = page.evaluate(ASK, "what is shield of faith")
    assert a["name"] == "Shield of Faith"
    (a,) = page.evaluate(ASK, "how many times can I cast shield of faith")
    assert a["name"] == "Shield of Faith" and a["value"] == "3"
    (a,) = page.evaluate(ASK, "what if I take a short rest with my shortbow")  # "short" isn't the Shortbow
    assert "Shortbow" not in a["name"]


def test_in_the_panel(ready):
    page = ready
    page.click("#ask-fab")
    page.fill("#ask-input", "AC with shield of faith")
    page.press("#ask-input", "Enter")
    card = page.locator(".ask-answer").last
    assert card.locator(".ask-value").inner_text() == "18 → 20"
    card.locator("summary").click()
    assert "AC" in card.locator(".ask-work").inner_text()
