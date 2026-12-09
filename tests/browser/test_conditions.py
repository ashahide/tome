"""Conditions: switched on in the Conditions card, they change rolls, Speed and defenses."""

from conftest import MISSING_TIPS, js

ASK = "q => { const [a] = Ask.ask(q); return {name: a.entry?.name, value: a.value, lines: (a.lines || []).join(' / ')}; }"


def cond(page, name):
    page.click(f"#conditions-card .cond:text-is('{name}')")


def test_poisoned(sheet, page, tome):
    sheet("combat")
    assert page.inner_text("#conditions-card .empty-note").startswith("None")
    hit = js(page, "attackRows()[0].hit")
    cond(page, "Poisoned")
    assert js(page, "state.conditions") == ["Poisoned"]
    assert js(page, "attackMode(attackRows()[0])") == "dis"
    assert js(page, "attackRows()[0].hit") == hit  # Disadvantage, not a penalty
    assert page.locator("#page-combat .d20w.dis").count() >= 1
    assert "Disadvantage on your attacks" in page.inner_text("#conditions-card .cond-lines")
    assert "Poisoned" in page.inner_text("#summary")
    # Ability checks too, and the passive score drops by 5; saves don't change.
    assert js(page, "rollReasons('check', 'wis', 'Perception').mode") == "dis"
    assert js(page, "passiveScore('Perception', 'wis')") == js(page, "10 + skillBonus('Perception', 'wis')") - 5
    assert js(page, "rollReasons('save', 'con').mode") == "normal"
    page.wait_for_function("() => !dirty && !saving")
    assert tome.character(page)["conditions"] == ["Poisoned"]
    cond(page, "Poisoned")
    assert js(page, "attackMode(attackRows()[0])") == "normal"


def test_cancelling_and_speed(sheet, page):
    sheet("combat")
    cond(page, "Invisible")
    assert js(page, "attackMode(attackRows()[0])") == "adv"
    assert js(page, "rollReasons('initiative', 'dex').mode") == "adv"
    cond(page, "Poisoned")
    assert js(page, "attackMode(attackRows()[0])") == "normal"  # Advantage and Disadvantage cancel
    cond(page, "Grappled")
    assert js(page, "effectiveSpeed().speed") == 0
    assert any("Grappled" in r[0] for r in js(page, "effectiveSpeed().calc.rows"))


def test_unconscious_implies_prone_and_incapacitated(sheet, page):
    sheet("combat")
    js(page, "state.effects = [{name: 'Shield of Faith', rounds_left: 100, target: ''}]; labelEdit('Shield of Faith'); markDirty(); recompute()")
    cond(page, "Unconscious")
    assert page.locator("#conditions-card .cond.implied").all_inner_texts() == ["Incapacitated", "Prone"]
    assert js(page, "state.effects") == []  # concentration breaks
    assert js(page, "rollReasons('save', 'dex').fail") == ["Unconscious"]
    assert page.locator("#saves .d20w.fails").count() == 2
    assert any("Advantage" in n for n in js(page, "computeAC().calc.notes"))
    cond(page, "Prone")  # implied: can't be switched off on its own
    assert js(page, "state.conditions") == ["Unconscious"]
    page.keyboard.press("Control+z")  # undo the Unconscious, and the effect comes back
    page.wait_for_function("() => state.conditions.length === 0")
    assert [e["name"] for e in js(page, "state.effects")] == ["Shield of Faith"]


def test_zero_hp_is_unconscious(sheet, page):
    sheet("combat")
    js(page, "state.current_hp = 0; recompute()")
    assert js(page, "conditionsInPlay().map(condLabel)") == ["Unconscious (at 0 HP)", "Prone (Unconscious)", "Incapacitated (Unconscious)"]
    assert js(page, "state.conditions") == []


def test_petrified_resists_everything(sheet, page):
    sheet("combat")
    cond(page, "Petrified")
    d = js(page, "defenses()")
    assert {"type": "All damage", "from": "Petrified"} in d["resist"]


def test_what_if(sheet, page):
    sheet("combat")
    before = js(page, "JSON.stringify(state)")
    a = page.evaluate(ASK, "AC while prone")
    assert a["value"] == "18 (no change)" and "Advantage from within 5 ft" in a["lines"]
    a = page.evaluate(ASK, "what if I'm poisoned")
    assert "with Disadvantage" in a["lines"] or "with Disadvantage" in a["value"]
    a = page.evaluate(ASK, "speed if I'm grappled")
    assert a["value"] == "30 ft → 0 ft"
    a = page.evaluate(ASK, "dex save while restrained")
    assert "with Disadvantage" in a["value"]
    a = page.evaluate(ASK, "what if I'm stunned")
    assert "fails automatically" in a["lines"]
    a = page.evaluate(ASK, "what if i cast bless while concentrating on shield of faith")
    assert "Shield of Faith would end" in a["lines"]  # "while concentrating" is still a starting point
    assert js(page, "JSON.stringify(state)") == before


def test_tips(sheet, page):
    sheet("combat")
    cond(page, "Prone")
    assert page.evaluate(MISSING_TIPS, "#conditions-card") == []
