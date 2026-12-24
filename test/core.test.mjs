import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, addToList, comparable, describe, sameParts, apply, bump, changedSize, historyRows, madeByApp, period, statusOf, statusProps, stepFrom, dueForReview, formatOf, reviewBase, plan, sortRows, textDiff, undoText, shortList, stepCounts, summaries, byPlugins, pluginSentence, WORDS } from "../test-out/core.mjs";

const now = (f) => (f.includes("HH") ? "2026-12-13T08:00:00-07:00" : "2026-12-13");
const run = (note, over = {}, job = {}) => {
	const lines = note.split("\n");
	return apply(lines, plan(lines, { settings: { ...DEFAULTS, addTable: false, ...over }, now, stamp: true, row: "auto", ...job })).join("\n");
};

const OLD = { changeText: "Updated {sections}" };

const SOP = `---
last: 2026-12-12T09:15:16-07:00
topic:
---
# SOP History

| Date | Version | Change |
| ---- | ------- | ------ |
| 2026-12-12 | 1 | New SOP |
`;

test("stamps the property and adds the next row", () => {
	const out = run(SOP);
	assert.match(out, /^last: 2026-12-13T08:00:00-07:00$/m);
	assert.match(out, /\| 2026-12-12 \| 1 \| New SOP \|\n\| 2026-12-13 \| 2 +\| Updated \|\n$/);
});
test("one row a day", () => assert.equal(run(run(SOP)), run(SOP)));
test("a forced row is added the same day", () => assert.match(run(run(SOP), {}, { row: "force" }), /\| 2026-12-13 \| 3 /));
test("newest first tables grow at the top", () => {
	const out = run("# History\n| Date | Version |\n|---|---|\n| 2026-12-02 | 1.1 |\n| 2026-12-01 | 1.0 |", { addMissing: false });
	assert.equal(out.split("\n")[3], "| 2026-12-13 | 1.2 |");
});
test("other tables are left alone", () => {
	const note = "---\nx: 1\n---\n# Prices\n| Date | Notes |\n|---|---|\n\n# History\ntext\n```\n| Date | Change |\n|---|---|\n```";
	assert.equal(run(note, { addMissing: false }), note);
});
test("a heading that ends the section stops the search", () => {
	const note = "# History\n# Prices\n| Date | Change |\n|---|---|";
	assert.equal(run(note, { addMissing: false }), note);
});
test("a date-only property stays date-only", () => assert.equal(run("---\nupdated: \"2026-01-01\"\n---"), "---\nupdated: \"2026-12-13\"\n---"));
test("a surname is not a date", () => assert.match(run("---\nlast: Smith\n---"), /^last: Smith\nlast-edited: /m));
test("any note gets the property", () => {
	assert.equal(run("hi", { addMissing: false }), "hi");
	assert.equal(run("hi"), "---\nlast-edited: 2026-12-13T08:00:00-07:00\n---\nhi");
});
test("another plugin's property is left alone", () => assert.match(run(SOP, {}, { leave: ["last"] }), /^last: 2026-12-12T/m));
test("a note can opt out", () => assert.equal(run("---\nchange-log: false\nlast:\n---"), "---\nchange-log: false\nlast:\n---"));
test("version property follows the table", () => assert.match(run(SOP.replace("topic:", "version: 1")), /^version: 2$/m));
test("versions count up", () => assert.deepEqual(["1", "1.9", "v2"].map((v) => bump(v)), ["2", "1.10", "v3"]));
test("a full history table works under any heading", () => assert.match(run("# Log\n| Date | Version | Change |\n|---|---|---|\n| 2026-12-01 | 1 | a |"), /2026-12-13 \| 2 /));
test("a table can be given to every note", () => {
	const out = run("hi", { addTable: true });
	assert.match(out, /^---\nlast-edited: .*\n---\nhi\n\n# History\n\n\| Date \| Version \| Change \|/);
	assert.equal(run(out, { addTable: true }), out);
	assert.equal(run("", { addTable: true, addMissing: false }), "");
});
test("a date in an unread style gets no second property", () => {
	for (const v of ["December 12, 2026", "12 Dec 2026"]) assert.equal(run(`---\nmodified: ${v}\n---\nhi`), `---\nmodified: ${v}\n---\nhi`);
});
test("slash, dot and linked dates are read", () => {
	assert.equal(formatOf("12/13/2026"), "MM/DD/YYYY");
	assert.equal(formatOf("13.12.2026"), "DD.MM.YYYY");
	assert.equal(formatOf("01/02/2026", true), "DD/MM/YYYY");
	assert.match(run('---\nupdated: "[[2026-12-01]]"\n---'), /^updated: "\[\[2026-12-13\]\]"$/m);
});
test("a German table gets a row", () => assert.match(run("# Verlauf\n| Datum | Version | Änderung |\n|---|---|---|\n| 2026-12-01 | 1 | neu |"), /\| 2026-12-13 \| 2 /));
test("special notes get no table", () => assert.doesNotMatch(run("---\nkanban-plugin: board\n---\n## Todo", { addTable: true }), /# History/));
test("the change text names the edited headings", () => {
	assert.match(run(SOP, OLD, { sections: ["Purpose", "Steps"] }), /Updated Purpose, Steps/);
});
test("only the plugin's own row grows", () => {
	const first = run(SOP, OLD, { sections: ["A"] });
	const mine = "Updated A";
	assert.match(run(first, OLD, { sections: ["A", "B"], mine }), /Updated A, B/);
	assert.equal(run(first, OLD, { sections: ["A", "B"] }).includes("Updated A, B"), false);
});
test("typed change text is used", () => assert.match(run(SOP, {}, { row: "force", note: "Fixed | step" }), /Fixed \\\| step/));
test("newest at the top keeps counting from the highest version", () => {
	const out = run("# History\n| Date | Version |\n|---|---|\n| 2026-12-01 | 1 |\n| 2026-12-02 | 2 |", { order: "top", addMissing: false });
	assert.equal(out.split("\n")[3], "| 2026-12-13 | 3 |");
});
test("sorting turns the table over and back", () => {
	const lines = "# History\n| Date | Version |\n|---|---|\n| 2026-12-01 | 1 |\n| 2026-12-02 | 2 |".split("\n");
	const top = apply(lines, sortRows(lines, DEFAULTS, true));
	assert.deepEqual(top.slice(3), ["| 2026-12-02 | 2 |", "| 2026-12-01 | 1 |"]);
	assert.deepEqual(apply(top, sortRows(top, DEFAULTS, false)), lines);
});
test("a list of events is not a change log", () => {
	for (const column of ["Description", "Notes", "Summary"]) {
		const note = `# History\n| Date | ${column} |\n|---|---|\n| 1066 | a |`;
		assert.equal(run(note, { addMissing: false }), note);
	}
});
test("a row the user removed stays removed", () => assert.equal(run("# History\n| Date | Change |\n|---|---|", { addMissing: false }, { added: true }).split("\n").length, 3));
test("a table in a callout gets a row", () => {
	const out = run("> [!note] History\n> | Date | Change |\n> |------|--------|\n> | 2026-12-01 | a |\ntext", { addMissing: false });
	assert.match(out.split("\n")[4], /^> \| 2026-12-13 /);
});
test("big and small version steps", () => {
	assert.equal(bump("1.3", true), "2.0");
	assert.equal(bump("v4", true), "v5");
	assert.equal(bump("1", false, "small"), "1.1");
	assert.equal(bump("1", true, "small"), "2.0");
});
test("the row limit drops the oldest rows at either end", () => {
	const note = "# History\n| Date | Version |\n|---|---|\n| 2026-12-01 | 1 |\n| 2026-12-02 | 2 |";
	for (const keepRows of [1, 2]) assert.equal(run(note, { keepRows, addMissing: false }).split("\n").length, 3 + keepRows);
	assert.deepEqual(run(note, { keepRows: 2, order: "top", addMissing: false }).split("\n").slice(3), ["| 2026-12-13 | 3 |", "| 2026-12-01 | 1 |"]);
});
test("old notes are listed, oldest first", () => {
	const due = dueForReview([{ path: "a", frontmatter: { last: "2026-01-01" } }, { path: "b", frontmatter: { last: "2026-12-01" } }, { path: "c", frontmatter: { updated: "2025-01-01T10:00:00Z" } }], DEFAULTS, "2026-12-13");
	assert.deepEqual(due.map((d) => d.path), ["c", "a"]);
});
test("a note without a history section gets one", () => assert.match(run("text", { addTable: true }), /text\n\n# History\n\n\| Date \| Version \| Change \|/));
test("an empty history heading gets the table under it", () => {
	const out = run("a\n## SOP History\n## Next\nb", { addTable: true, addMissing: false });
	assert.equal(out, "a\n## SOP History\n\n| Date | Version | Change |\n| --- | --- | --- |\n| 2026-12-13 | 1 | New |\n\n## Next\nb");
});
test("a history heading with text in it is left alone", () => assert.equal(run("# History\nThe war began.", { addTable: true, addMissing: false }), "# History\nThe war began."));
test("a removed table stays removed", () => assert.equal(run("text", { addTable: true, addMissing: false }, { added: true }), "text"));
test("linked dates and the daily note format", () => {
	assert.match(run("# History\n| Date | Change |\n|---|---|", { linkDates: true, addMissing: false }), /\[\[2026-12-13\]\]/);
	const seen = [];
	plan(["text"], { settings: { ...DEFAULTS, addMissing: false }, now: (f) => (seen.push(f), "x"), stamp: true, row: "auto", tableDate: "DD.MM.YYYY" });
	assert.ok(seen.includes("DD.MM.YYYY"));
});
test("a typed answer goes into a new table", () => assert.match(run("text", { addTable: true }, { note: "Fix the step" }), /\| Fix the step \|/));
test("the review view names each property", () => {
	const base = reviewBase(["last", "last-edited"], 90);
	assert.match(base, /note\["last"\] && date\(note\["last"\]\) < today\(\) - "90d"/);
	assert.match(base, /'note\.last-edited'/);
});

const HIST = "# History\n| Date | Version | Change | Author |\n|---|---|---|---|\n";
const rowsOf = (text) => text.split("\n").filter((l) => /^\| 20/.test(l));

test("another person's row today does not stop mine", () => assert.equal(rowsOf(run(HIST + "| 2026-12-13 | 1 | x | Sam |", { author: "Alex", addMissing: false })).length, 2));
test("my own row today is enough", () => assert.equal(rowsOf(run(HIST + "| 2026-12-13 | 1 | x | Alex |", { author: "Alex", addMissing: false })).length, 1));
test("a table inside a comment is left alone", () => {
	const note = "%%\n" + HIST + "| 2026-01-01 | 1 | x | |\n%%";
	assert.equal(run(note, { addMissing: false }), note);
});
test("no table is added inside an open comment", () => assert.equal(run("text\n%%\nhidden", { addTable: true, addMissing: false }), "text\n%%\nhidden"));

const APPROVED = "---\nstatus: approved\napproved-by: Alex\napproved-on: 2026-12-01\n---\ntext\n" + HIST + "| 2026-12-13 | 1 | Approved | |";
test("an edit of an approved note goes back to draft, with its own row", () => {
	const out = run(APPROVED, { backToDraft: true }, { edited: true });
	assert.match(out, /^status: draft\napproved-by:\napproved-on:$/m);
	assert.match(out, /\| 2026-12-13 \| 2 +\| Status: draft/);
});
test("a change of properties only keeps the approval", () => assert.match(run(APPROVED, { backToDraft: true }), /^status: approved$/m));
test("steps go forward and back", () => {
	assert.equal(stepFrom(DEFAULTS, "", 1), "draft");
	assert.equal(stepFrom(DEFAULTS, "Draft", 1), "review");
	assert.equal(stepFrom(DEFAULTS, "approved", 1), null);
	assert.equal(stepFrom(DEFAULTS, "review", -1), "draft");
	assert.equal(statusOf(["---", "status: review", "---"], DEFAULTS), "review");
});
test("approval writes who and when, unless that is off", () => {
	assert.equal(statusProps(DEFAULTS, "approved", "Alex", "2026-12-13")["approved-by"], "Alex");
	const off = statusProps({ ...DEFAULTS, approvalRecord: false }, "approved", "Alex", "2026-12-13");
	assert.equal(off["approved-by"], "");
	assert.equal(off.reviewed, undefined);
	// An empty value never adds a property.
	assert.doesNotMatch(run("text", { addMissing: false }, { set: off, row: "no" }), /approved-by/);
});
test("a note can have its own review time", () => {
	assert.equal(period("6 months"), 180);
	assert.equal(period("2 weeks"), 14);
	assert.equal(period("soon"), null);
	const note = (path, fm) => ({ path, frontmatter: fm });
	const due = dueForReview([note("a.md", { last: "2026-12-01", "review-every": "1 week" }), note("b.md", { last: "2025-01-01", reviewed: "2026-12-10" })], DEFAULTS, "2026-12-13");
	assert.deepEqual(due.map((d) => d.path), ["a.md"]);
});
test("the daily list takes a link once", () => {
	const add = (text) => {
		const lines = text.split("\n");
		const edit = addToList(lines, "Changed today", "- [[a]]");
		return edit ? apply(lines, [edit]).join("\n") : text;
	};
	assert.equal(add("# Day"), "# Day\n\n## Changed today\n- [[a]]");
	assert.equal(add(add("# Day")), add("# Day"));
	assert.equal(add("## Changed today\n- [[b]]\n\n## Next"), "## Changed today\n- [[b]]\n- [[a]]\n\n## Next");
});
test("the size of a change", () => {
	assert.equal(changedSize("some words", "some! words"), 1);
	assert.equal(changedSize("abc", "abc"), 0);
});
test("history rows for the list of all changes", () => assert.deepEqual(historyRows((HIST + "| 2026-01-02 | 1 | x | Sam |").split("\n"), DEFAULTS), [{ key: "20260102", date: "2026-01-02", text: "x", by: "Sam", line: 3, heads: [] }]));

const parts = (text) => comparable(text.split("\n"), DEFAULTS);
const says = (a, b, quote) => describe(parts(a), parts(b), quote);
const NOTE = "---\nlast: 2026-12-01\n---\n# Setup\n- [ ] oil\nOpen the valve\n# Cleanup\nWipe it\n# History\n| Date | Version | Change |\n|---|---|---|\n| 2026-12-01 | 1 | New |";

test("a reload, a new date or a tidier table is no change", () => {
	const tidy = NOTE.replace("2026-12-01\n---", "2026-12-13\n---").replace("| 2026-12-01 | 1 | New |", "| 2026-12-01 | 1   | New   |\n| 2026-12-13 | 2 | x |").replace("# Cleanup", "\n# Cleanup");
	assert.equal(sameParts(parts(NOTE), parts(tidy)), true);
});
test("the change names the heading and the words", () => {
	assert.equal(says(NOTE, NOTE.replace("Wipe it", "Wipe it\nLock the door")), 'Cleanup: added "Lock the door"');
	assert.equal(says(NOTE, NOTE.replace("Open the valve", "Open the red valve")), 'Setup: changed "Open the red valve"');
	assert.equal(says(NOTE, NOTE.replace("\nWipe it", "")), 'Cleanup: removed "Wipe it"');
	assert.equal(says(NOTE, NOTE.replace("- [ ] oil", "- [x] oil")), 'Setup: ticked "oil"');
	assert.equal(says(NOTE, NOTE.replace("Wipe it", "Wipe it\na\nb"), false), "Cleanup: added 2 lines");
});
test("new and renamed sections", () => {
	assert.equal(says(NOTE, NOTE.replace("# History", "# Safety\nGloves\n# History")), 'New section: Safety ("Gloves")');
	assert.equal(says(NOTE, NOTE.replace("# Cleanup", "# Closing")), "Renamed Cleanup to Closing");
});
test("a changed property is named", () => assert.equal(says("---\nstatus: draft\n---\nx", "---\nstatus: review\n---\nx"), "Changed properties: status"));
test("the words go into the row", () => assert.match(run("# History\n| Date | Change |\n|---|---|", { addMissing: false }, { changes: 'Setup: added "x"' }), /\| Setup: added "x" /));
test("a long paragraph shows the words around the change", () => {
	const long = "The pump must be checked every morning before the line starts so that the pressure stays inside the green band on the dial.";
	const out = says("# Setup\n" + long, "# Setup\n" + long.replace("green band", "yellow band"));
	assert.match(out, /^Setup: changed "….*yellow band.*"$/);
	assert.ok(out.length < 70);
});
test("a very big note is fast to compare", () => {
	const big = Array.from({ length: 300 }, (_, i) => `## Part ${i}\n` + "A long line of work instruction text. ".repeat(12) + "\n- [ ] check ${i}\n").join("\n");
	const started = performance.now();
	const out = says(big, big.replaceAll("check 7\n", "check seven\n") + "\n## New part\nmore");
	assert.ok(performance.now() - started < 500);
	assert.match(out, /New section: New part/);
});
test("the same words under two headings are two lines", () => {
	const note = "# One\nSame line here\n# Two\nSame line here";
	assert.equal(says(note, note.replace("Same line here\n#", "Same line here now\n#")), 'One: changed "Same line here now"');
});
test("a sentence added to a long paragraph is the part shown", () => {
	const long = "The pump must be checked every morning and the reading written in the log book by the lead. It is low.";
	assert.equal(says("# Setup\n" + long, "# Setup\n" + long + " Stop the line if it is red."), 'Setup: changed "…Stop the line if it is red."');
});
test("headings link, one line each, and words stay harmless", () => {
	const out = describe(parts("# Setup\na\n# Cleanup\nb"), parts("# Setup\na\nuse #tag <b>\n# Cleanup\n"), true, undefined, true, "<br>");
	assert.equal(out, '[[#Setup]]: added "use tag ‹b>"<br>[[#Cleanup]]: removed "b"');
	assert.equal(historyRows((HIST + "| 2026-01-02 | 1 | " + out + " | Sam |").split("\n"), DEFAULTS)[0].text, 'Setup: added "use tag ‹b>"; Cleanup: removed "b"');
});
test("a lot of new text says how much and how it starts", () => {
	const lines = "Turn off the pump first.\nThen close the valve.\nWait one minute.";
	assert.equal(says(NOTE, NOTE.replace("# History", "# Shutdown\n" + lines + "\n# History")), 'New section: Shutdown (3 lines, "Turn off the pump first.")');
	assert.equal(says(NOTE, NOTE.replace("Wipe it", "Wipe it\n" + lines)), 'Cleanup: added 3 lines: "Turn off the pump first."');
});
test("words typed in the table stay when the text grows", () => {
	const typed = "# History\n| Date | Change |\n|---|---|\n| 2026-12-13 | Fixed for Sam<br>Setup: added \"a\" |";
	const out = run(typed, { addMissing: false }, { mine: 'Setup: added "a"', changes: 'Setup: added "a"<br>Cleanup: added "b"' });
	assert.match(out, /\| Fixed for Sam<br>Setup: added "a"<br>Cleanup: added "b" /);
});
test("words from the command go above the automatic text", () => {
	const note = "# History\n| Date | Change |\n|---|---|\n| 2026-12-13 | Setup: added \"a\" |";
	const out = run(note, { addMissing: false }, { amend: true, mine: 'Setup: added "a"', changes: 'Setup: added "a"', words: "New torque value" });
	assert.match(out, /\| New torque value<br>Setup: added "a" /);
});
test("words never wipe a row the user wrote", () => {
	const note = "# History\n| Date | Change |\n|---|---|\n| 2026-12-13 | Approved |";
	assert.match(run(note, { addMissing: false }, { amend: true, words: "by phone" }), /\| by phone<br>Approved /);
});
test("a row written over by hand is left alone", () => {
	const note = "# History\n| Date | Change |\n|---|---|\n| 2026-12-13 | my own text |";
	assert.equal(run(note, { addMissing: false }, { mine: 'Setup: added "a"', changes: 'Setup: added "b"' }), note);
});
test("new words are added to the words already there", () => {
	const note = "# History\n| Date | Change |\n|---|---|\n| 2026-12-13 | For Sam<br>Setup: added \"a\" |";
	const out = run(note, { addMissing: false }, { amend: true, mine: 'Setup: added "a"', changes: 'Setup: added "a"', words: "Checked" });
	assert.match(out, /\| For Sam<br>Checked<br>Setup: added "a" /);
});

test("history rows name the linked headings and show an alias", () => {
	const [row] = historyRows((HIST + "| 2026-01-02 | 1 | [[#Setup]]: added<br>[[#Long one\\|Short]] | Sam |").split("\n"), DEFAULTS);
	assert.deepEqual(row.heads, ["Setup", "Long one"]);
	assert.equal(row.text, "Setup: added; Short");
});
test("notes made by the Obsi apps are known by folder or app property", () => {
	assert.equal(madeByApp("Obsi/ObsiTube/Some video.md"), true);
	assert.equal(madeByApp("Notes/Video.md", { app: "ObsiRead" }), true);
	assert.equal(madeByApp("Notes/Video.md", { app: "Something else" }), false);
	assert.equal(madeByApp("Obsidian tips.md", {}), false);
});

test("textDiff is one replace that turns one text into the other", () => {
	const cases = [["abc", "abc"], ["a\nb", "a\nX\nb"], ["---\nx: 1\n---\nbody", "body"], ["", "new"], ["old", ""], ["aaa", "aa"]];
	for (const [a, b] of cases) {
		const d = textDiff(a, b);
		assert.equal(a.slice(0, d.from) + d.insert + a.slice(d.to), b);
	}
	// Only the added table is touched, so the cursor above it stays put.
	assert.deepEqual(textDiff("# A\ntext\n\n| T |\n", "# A\ntext\n"), { from: 9, to: 16, insert: "" });
});
test("undo puts the old text back only if the note is as it was written", () => {
	assert.equal(undoText("a\nb\n", "a\nb\n", "a\n"), "a\n");
	assert.equal(undoText("a\r\nb\r\n", "a\nb\n", "a\r\n"), "a\n");
	assert.equal(undoText("a\nb\nmore\n", "a\nb\n", "a\n"), null);
});
test("shortList names a few, then counts the rest", () => {
	assert.equal(shortList([]), "");
	assert.equal(shortList(["a", "b"]), "a, b");
	assert.equal(shortList(["a", "b", "c", "d"]), "a, b +2");
});
test("stepCounts follows the order of the steps and keeps unknown steps last", () => {
	assert.deepEqual(stepCounts(["draft", "review", "approved"], ["Approved", "draft", "draft", "old"]), [
		{ step: "draft", count: 2 },
		{ step: "approved", count: 1 },
		{ step: "old", count: 1 },
	]);
	assert.deepEqual(stepCounts(["draft"], []), []);
});
test("settings pages show their current value", () => {
	const w = { day: "Once a day", dayBreak: "After a break", keep: "Keep", edit: "Edit", open: "Open", allFolders: "All folders", only: "Only", skip: "Skip", noSteps: "No steps" };
	const s = summaries(DEFAULTS, w);
	assert.equal(s.approval, "draft → review → approved");
	assert.equal(s.folders, `All folders${DEFAULTS.ignoreFolders.trim() ? `  ·  Skip: ${shortList(DEFAULTS.ignoreFolders.split(",").map((x) => x.trim()).filter(Boolean))}` : ""}`);
	assert.equal(s.table, "Once a day");
	assert.equal(s.columns, "Date, Version, Change");
	assert.match(s.timing, /^Edit {2}· {2}\d+ s$/);
	assert.ok(s.date.length > 0);
	const more = summaries({ ...DEFAULTS, property: "updated", propertyFormat: "YYYY-MM-DD", newRow: "break", breakMinutes: 60, keepRows: 10, onlyFolders: "Work, SOP, Old", ignoreFolders: "Archive", steps: "", when: "open" }, w);
	assert.equal(more.date, "updated  ·  YYYY-MM-DD");
	assert.equal(more.table, "After a break (60 min)  ·  Keep 10");
	assert.equal(more.folders, "Only: Work, SOP +1  ·  Skip: Archive");
	assert.equal(more.approval, "No steps");
	assert.equal(more.timing, "Open");
});

// The owner's other plugins: what they put in a note is said in plain words.
const DAY = "# Today\nWrote some notes";
test("a quote from Clips says Clips added a quote", () => {
	const callout = DAY + "\n\n> [!quote] [[Obsi/ObsiRead/Deep Work#^clip-a1|Deep Work]] · p. 12\n> Focus is a skill.";
	assert.equal(says(DAY, callout), "Clips added a quote");
	const block = DAY + "\n\n> Focus is a skill.\n>\n> [[Obsi/ObsiRead/Deep Work#^clip-a1|Deep Work]], p. 12 [↗](https://example.com)";
	assert.equal(says(DAY, block), "Clips added a quote");
});
test("a quote with its context callout, or the context alone", () => {
	const quote = "> [!quote] [[Talk#^x|Talk]] · 03:10\n> Ship small.";
	const context = "> [!context] Why it matters\n> Small steps are easier to undo.";
	assert.equal(says(DAY, `${DAY}\n\n${quote}\n\n${context}`), "Clips added a quote with its context");
	assert.equal(says(`${DAY}\n\n${quote}`, `${DAY}\n\n${quote}\n\n${context}`), "Clips added the context of a quote");
});
test("two Clips quotes are counted", () => {
	const two = "> [!quote] [[A#^1|A]] · 1:00\n> one\n\n> [!quote] [[B#^2|B]] · 2:00\n> two";
	assert.equal(says(DAY, `${DAY}\n\n${two}`), "Clips added 2 quotes");
});
test("a quote put inside a sentence is a quote, not a changed line", () => {
	const before = "# Today\nAs he said, and I agree.";
	const after = "# Today\nAs he said “Ship small” ([[Talk#^x|Talk]], 03:10), and I agree.";
	// The citation alone was added, so the line it was is not said as removed.
	assert.equal(says(before, after), "Clips added a quote");
});
test("a film quote from Reel names the film", () => {
	const reel = "> [!quote] [Blade Runner](obsidian://reel?film=78) (1982) · [[Obsi/ObsiTube/Blade Runner#^q1|01:47:10]]\n> All those moments will be lost in time.";
	assert.equal(says(DAY, `${DAY}\n\n${reel}`), "Reel added a film quote from Blade Runner");
	const inline = "# Today\nThat line “Time to die” ([Blade Runner](obsidian://reel?film=78) (1982), [[Obsi/ObsiTube/Blade Runner#^q2|01:48:00]]) stays.";
	assert.equal(says("# Today\nThat line stays.", inline), "Reel added a film quote from Blade Runner");
	assert.equal(pluginSentence(["> A line.", ">", "> [Heat](obsidian://reel?film=9) (1995), [[x|1:00]]", "", "> Another.", ">", "> [Heat](obsidian://reel?film=9) (1995), [[y|2:00]]"]), "Reel added 2 film quotes");
});
test("time logged by Hours says what it was for", () => {
	const empty = "# Day\nGood day";
	const logged = `${empty}\n\n# Time\n%% hours desk %%\n- 19:30 – 20:15 **Projects/Hours** ★4 Wrote it ^t8a1c4\n%% /hours desk %%`;
	assert.equal(says(empty, logged), "Hours logged time for Projects/Hours");
	const running = logged.replace("19:30 – 20:15", "19:30 –");
	assert.equal(says(empty, running), "Hours started a timer for Projects/Hours");
	// Stopping the running entry is time logged, not a line removed and one added.
	assert.equal(says(running, logged), "Hours logged time for Projects/Hours");
	assert.equal(pluginSentence(["- 07:00 – 07:30 **Gym** ^a", "- 08:00 – 09:00 **School/Math** ^b", "- 09:00 – 09:10 **Gym** ^c"]), "Hours logged time for Gym, School/Math");
});
test("a plugin's lines and the person's own words are both said", () => {
	const after = `${DAY}\nAnd a new thought\n\n> [!quote] [[A#^1|A]] · 1:00\n> one`;
	assert.equal(says(DAY, after), "Clips added a quote; Today: added \"And a new thought\"");
});
test("changes no plugin made keep their usual words", () => {
	assert.equal(says("# A\nx", "# A\nx\n> Just my own quote."), "A: added \"Just my own quote.\"");
	assert.equal(says("# A\nx", "# A\nx\n- 10:00 meeting"), "A: added \"10:00 meeting\"");
	assert.equal(pluginSentence(["Plain words", "> A quote with no link"]), "");
	assert.deepEqual(byPlugins([], []).says, []);
});
test("plugin words can be translated", () => {
	const words = { ...WORDS, hoursLogged: "Hours hat Zeit für {paths} erfasst" };
	assert.equal(pluginSentence(["- 07:00 – 07:30 **Gym** ^a"], "", words), "Hours hat Zeit für Gym erfasst");
});

