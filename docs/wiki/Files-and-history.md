# Files and history

## The sheet file

A character's file is a copy of Tome with three things inside: the character, the rules data it uses, and its saved history. Opening the file opens the sheet, offline.

- **Saving:** **Save** or Ctrl+S. Chrome, Edge and Brave save into the file in place, and **Autosave** (in Settings) saves as you go. Firefox and Safari download a new copy each time.
- **Backups:** copy the file. **Export JSON** saves the character alone, for other tools; Tome can't open it again.
- **A newer Tome:** open the new `tome.html`, choose **Open a sheet file…** and pick the character's file. Saving writes the new Tome into that file, keeping the character and its history (other browsers download an updated copy).

## Undo and history

- **Undo and Redo** (Ctrl+Z, Ctrl+Shift+Z) step through this session's edits. Buying, looting, preparing spells and similar actions are one step each.
- **History** lists saved versions: when, what changed, and labels such as "Long rest". Saves within 3 minutes of each other share a version, and the newest 50 are kept, in the file. **Restore** brings a version back as a new edit, so it can be undone.

## Sheets from other people

A sheet file is a web page. One that someone else has changed could run their code if you open it directly. Open it from your own Tome instead: start `tome.html` and choose **Open a sheet file…**. Tome then reads only the file's data, checks its rules data like any [rules data](Rules-data.md) file, and saving writes your Tome's code into it.

Opening a sheet never contacts a server: the page blocks loading anything from the network, and a portrait must be an image kept in the file.
