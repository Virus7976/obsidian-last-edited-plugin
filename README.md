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

Works on any note. The date goes on every note you edit. History rows go in notes with a history table, or in every note if you turn that on.

- Finds the property you already use (`last`, `updated`, `modified` and more) and keeps its date format.
- Adds the property to notes that do not have one. You can turn this off.
- Adds one row a day to the history table, with the next version number.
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
