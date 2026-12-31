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
- Says what changed in the change column: the heading and the words, such as `Setup: added "Check the oil"`. No AI, and nothing leaves your device.
- Opening a note, a Git pull or a sync is not counted as your edit.
- Records edits made in the Properties panel and checkbox clicks in Reading view.
- Leaves a date it cannot read alone, and does not add a second one.
- Asks on first start before it adds properties to your notes.
- Your own words go above the automatic text. Type them in the table, or use a command. The plugin keeps them.
- Can ask what you are changing, in a small bar or a popup. This is off at first.
- Right-click a note for its history commands, or to stop recording it.
- Dates can link to your daily notes. Notes to review open as a Bases view.
- Offers your past answers while you type.
- Can skip very small edits, such as one typo.
- Can list the notes you changed in today's daily note.
- Can show the last edited date and the status at the bottom of the window (desktop).
- One list of every change in every note.
- English, German, Spanish and French.
- Notes made by the Obsi phone apps get only the date, so the app can write them again. You can change this.
- Works on desktop and mobile. No data leaves your device.

## Approval steps

For work instructions and other notes that someone must check. All of it is optional.

- Set your own steps, in order: `draft, review, approved`. The plugin keeps the step in the `status` property.
- Move a note with **Move to the next step** or **Change status** (both in the right-click menu too). **Move back one step** and **Approve this note** are in **More history actions**.
- Each step can add a history row. **Approve** can write who approved and when, and can raise the version.
- Turn off **Record who approved and when** if only you use the vault.
- **Back to draft after an edit** moves a changed note back, so an approval is never out of date.
- **Mark as reviewed** adds a row without a new version. A note can set its own `review-every: 6 months`.
- **Who can approve** takes a list of names. It is a reminder, not a lock.

## Commands

- **Add a history row now**
- **Add a history row and type the change**
- **Jump to a change in this note**: goes to the heading the row changed
- **Jump to the history table and back**
- **Change status**, **Move to the next step**
- **Show notes to review**: notes not changed for 90 days, oldest first
- **Show notes by status**
- **Find a note I worked on**: by name, folder, day or what changed
- **Show recent changes in all notes**
- **Add history tables to all notes**: shows how many notes will change, and waits for your yes
- **More history actions…**: one list of what you run now and then. For this note: add a row for a big change (1.3 to 2.0), add your words to today's row, set the last edited date now, mark as reviewed, approve, move back one step, add a history table, sort the table newest at the top or bottom, record this note or not. For all notes: today's changes, add history tables to a folder, add missing dates from file dates (all notes or a folder), and undo the change to many notes.

The right-click menu of a note (the Menu key opens it) has the history actions you use most, and a folder's menu adds tables or dates to that folder.

## Settings

Your name is kept on each device, so a team does not sign with one name. Choose the property name, date format, table headings, how often a row is added, the change text, your name, and folders to skip. Pick folders to include or skip by typing their name. Template folders set in Obsidian or Templater are skipped. To leave one note alone, add the property `change-log: false`.

If **Update modified date**, **Update time on edit** or **Linter** writes the same property, this plugin leaves that property to it.

## License

MIT
