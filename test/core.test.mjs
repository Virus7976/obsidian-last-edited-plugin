import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, addToList, apply, bump, changedSize, historyRows, period, statusOf, statusProps, stepFrom, dueForReview, formatOf, reviewBase, plan, sectionAt, sortRows } from "../test-out/core.mjs";

const now = (f) => (f.includes("HH") ? "2026-12-13T08:00:00-07:00" : "2026-12-13");
const run = (note, over = {}, job = {}) => {
	const lines = note.split("\n");
	return apply(lines, plan(lines, { settings: { ...DEFAULTS, addTable: false, ...over }, now, stamp: true, row: "auto", ...job })).join("\n");
};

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
	assert.match(run(SOP, {}, { sections: ["Purpose", "Steps"] }), /Updated Purpose, Steps/);
	assert.equal(sectionAt(["# A", "x", "```", "# no", "```", "y"], 5, DEFAULTS), "A");
	assert.equal(sectionAt(["# History", "x"], 1, DEFAULTS), "");
});
test("only the plugin's own row grows", () => {
	const first = run(SOP, {}, { sections: ["A"] });
	const mine = first.split("\n").find((l) => l.includes("Updated A"));
	assert.match(run(first, {}, { sections: ["A", "B"], mine }), /Updated A, B/);
	assert.equal(run(first, {}, { sections: ["A", "B"] }).includes("Updated A, B"), false);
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
test("history rows for the list of all changes", () => assert.deepEqual(historyRows((HIST + "| 2026-01-02 | 1 | x | Sam |").split("\n"), DEFAULTS), [{ key: "20260102", date: "2026-01-02", text: "x", by: "Sam" }]));
