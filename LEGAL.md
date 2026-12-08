# Legal notice

**Summary:**
- Tome is a free, non-commercial, independent fan tool for tabletop play.
- It is **not** affiliated with, endorsed, sponsored or approved by Wizards of the Coast LLC.
- Tome **contains no game rules content**. It loads rules from data files its user provides. Each file's license governs that data, and Tome shows each file's attribution.
- The project's source code is under the MIT License (see [LICENSE](LICENSE)). That license doesn't cover any rules data.
- It is a **personal project**. Any views or opinions in it are the author's own (see [section 5](#5-personal-project)).

This notice describes the project accurately and in good faith; it is not legal advice.

---

## 1. Rules data

Tome's code has no rules built in: no spells, classes, items or rules text. The user loads rules data with `tome import`, from files in Tome's format ([docs/data-format.md](docs/data-format.md)). Tome downloads nothing.

- **The data's license is the data's own.** Whoever makes or provides a data file is responsible for having the right to its contents. Tome makes no claim about any data file.
- **Attribution travels with the data.** Every data file starts with a `source` record naming its title, its license and any attribution that license requires. Tome stores it and shows it in the footer of every page and every sheet file it compiles from that data.
- **Sharing sheet files.** A compiled sheet file contains the rules data it uses. If you share one, the data's license applies to it: leave its attribution in place.
- **Your own content.** Text you type into a sheet (notes, journal entries, homebrew) is your own. If you copy rules text from a book you own into a sheet, keep that sheet for your own use.

## 2. Test data (SRD 5.2.1)

The repository includes rules data for its tests: `tests/data/srd-5.2.1.jsonl`. It contains only material from the System Reference Document 5.2.1, which Wizards of the Coast released under the Creative Commons Attribution 4.0 International License (CC-BY-4.0). The attribution its Legal Information page requires:

> This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

- **Changes made:** converted into Tome's data format, split into one record per entry, and text removed wherever a sentence could not be matched word for word to the official SRD 5.2.1 PDF. Details are in [tests/data/README.md](tests/data/README.md). None of these changes are endorsed by Wizards of the Coast.
- **No other attribution:** as the SRD 5.2.1 asks, nothing in Tome credits Wizards of the Coast otherwise. The statements here that Tome is *not* affiliated with Wizards are disclaimers, not attribution.
- **No warranty:** as Section 5 of CC-BY-4.0 states, the material is provided as-is.

## 3. Non-commercial use

Tome is made for personal, non-monetary use at the gaming table. It is free. It involves no payments, sales, subscriptions, advertising, sponsorships or donations, and has no paid version. It has no accounts and collects nothing. Everything runs on the user's own computer.

## 4. Trademarks

"Dungeons & Dragons", "D&D" and other Wizards of the Coast product names and marks are trademarks of Wizards of the Coast LLC. Tome uses none of them as its name, in its branding or to suggest any connection. This file mentions them only to make clear that no connection exists. Tome describes itself only as "5E compatible". All other trademarks belong to their respective owners.

## 5. Personal project

Tome is written and maintained by one person, in a personal capacity. Any views, opinions, choices and content in this project are the author's own. They do not represent, and should not be attributed to, any current or former employer, client, organization or other affiliation of the author. None of them has sponsored, endorsed or reviewed this project.

## Concerns

If you believe anything in this project goes beyond what the applicable licenses and policies allow, please [open an issue](https://github.com/ashahide/tome/issues). Concerns will be answered and corrections made promptly, and any material in question will be removed.
