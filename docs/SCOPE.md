# Scope

One job: when a note changes, record that it changed. In the note, as plain Markdown.

## In 0.1.0

| Need | How |
| ---- | --- |
| Set "last edited" | Finds your property (`last`, `modified`, `updated`, ...) and keeps its date format |
| Any note | Adds the property when missing (setting, on) |
| Table for every note | Setting, off by default |
| History row | Date, next version, change text, author |
| No noise | One row a day, or one row after a break |
| Old tables | Matches common headings and column names, newest-first or oldest-first |
| `version` property | Updated with the table, only if the note has one |
| Only real edits | Opening a note changes nothing (setting can change this) |
| Skip notes | Folders, `change-log: false`, Excalidraw drawings, templates |
| Start a table | Command |
| Another date plugin | Does not write the same property twice |

## Left out on purpose

- Full note backups and diffs: Obsidian File recovery does this.
- A "created" date: templates do this.
- Changes made outside Obsidian or by sync: the device that made the edit records them.
- Edits made only in the Properties panel.
- AI change summaries.
- Updating many old notes at once: it would give them false dates.

## Maybe later

- Ask for the change text in a small box.
- A "review every N months" reminder for SOPs.
