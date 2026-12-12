// Pure text logic. No Obsidian imports, so it can be tested with Node.

export interface Settings {
	when: "edit" | "open";
	waitSeconds: number;
	stamp: boolean;
	/** Empty: find the property the note already has. */
	property: string;
	knownProperties: string;
	addMissing: boolean;
	newProperty: string;
	/** Empty: keep the format the note already uses. */
	propertyFormat: string;
	table: boolean;
	/** Give a table to notes that have none. */
	addTable: boolean;
	headings: string;
	newRow: "day" | "break";
	breakMinutes: number;
	changeText: string;
	author: string;
	order: "auto" | "bottom" | "top";
	/** Empty: keep the format the table already uses. */
	tableDateFormat: string;
	versionProperty: string;
	ignoreFolders: string;
	optOutProperty: string;
}

export const DEFAULTS: Settings = {
	when: "edit",
	waitSeconds: 10,
	stamp: true,
	property: "",
	knownProperties: "last, last-edited, last_edited, lastEdited, last edited, last-modified, last_modified, lastModified, last modified, dateModified, date modified, updated, modified",
	addMissing: true,
	newProperty: "last-edited",
	propertyFormat: "",
	table: true,
	addTable: false,
	headings: "History, SOP History, Change Log, Changelog, Revision History, Version History",
	newRow: "day",
	breakMinutes: 60,
	changeText: "Updated",
	author: "",
	order: "auto",
	tableDateFormat: "",
	versionProperty: "version",
	ignoreFolders: "Templates",
	optOutProperty: "change-log",
};

/** Replace `del` lines (0 or 1) at line `at` with `ins`. */
export interface Edit {
	at: number;
	del: number;
	ins: string[];
}

export interface Job {
	settings: Settings;
	/** The time now, in a moment.js format. */
	now: (format: string) => string;
	stamp: boolean;
	row: "auto" | "force" | "no";
	/** A property another plugin already writes. */
	leave?: string;
}

const FULL = "YYYY-MM-DDTHH:mm:ssZ";

