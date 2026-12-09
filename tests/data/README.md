# Test data

`srd-5.2.1.jsonl` is the rules data the browser tests and the data loader's unit tests (`tests/js/rules.test.js`) load. It is in Tome's data format (`docs/data-format.md`), Tome doesn't ship or install it, but you may choose it in Tome to try it out, under its license (below).

## What it contains

Only material from the System Reference Document 5.2.1:

- **Entries:** only those in the SRD 5.2.1 (339 spells, 12 classes, 12 subclasses, 17 feats, 9 species, 4 backgrounds and so on), under their SRD names.
- **Text:** every sentence was checked against the text of the official SRD 5.2.1 PDF (`SRD_CC_v5.2.1.pdf`, SHA-256 `8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87`), comparing letters and digits only. Any paragraph, list item or table row with a sentence not found in the PDF was removed. Some entries therefore have shorter text, or none.
- **Numbers and lists** (spell slots, prices, weights, damage, proficiencies) are game mechanics, kept as given.

It was generated once, on 2026-12-08, by a script that isn't kept: the data's source is the SRD, and a separate project is where SRD data will be built properly. Any replacement must likewise contain only SRD 5.2.1 material.

## License and attribution

This file includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

The file's first record (`"kind": "source"`) carries the same attribution, so it appears on any sheet that uses it. The changes made: the material was converted into Tome's data format, split into one record per entry, and some text was removed (see above). Tome's MIT license doesn't cover this file.
