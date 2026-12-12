import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, apply, bump, plan } from "../test-out/core.mjs";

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
test("another plugin's property is left alone", () => assert.match(run(SOP, {}, { leave: "last" }), /^last: 2026-12-12T/m));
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
