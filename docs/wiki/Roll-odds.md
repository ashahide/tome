# Roll odds

Every row that rolls a d20 (attacks, saves, skills, initiative, death saves, concentration) has a small odds widget beside the roll.

- **The shape:** a histogram of the possible totals: 20 equal bars for d20+4, with rounded edges once dice like Bless's 1d4 are added.
- **The marks:** every 5 points, with the chance to reach each ("10+ 75% · 15+ 50% · 20+ 25%"). On the saves and skills lists the widgets share one scale, so better bonuses sit further right.
- **Rules:** attacks count a natural 1 as a miss and a natural 20 as a hit. Disadvantage (Stealth in chain mail) uses the lower of two d20s.
- **Against a target:** click an attack's widget for its odds in plain words: the AC to expect (a typical foe at your level), what you need on the die, and average damage on a hit, on a crit and per swing.
- **Learn its AC:** log each total that hit or missed. Bayes' rule narrows the AC (a hit with 17 means AC ≤ 17; a miss with 12 means AC > 12), and every attack's odds update. Ending combat or **New target** forgets the log.

The odds bars can be turned off in Settings.
