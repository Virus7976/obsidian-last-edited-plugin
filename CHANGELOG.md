## 0.8.0

- **A shorter command list.** 12 commands instead of 29: the ones you repeat or bind a key to. The rest is in one new command, **More history actions…**, a list you search like any other.
- Moved into More history actions (a hotkey you set on one of these stops working): Add a history row for a big change, Set the last edited date now, Add a history table to this note, Add your words to today's history row, Sort history table (newest at the top or the bottom), Mark as reviewed, Approve this note, Move back one step, Record this note or not, Show today's changes in all notes, Add history tables to a folder, Add missing dates from file dates, Add missing dates in a folder, Undo the change to many notes.
- Removed: one command per status step (Set the status to draft, and so on). Use **Change status**, or **Move to the next step**.
- Mark as reviewed and Change status stay in the right-click menu of a note, and the folder items stay in a folder's menu.

## 0.7.0

- Works with the keyboard alone. After every list, popup and command the cursor is back in the note, even after you were typing in a table cell.
- **Undo the change to many notes**: the notice's Undo button as a command, so it works after the notice is gone.
- **Add history tables to a folder** and **Add missing dates in a folder**: the folder items of the file menu, without the menu.
- **Record this note or not**: the file menu's "Do not record this note" as a command. A notice says which way it went.
- **Add your words to today's history row** puts the cursor in the question bar when it is open. Esc on the bar's buttons closes it and goes back to the note.
- The step commands are now called "Set the status to draft" and so on, so typing "change status" finds **Change status** first.
- Deleting a folder in settings leaves the keyboard on the list.
- Fixed: with the cursor in a history table cell (after **Jump to the history table**), a status, date or row change was silently not written. The keyboard now stays in the note too.
- Fixed: **Jump to a change** could land a few lines off just after a row was written.
- Lists show no key hints on a phone.

## 0.6.0

- A change made by one of your other plugins is said in plain words in the history row: "Clips added a quote", "Reel added a film quote from Blade Runner", "Hours logged time for School/Math".
- The keys at the bottom of every list read like the quick switcher: ↑↓ to navigate, ↵ to open, Ctrl+Enter to open in a new tab, Esc to dismiss.

## 0.5.0

- **Find a note I worked on**: the notes you changed in the last 90 days, newest first. Type part of its name, its folder, a day (today, monday, 2026-12-14) or words from its last change. Ctrl+Enter opens it in a new tab.
- **Jump to a change in this note**: pick a row by typing, and the cursor goes to the heading it changed.
- **Jump to the history table and back**: one key to the newest row, the same key back to where you were.
- **Show today's changes in all notes**.
- Recent changes open the note at its history row.
- Notes made by the Obsi phone apps get only the date, so the app can write them again. You can record them fully or leave them alone.
- The date at the bottom of the window fades while a row waits to be written.
- A heading link with its own name, such as `[[#Setup\|Steps]]`, shows that name in the lists.
- Right-click on the vault itself now adds tables and dates to every note.
- Recent changes and notes to review show the note's name on top, with the day, folder and change under it, like the quick switcher.
- Notes to review say "200 days without a change" and the date, not a bare number.
- Every list shows its keys at the bottom. Recent changes, notes to review and notes by status open in a new tab with Ctrl+Enter.
- Adding tables or dates to many notes now shows the folder and the first notes it will change before you say yes.
- When a list is empty, the message says what to do: which command adds a table, which steps there are, or the review days it used.
- The question bar has bigger buttons on a phone.
- Clearer help under **Break in minutes** and **Review after days**.
- Adding tables or dates to many notes ends with an **Undo** button. It puts back every note you have not changed since.
- Each settings page shows what it is set to, such as the steps or the folders, without opening it.
- Sliders show their number with its unit, such as 90 days or 30 min.
- Notes by status show the note's name on top, with the step and folder under it, and how many notes are at each step.

## 0.4.0

- Your own words go above the automatic text and are never replaced. Type them in the table, or use **Add your words to today's history row**.
- The question box is off unless you turn it on. It now sits at the bottom and takes clicks.
- Each changed heading is a link, on its own line in the row.
- A long paragraph shows the words around the change.
- The row says what changed: the heading and the words, such as `Setup: added "Check the oil"`.
- Opening a note, a Git pull or a sync is no longer counted as your edit.
- Clicks in the file list and other side panes are ignored.

## 0.3.0

- Approval steps you choose, with commands to move a note, a history row per step, and back to draft after an edit.
- Recording who approved and when can be turned off.
- Mark as reviewed. A note can set its own review time.
- Change today's text, past answers offered, small edits skipped, status at the bottom of the window.
- All changes in one list, notes by status, changed notes in the daily note.
- Add tables or missing dates to a folder or all notes.
- Folder rules for tables, and your own columns.
- Your name stays on each device. A second person on the same day gets their own row.
- Tables inside hidden comments are left alone. The popup waits until you stop typing.
- Smaller build.
- Asks what you are changing, in a small bar over the note, a popup, or not at all.
- The "What changed?" box shows where to type.
- A new property shows in the note at once, with a date picker.
- New dates are written the way Obsidian writes them.
- Excluded files are skipped. New tables use your daily note date format.
- Right-click menu, command icons, links to daily notes, review as a Bases view.
- German, Spanish and French.
- A note with no history section gets one.
- A table with only a date and a description is no longer treated as a change log.
- A history row you delete stays deleted.
- Renaming a note right after an edit keeps the update.
- Tables in callouts work.
- Changes made in other plugins' views are recorded.
- Template folders are skipped. Folders are picked by search, and you can record only some.
- Settings are shorter, with the rest in pages.
- New: show notes to review, big version steps, and a row limit.
- A date in a style the plugin cannot read no longer gets a second date property. More styles are read.
- Tables in other languages work, and you can set the column names.
- Kanban boards and other special notes get no table.
- Closing Obsidian right after an edit still records it.
- The change column names the headings you edited.
- New command: add a history row and type the change.
- New commands: sort the history table, newest at the top or bottom.
- The next version number is right when new rows go to the top of an old table.
- Edits in the Properties panel and checkbox clicks are recorded.
- Leaves the date to Update time on edit and Linter too.
- Asks on first start before adding properties to notes.

![Before and after](https://raw.githubusercontent.com/Virus7976/obsidian-last-edited-plugin/main/docs/media/demo.gif)

## 0.2.0

- Works on every note: a note with no date property gets one. You can turn this off.
- A history table with date, version and change columns works under any heading.
- New setting: give every note a history table.

![Before and after](https://raw.githubusercontent.com/Virus7976/obsidian-last-edited-plugin/main/docs/media/demo.gif)

## 0.1.1

- Your cursor stays in place when it is at the start of the line under the history table.

![Before and after](https://raw.githubusercontent.com/Virus7976/obsidian-last-edited-plugin/main/docs/media/demo.gif)

## 0.1.0

First version.

- Sets the last edited property when you edit a note. It finds the property you already use.
- Adds a row to the history table with the date and the next version number.
- Commands to add a table, add a row, or set the date now.
