# Last Edited and Change Log

**The problem:** you change a note, but its date and history table stay old. You forget to update them, and you cannot trust them.

**The fix:** edit the note. The plugin sets its **last edited** property and adds a row to its **history table**.

![Before and after](https://raw.githubusercontent.com/Virus7976/obsidian-last-edited-plugin/main/docs/media/demo.gif)

```markdown
# SOP History

| Date       | Version | Change  |
| ---------- | ------- | ------- |
| 2026-12-12 | 1       | New SOP |
| 2026-12-13 | 2       | Updated |
```

Good for SOPs, policies, procedures and any note where you need to know when it changed.

- Finds the property you already use (`last`, `updated`, `modified` and more) and keeps its date format.
- Adds one row a day, with the next version number. Only in notes that have the table.
- Opening or reading a note changes nothing.
- Works on desktop and mobile. No data leaves your device.

## Commands

- **Add a history table to this note**
- **Add a history row now**
- **Set the last edited date now**

## Settings

Choose the property name, date format, table headings, how often a row is added, the change text, your name, and folders to skip. To leave one note alone, add the property `change-log: false`.

If **Update modified date** writes the same property, this plugin leaves that property to it.

## License

MIT
