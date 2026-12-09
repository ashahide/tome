# What if

What-if questions in [Ask](Ask.md) are worked out on a scratch copy of the character: nothing on the sheet changes. The answer gives what you asked about, before → after ("AC with Shield of Faith?" 18 → 20), what else would change, and anything to know.

| About | Ask |
|---|---|
| Spells and effects | "what if I cast Bless" (spends the slot, or a free cast first), "with Haste", "without Bless", "cast Shield of Faith on Aldric" (an ally: your numbers stay), "Bless while concentrating on Shield of Faith" (which would end) |
| Damage and healing | "what if I take 14 poison damage" (resistances, temporary HP, the concentration DC, 0 HP and instant death), "heal 10", "10 temp HP" |
| Abilities and gear | "Strength 18", "+2 Charisma", "AC without my shield", "what if I wear plate armor" (notes a Strength requirement and Stealth Disadvantage) |
| Exhaustion and rests | "with 2 levels of exhaustion", "what if I take a short rest" |
| Conditions | "AC while prone", "what if I'm stunned" (Strength and Dexterity saves fail; concentration would end) |
| Hit chances | "chance to hit AC 15 with my warhammer", with advantage, disadvantage or Bless |

In the code, `hypothetically(change, compute)` in `sheet.js` runs any calculation on a changed copy, and `web/static/whatif.js` reads the question.