export const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
const lower = (s: string) => s.trim().toLowerCase();
const unquote = (s: string) => s.replace(/^(["'])(.*)\1$/, "$2");

/** The moment format of a date already in a note, or null if it is not a date. */
export function formatOf(value: string): string | null {
	if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return "YYYY-MM-DD";
	if (/^\d{4}\/\d{2}\/\d{2}$/.test(value)) return "YYYY/MM/DD";
	const m = /^\d{4}-\d\d-\d\d([T ])\d\d:\d\d(:\d\d)?(\.\d+)?(Z|[+-]\d\d(:?)\d\d)?$/.exec(value);
	if (!m) return null;
	const zone = !m[4] ? "" : m[4] === "Z" || m[5] ? "Z" : "ZZ";
	return `YYYY-MM-DD${m[1] === "T" ? "[T]" : " "}HH:mm${m[2] ? ":ss" : ""}${m[3] ? ".SSS" : ""}${zone}`;
}

interface Prop {
	line: number;
	key: string;
	raw: string;
}

/** Top level frontmatter properties, and the line of the closing ---. */
function frontmatter(lines: string[]): { end: number; props: Prop[] } {
	const props: Prop[] = [];
	if (lines[0] !== "---") return { end: -1, props };
	const end = lines.indexOf("---", 1);
	for (let i = 1; i < end; i++) {
		const m = /^([^\s#-][^:]*):(.*)$/.exec(lines[i]);
		if (!m) continue;
		const raw = m[2].trim();
		// A list or a block under the key is not a single value.
		if (!raw && /^(\s+\S|-)/.test(lines[i + 1] ?? "")) continue;
		props.push({ line: i, key: unquote(m[1].trim()), raw });
	}
	return { end, props };
}

const find = (props: Prop[], name: string) => props.find((p) => lower(p.key) === lower(name));

function setProp(p: Prop, value: string): Edit {
	const quote = /^["']/.exec(p.raw)?.[0] ?? "";
	return { at: p.line, del: 1, ins: [`${p.key}: ${quote}${value}${quote}`] };
}

/** The property to stamp: the one named in settings, or the first known one with a date in it. */
export function dateProperty(props: Prop[], s: Settings): Prop | undefined {
	if (s.property.trim()) return find(props, s.property);
	for (const name of list(s.knownProperties)) {
		const p = find(props, name);
		// "last: Smith" is a surname, not a date. Leave it.
		if (p && (!p.raw || formatOf(unquote(p.raw)))) return p;
	}
	return undefined;
}

const cells = (line: string) => {
	// An escaped pipe is part of a cell. Hide it while splitting.
	const parts = line.trim().split("\\|").join("\u0001").replace(/^\||\|$/g, "").split("|");
	return parts.map((c) => c.split("\u0001").join("\\|").trim());
};

interface Table {
	/** Line of the delimiter row. */
	rule: number;
	rows: { line: number; cells: string[] }[];
	columns: number;
	date: number;
	version: number;
	change: number;
	author: number;
}

/** The history table: one under a known heading, or one anywhere with date, version and change columns. */
export function findTable(lines: string[], headings: string): Table | null {
	return scanTables(lines, headings, false) ?? scanTables(lines, headings, true);
}

function scanTables(lines: string[], headings: string, anywhere: boolean): Table | null {
	const wanted = list(headings).map(lower);
	let fence = "";
	let level = 0;
	for (let i = 0; i < lines.length; i++) {
		const f = /^\s*(```|~~~)/.exec(lines[i]);
		if (f) fence = !fence ? f[1] : f[1] === fence ? "" : fence;
		if (fence) continue;
		const h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(lines[i]);
		if (h) {
			if (wanted.includes(lower(h[2]))) level = h[1].length;
			else if (h[1].length <= level) level = 0;
			continue;
		}
		if ((!level && !anywhere) || !lines[i].trim().startsWith("|") || !/^\s*\|?[\s:|-]*-[\s:|-]*$/.test(lines[i + 1] ?? "")) continue;
		const head = cells(lines[i]).map(lower);
		const col = (re: RegExp) => head.findIndex((c) => re.test(c));
		const t: Table = {
			rule: i + 1,
			rows: [],
			columns: head.length,
			date: col(/^(date|when|updated)$/),
			version: col(/^(version|ver\.?|v|rev\.?|revision)$/),
			change: col(/^(change|changes|change log|description|notes?|what changed|summary)$/),
			author: col(/^(author|by|editor|who|changed by)$/),
		};
		// Outside a known heading, ask for all three, so a list of expenses is left alone.
		const history = anywhere ? t.version >= 0 && t.change >= 0 : t.version >= 0 || t.change >= 0;
		if (t.date < 0 || !history) continue;
		for (let j = i + 2; lines[j]?.trim().startsWith("|"); j++) t.rows.push({ line: j, cells: cells(lines[j]) });
		return t;
	}
	return null;
}

export const bump = (version: string) => version.replace(/(\d+)(?=\D*$)/, (n) => String(Number(n) + 1));

/** The new history row, or null when none is due. */
function rowEdit(lines: string[], t: Table, job: Job): { edit: Edit; version: string } | null {
	const s = job.settings;
	const used = t.rows.filter((r) => r.cells.some(Boolean));
	const plain = (c: string | undefined) => (c ?? "").replace(/^\[\[|\]\]$/g, "");
	const dates = used.map((r) => plain(r.cells[t.date])).filter((d) => formatOf(d));
	const format = s.tableDateFormat.trim() || formatOf(dates[dates.length - 1] ?? "") || "YYYY-MM-DD";
	const today = job.now(format);
	if (job.row !== "force" && used.some((r) => (r.cells[t.date] ?? "").includes(today))) return null;

	const newestFirst = s.order === "top" || (s.order === "auto" && dates.length > 1 && dates[0] > dates[dates.length - 1]);
	const newest = newestFirst ? used[0] : used[used.length - 1];
	const version = t.version < 0 ? "" : newest ? bump(newest.cells[t.version] ?? "") : "1";

	const row = Array<string>(t.columns).fill("");
	row[t.date] = newest?.cells[t.date]?.startsWith("[[") ? `[[${today}]]` : today;
	if (t.version >= 0) row[t.version] = version;
	if (t.change >= 0) row[t.change] = s.changeText.replace(/\|/g, "\\|");
	if (t.author >= 0) row[t.author] = s.author.replace(/\|/g, "\\|");
	const widths = lines[t.rule].trim().replace(/^\||\|$/g, "").split("|").map((c) => Math.max(c.length - 2, 0));
	const text = `| ${row.map((c, i) => c.padEnd(widths[i] ?? 0)).join(" | ")} |`;

	const blank = t.rows.find((r) => !r.cells.some(Boolean));
	if (blank) return { edit: { at: blank.line, del: 1, ins: [text] }, version };
	const last = t.rows[t.rows.length - 1]?.line ?? t.rule;
	return { edit: { at: newestFirst ? t.rule + 1 : last + 1, del: 0, ins: [text] }, version };
}

/** A first history table, as lines. */
export function newTable(s: Settings, today: string): string[] {
	const author = s.author.replace(/\|/g, "\\|");
	const head = ["Date", "Version", "Change", ...(author ? ["Author"] : [])];
	const row = [today, "1", "New", ...(author ? [author] : [])];
	const line = (c: string[]) => `| ${c.join(" | ")} |`;
	return [`# ${list(s.headings)[0] ?? "History"}`, "", line(head), line(head.map(() => "---")), line(row)];
}

const hasHeading = (lines: string[], headings: string) => {
	const wanted = list(headings).map(lower);
	return lines.some((l) => wanted.includes(lower(/^#{1,6}\s+(.*?)\s*#*$/.exec(l)?.[1] ?? "")));
};

/** Every change one edit of the note calls for, in line order. */
export function plan(lines: string[], job: Job): Edit[] {
	const s = job.settings;
	const fm = frontmatter(lines);
	const off = find(fm.props, s.optOutProperty);
	if ((off && lower(unquote(off.raw)) === "false") || find(fm.props, "excalidraw-plugin") || lines[0]?.startsWith("<%")) return [];

	const edits: Edit[] = [];
	const table = s.table && job.row !== "no" ? findTable(lines, s.headings) : null;
	const row = table ? rowEdit(lines, table, job) : null;
	if (row) {
		edits.push(row.edit);
		const v = s.versionProperty.trim() ? find(fm.props, s.versionProperty) : undefined;
		if (v && row.version) edits.push(setProp(v, row.version));
	}

	const bodyStart = fm.end > 0 ? fm.end + 1 : 0;
	const empty = lines.slice(bodyStart).every((l) => !l.trim());
	if (s.table && s.addTable && job.row !== "no" && !table && !empty && lines[0] !== "<%" && !hasHeading(lines, s.headings)) {
		// At the very end, so a cursor on the last lines stays where it is.
		const block = newTable(s, job.now(s.tableDateFormat.trim() || "YYYY-MM-DD"));
		edits.push({ at: lines.length, del: 0, ins: lines[lines.length - 1].trim() ? ["", ...block] : block });
	}

	if (s.stamp && job.stamp) {
		const p = dateProperty(fm.props, s);
		const name = p?.key ?? (s.property.trim() || s.newProperty.trim());
		if (job.leave && lower(job.leave) === lower(name)) {
			// Another plugin writes this one.
		} else if (p) {
			const value = job.now(s.propertyFormat.trim() || formatOf(unquote(p.raw)) || FULL);
			if (value !== unquote(p.raw)) edits.push(setProp(p, value));
		} else if (s.addMissing && name && !find(fm.props, name)) {
			const line = `${name}: ${job.now(s.propertyFormat.trim() || FULL)}`;
			if (fm.end > 0) edits.push({ at: fm.end, del: 0, ins: [line] });
			else if (lines[0] !== "---") edits.push({ at: 0, del: 0, ins: ["---", line, "---"] });
		}
	}
	return edits.sort((a, b) => a.at - b.at);
}

export function apply(lines: string[], edits: Edit[]): string[] {
	const out = [...lines];
	for (const e of [...edits].reverse()) out.splice(e.at, e.del, ...e.ins);
	return out;
}
