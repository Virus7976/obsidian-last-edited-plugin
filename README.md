# Last Edited and Change Log

**The problem:** you change a note, but its date and history table stay old. You forget to update them, and you cannot trust them.

**The fix:** edit the note. The plugin sets its **last edited** property and adds a row to its **history table**.

![Before and after](https://raw.githubusercontent.com/Virus7976/obsidian-last-edited-plugin/main/docs/media/demo.gif)

```markdown
# History

| Date       | Version | Change  |
| ---------- | ------- | ------- |
| 2026-12-12 | 1       | New     |
| 2026-12-13 | 2       | Updated |
```

Works on any note. Every note you edit gets the date and, if it has none, a history section. It asks you first. You can turn each one off.

- Finds the property you already use (`last`, `updated`, `modified` and more) and keeps its date format.
- Adds the property to notes that do not have one. You can turn this off.
- Adds one row a day to the history table, with the next version number.
- Opening or reading a note changes nothing.
- Works with tables in callouts.
- A row you delete stays deleted.
- Can keep only the newest rows.
- Puts new rows at the top or the bottom, as you choose.
- Reads tables with column names in several languages, and lets you add your own.
- Names the headings you edited in the change column.
- Records edits made in the Properties panel and checkbox clicks in Reading view.
- Leaves a date it cannot read alone, and does not add a second one.
- Asks on first start before it adds properties to your notes.
- Asks what you are changing at the first edit of the day, in a small bar that does not take your cursor. Your answer goes in the row.
- Right-click a note for its history commands, or to stop recording it.
- Dates can link to your daily notes. Notes to review open as a Bases view.
- English, German, Spanish and French.
- Works on desktop and mobile. No data leaves your device.

## Commands

- **Add a history table to this note**
- **Add a history row now**
- **Add a history row and type the change**
- **Add a history row for a big change** (1.3 to 2.0)
- **Show notes to review**: notes not changed for 90 days, oldest first
- **Sort history table with newest at the top** (or at the bottom)
- **Set the last edited date now**

## Settings

Choose the property name, date format, table headings, how often a row is added, the change text, your name, and folders to skip. Pick folders to include or skip by typing their name. Template folders set in Obsidian or Templater are skipped. To leave one note alone, add the property `change-log: false`.

If **Update modified date**, **Update time on edit** or **Linter** writes the same property, this plugin leaves that property to it.

## License

MIT
