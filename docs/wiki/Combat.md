# Combat

The Combat page puts a whole fight on one page, so you don't switch tabs mid-fight.

![The Combat page](images/combat.png)

## Side column

Sticky on wide screens; on narrow screens it sits above your turn.

- HP with **Damage** and **Heal**, death saves and Exhaustion;
- AC, initiative and speed;
- the round counter (**Start combat**, **Next round**, **End**), what you're concentrating on, and the six saves;
- **spell slots:** a box per slot (click to spend or get it back), and a log of spells cast since the last long rest with **Undo last**. It warns when a second slot is spent in one round;
- limited uses (Channel Divinity, free casts…) as circles, in step with the Resources page; pools like Lay on Hands take an amount;
- senses and defenses, and **Rest** (see [Rests and resources](Rests-and-resources.md)).

## Your turn

Everything you can do on a turn, with the roll each needs:

- the turn's limits, including one spell slot per turn, and [active effects](Active-effects.md) and [conditions](Conditions.md);
- attacks with each equipped weapon, Grapple and Shove. A melee weapon with Thrown gets two rows: melee, and thrown (range, how many you carry, the ranged Disadvantage rules);
- prepared spells, sorted into action, bonus action and reaction, with attack or save DC, dice and slots left;
- class, species and feat features, sorted by the action their text names, with their uses;
- the basic actions and weapon-mastery riders.

Every d20 roll has an [odds](Roll-odds.md) widget.

## Concentration

Losing HP while concentrating (Damage, or typing a lower HP) puts a prompt under Hit points: "Concentration save for Bless? Con save DC 12 (you have +2 + 1d4)", with **Passed** and **Failed — end Bless**. It queues one save per source of damage, and at 0 HP says concentration ends.

## Casting

**Cast** (on each prepared leveled spell, here and on the Spells page) spends the slot, logs the cast and switches on the spell's effect. With more than one way to cast it, it asks which: a free cast from a feature, a higher slot, a pact slot, or as a ritual.
