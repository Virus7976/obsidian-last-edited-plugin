import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, apply, bump, formatOf, plan, sectionAt, sortRows } from "../test-out/core.mjs";

const now = (f) => (f.includes("HH") ? "2026-12-13T08:00:00-07:00" : "2026-12-13");
const run = (note, over = {}, job = {}) => {
	const lines = note.split("\n");
	return apply(lines, plan(lines, { settings: { ...DEFAULTS, ...over }, now, stamp: true, row: "auto", ...job })).join("\n");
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
test("versions count up", () => assert.deepEqual(["1", "1.9", "v2"].map(bump), ["2", "1.10", "v3"]));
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
