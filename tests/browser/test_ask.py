"""The Ask panel: questions answered from the sheet's own numbers."""

import pytest

from conftest import MISSING_TIPS, js

ASK = """q => Ask.ask(q).map(a => ({kind: a.kind, name: a.entry?.name, type: a.entry?.type, value: a.value,
  lines: (a.lines || []).join(' / '), also: (a.also || []).map(e => e.name + '/' + e.type),
  options: (a.options || []).map(e => e.name), suggestions: (a.suggestions || []).map(e => e.name)}))"""


def ask(page, q):
    return page.evaluate(ASK, q)


def one(page, q):
    (a,) = ask(page, q)
    assert a["kind"] == "answer", (q, a)
    return a


# Each question, the thing it should find, and the sheet's own value for it.
SAME_AS_SHEET = [
    ("What's my AC?", "Armor Class", "String(computeAC().ac)"),
    ("whats my armour class", "Armor Class", "String(computeAC().ac)"),
    ("initiative?", "Initiative", "signed(initiative())"),
    ("what's my speed", "Speed", "effectiveSpeed().speed + ' ft'"),
    ("proficiency bonus", "Proficiency bonus", "signed(profBonus())"),
    ("passive perception?", "Passive Perception", "String(passiveCalc('Perception', 'wis').total)"),
    ("what's my athletcs", "Athletics", "String(skillCalc({name: 'Athletics', ability: 'str'}).total)"),
    ("persuasion", "Persuasion", "String(skillCalc({name: 'Persuasion', ability: 'cha'}).total)"),
    ("strength save?", "Strength saving throw", "signed(saveBonus('str'))"),
    ("wis save", "Wisdom saving throw", "signed(saveBonus('wis'))"),
    ("what is my strength", "Strength", "`${state.str} (${signed(abilityMod('str'))})`"),
    ("spell save dc", "Spell save DC", "String(8 + profBonus() + abilityMod('cha'))"),
    ("spell attack bonus", "Spell attack bonus", "signed(profBonus() + abilityMod('cha'))"),
    ("what level am I", "Character level", "String(totalLevel())"),
    ("how many gp", "Gold pieces", "state.gp + ' GP'"),
    ("how many javelins", "Javelin", "String(state.items.find(i => i.name === 'Javelin').quantity)"),
]


@pytest.mark.parametrize("q,name,sheet_value", SAME_AS_SHEET, ids=[x[0] for x in SAME_AS_SHEET])
def test_answers_match_the_sheet(sheet, page, q, name, sheet_value):
    sheet("combat")
    a = one(page, q)
    assert a["name"] == name
    assert a["value"] == js(page, sheet_value)


def test_answers_follow_the_sheet(sheet, page):
    sheet("combat")
    assert one(page, "How many spell slots are left?")["value"] == "3 of 3 left"
    assert one(page, "How much Lay on Hands is left?")["value"] == "15 of 15 HP"
    js(page, "state.spell_slots[1] = 2; state.resources.find(r => r.name.startsWith('Lay on')).used = 6;"
             "state.hit_dice_used = {10: 1}; state.current_hp = 20")
    assert one(page, "How many spell slots are left?")["value"] == "1 of 3 left"
    assert one(page, "how many 1st level slots do i have")["value"] == "1 left"
    assert one(page, "how many 2nd level slots")["value"] == "None"
    assert one(page, "How much Lay on Hands is left?")["value"] == "9 of 15 HP"
    assert one(page, "How many hit dice do I have left")["value"] == "2d10 left"
    assert one(page, "hp")["value"] == "20 / 31"
    assert one(page, "how many times can I cast shield of faith")["value"] == "1"


def test_kinds_of_question(sheet, page):
    sheet("combat")
    # "how many" wants the use; "what is" wants the feature.
    a = one(page, "how many channel divnity uses")
    assert (a["name"], a["type"], a["value"]) == ("Channel Divinity", "resource", "2 of 2 left")
    assert "Channel Divinity/feature" in a["also"]
    a = one(page, "what is channel divinity")
    assert (a["name"], a["type"]) == ("Channel Divinity", "feature")
    # On the sheet beats the rules, with the namesake offered.
    a = one(page, "what is shield")
    assert (a["name"], a["type"]) == ("Shield", "item") and "Shield/rules spell" in a["also"]
    a = one(page, "what is fireball")
    assert a["type"] == "rules spell" and "isn't on your sheet" in a["lines"]
    a = one(page, "what is shild of faith")
    assert (a["name"], a["type"]) == ("Shield of Faith", "spell")
    assert one(page, "what is prone")["type"] == "condition"
    # Two things in one question.
    assert [a["name"] for a in ask(page, "AC and initiative")] == ["Armor Class", "Initiative"]


def test_no_guessing(sheet, page):
    sheet("combat")
    (a,) = ask(page, "what is my favourite colour")
    assert a["kind"] == "none" and a["suggestions"] == []
    (a,) = ask(page, "how many dragons are there")
    assert a["kind"] == "none" and "Summon Dragon" in a["suggestions"]


def test_panel(sheet, page):
    sheet("combat")
    assert page.locator("#ask-panel").is_hidden()
    page.click("body", position={"x": 5, "y": 500})
    page.keyboard.press("?")
    assert page.locator("#ask-panel").is_visible()
    assert js(page, "document.activeElement.id") == "ask-input"
    page.locator(".ask-chip:text-is('What\\'s my AC?')").click()
    assert page.locator(".ask-answer .ask-value").last.inner_text() == page.inner_text("#ac")
    page.fill("#ask-input", "what is prone")
    page.press("#ask-input", "Enter")
    page.wait_for_selector(".ask-answer >> nth=-1 >> text=Restricted Movement")
    page.fill("#ask-input", "how many dragons")
    page.press("#ask-input", "Enter")
    page.locator(".ask-answer").last.locator(".ask-chip").first.click()  # a suggestion answers about it
    assert page.locator(".ask-answer").last.locator(".ask-about b").inner_text()
    page.fill("#ask-input", "what is shield of faith")
    page.press("#ask-input", "Enter")
    page.locator(".ask-answer").last.locator("button:text-is('Show on sheet')").click()
    assert js(page, "document.body.dataset.page") == "spells"
    assert page.evaluate(MISSING_TIPS, "#ask-panel") == []
    page.press("#ask-input", "ArrowUp")
    assert page.input_value("#ask-input") == "what is shield of faith"
    page.press("#ask-input", "Escape")
    assert page.locator("#ask-panel").is_hidden()
