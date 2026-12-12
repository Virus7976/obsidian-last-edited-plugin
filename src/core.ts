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
	dateColumns: string;
	versionColumns: string;
	changeColumns: string;
	/** Names that only mean a change when the table also has a version column. */
	looseColumns: string;
	/** "small": a whole number grows a decimal, 1 to 1.1. */
	versionStyle: "follow" | "small";
	/** 0 keeps every row. */
	keepRows: number;
	onlyFolders: string;
	reviewDays: number;
	/** How to ask what is changing: a bar over the note, a popup, or not at all. */
	askChange: "bar" | "popup" | "off";
	/** Dates in new rows link to the daily note. */
	linkDates: boolean;
	/** Leave Obsidian's excluded files alone. */
	skipExcluded: boolean;
	authorColumns: string;
	/** Change text of the first row of a new table. */
	firstText: string;
	/** Notes with one of these properties never get a table added. */
	specialProperties: string;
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
	addTable: true,
	headings: "History, SOP History, Change Log, Changelog, Revision History, Version History, Verlauf, Historial, Historique, Cronologia, Histórico",
	newRow: "day",
	breakMinutes: 60,
	changeText: "Updated {sections}",
	author: "",
	order: "auto",
	tableDateFormat: "",
	versionProperty: "version",
	dateColumns: "Date, When, Updated, Datum, Fecha, Data",
	versionColumns: "Version, Ver, V, Rev, Revision, Versión, Versione, Versão",
	changeColumns: "Change, Changes, Change log, What changed, Änderung, Cambio, Cambios, Changement, Modification, Modifica, Alteração",
	looseColumns: "Description, Note, Notes, Summary",
	versionStyle: "follow",
	keepRows: 0,
	onlyFolders: "",
	reviewDays: 90,
	askChange: "bar",
	linkDates: false,
	skipExcluded: true,
	authorColumns: "Author, By, Editor, Who, Changed by, Autor, Auteur, Autore",
	firstText: "New",
	specialProperties: "kanban-plugin, marp, mindmap-plugin, database-plugin",
	ignoreFolders: "Templates",
	optOutProperty: "change-log",
};

/** Replace `del` lines (0 or 1) at line `at` with `ins`. */
export interface Edit {
	at: number;
	del: number;
	ins: string[];
	/** A history row. */
	row?: boolean;
	/** A whole new history section. */
	table?: boolean;
	/** The name of a property that was added. */
	added?: string;
}

export interface Job {
	settings: Settings;
	/** The time now, in a moment.js format. */
	now: (format: string) => string;
	stamp: boolean;
	row: "auto" | "force" | "no";
	/** Properties other plugins already write. */
	leave?: string[];
	/** Read 01/02/2026 as 1 February. */
	dayFirst?: boolean;
	/** Headings edited today, for {sections}. */
	sections?: string[];
	/** The row this plugin wrote today, so its change text can grow. */
	mine?: string;
	/** Change text typed by the user. */
	note?: string;
	/** A row was already added today. If it is gone, the user removed it. */
	added?: boolean;
	/** A big change: 1.3 becomes 2.0. */
	major?: boolean;
	/** The date format of the daily notes, used when a table has none yet. */
	tableDate?: string;
}

const FULL = "YYYY-MM-DDTHH:mm:ss";

export const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
const lower = (s: string) => s.trim().toLowerCase();
const unquote = (s: string) => s.replace(/^(["'])(.*)\1$/, "$2");

/** The moment format of a date already in a note, or null if it is not a date. */
export function formatOf(value: string, dayFirst = false): string | null {
	if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return "YYYY-MM-DD";
	if (/^\d{4}\/\d{2}\/\d{2}$/.test(value)) return "YYYY/MM/DD";
	const d = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/.exec(value);
	if (d) {
		const a = Number(d[1]);
		const b = Number(d[3]);
		const day = a > 12 || (b <= 12 && (d[2] === "." || dayFirst));
		if ((day ? b : a) > 12) return null;
		const one = d[1].length === 2 ? (day ? "DD" : "MM") : day ? "D" : "M";
		const two = d[3].length === 2 ? (day ? "MM" : "DD") : day ? "M" : "D";
		return `${one}${d[2]}${two}${d[2]}YYYY`;
	}
	const m = /^\d{4}-\d\d-\d\d([T ])\d\d:\d\d(:\d\d)?(\.\d+)?(Z|[+-]\d\d(:?)\d\d)?$/.exec(value);
	if (!m) return null;
	const zone = !m[4] ? "" : m[4] === "Z" || m[5] ? "Z" : "ZZ";
	return `YYYY-MM-DD${m[1] === "T" ? "[T]" : " "}HH:mm${m[2] ? ":ss" : ""}${m[3] ? ".SSS" : ""}${zone}`;
}

/** A value that means a date, even in a style that cannot be read. */
const looksDated = (v: string) => /\d/.test(v) && /\d{4}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/i.test(v);

const unlink = (v: string) => v.replace(/^\[\[(.*)\]\]$/, "$1");
const dateIn = (raw: string) => unlink(unquote(raw));

/** A date as year, month, day text, so two dates can be compared. */
function sortKey(value: string, format: string): string {
	const parts = value.match(/\d+/g) ?? [];
	const order = format.match(/Y+|M+|D+/g) ?? [];
	const at = (c: string) => (parts[order.findIndex((o) => o.startsWith(c))] ?? "").padStart(c === "Y" ? 4 : 2, "0");
	return at("Y") + at("M") + at("D");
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
	const linked = /^\[\[.*\]\]$/.test(unquote(p.raw));
	return { at: p.line, del: 1, ins: [`${p.key}: ${quote}${linked ? `[[${value}]]` : value}${quote}`] };
}

/**
 * The property to stamp. "blocked" means the note has a date property in a
 * style that cannot be read: leave it, and never add a second one.
 */
export function dateProperty(props: Prop[], s: Settings, dayFirst = false): { prop?: Prop; blocked?: boolean } {
	const readable = (p: Prop) => !dateIn(p.raw) || formatOf(dateIn(p.raw), dayFirst) !== null;
	if (s.property.trim()) {
		const p = find(props, s.property);
		if (!p) return {};
		return readable(p) || s.propertyFormat.trim() ? { prop: p } : { blocked: true };
	}
	let blocked = false;
	for (const name of list(s.knownProperties)) {
		const p = find(props, name);
		if (!p) continue;
		if (readable(p)) return { prop: p };
		// "last: Smith" is a surname, not a date.
		if (looksDated(dateIn(p.raw))) blocked = true;
	}
	return { blocked };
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
	/** The "> " of a callout the table sits in. */
	quote: string;
}

const QUOTE = /^(?:\s*>)+ ?/;
const quoteOf = (line: string) => QUOTE.exec(line)?.[0] ?? "";
const bare = (line: string) => line.replace(QUOTE, "");

/** The history table: one under a known heading, or one anywhere with date, version and change columns. */
export function findTable(lines: string[], s: Settings): Table | null {
	return scanTables(lines, s, false) ?? scanTables(lines, s, true);
}

function scanTables(lines: string[], s: Settings, anywhere: boolean): Table | null {
	const wanted = list(s.headings).map(lower);
	let fence = "";
	let level = 0;
	let callout = false;
	for (let i = 0; i < lines.length; i++) {
		const quote = quoteOf(lines[i]);
		const line = bare(lines[i]);
		if (!quote) callout = false;
		const f = /^\s*(```|~~~)/.exec(line);
		if (f) fence = !fence ? f[1] : f[1] === fence ? "" : fence;
		if (fence) continue;
		// A callout title works like a heading, for the table inside it.
		const title = quote ? /^\[![\w-]+\][+-]?\s+(.*)$/.exec(line) : null;
		if (title && wanted.includes(lower(title[1]))) callout = true;
		const h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
		if (h) {
			if (wanted.includes(lower(h[2]))) level = h[1].length;
			else if (h[1].length <= level) level = 0;
			continue;
		}
		if ((!level && !callout && !anywhere) || !line.trim().startsWith("|") || !/^\s*\|?[\s:|-]*-[\s:|-]*$/.test(bare(lines[i + 1] ?? ""))) continue;
		const head = cells(line).map(lower);
		const col = (names: string) => {
			const all = list(names).map(lower);
			return head.findIndex((c) => all.includes(c.replace(/\.$/, "")));
		};
		const version = col(s.versionColumns);
		const change = col(s.changeColumns);
		const t: Table = {
			rule: i + 1,
			rows: [],
			columns: head.length,
			date: col(s.dateColumns),
			version,
			change: change >= 0 || version < 0 ? change : col(s.looseColumns),
			author: col(s.authorColumns),
			quote,
		};
		// A list of events with a date and a description is not a change log.
		const history = anywhere ? t.version >= 0 && t.change >= 0 : t.version >= 0 || t.change >= 0;
		if (t.date < 0 || !history) continue;
		for (let j = i + 2; bare(lines[j] ?? "").trim().startsWith("|") && quoteOf(lines[j]) === quote; j++) t.rows.push({ line: j, cells: cells(bare(lines[j])) });
		return t;
	}
	return null;
}

export function bump(version: string, major = false, style: Settings["versionStyle"] = "follow"): string {
	if (major) return version.replace(/\d+(\.\d+)*/, (n) => {
		const parts = n.split(".");
		return [String(Number(parts[0]) + 1), ...parts.slice(1).map(() => "0")].join(".") + (parts.length === 1 && style === "small" ? ".0" : "");
	});
	if (style === "small" && /^\D*\d+$/.test(version)) return version + ".1";
	return version.replace(/(\d+)(?=\D*$)/, (n) => String(Number(n) + 1));
}

export const changeText = (s: Settings, sections: string[] = []) => s.changeText.replace("{sections}", sections.join(", ")).replace(/\s+/g, " ").trim();

const escape = (v: string) => v.replace(/\|/g, "\\|");

function rowText(lines: string[], t: Table, row: string[]): string {
	const widths = bare(lines[t.rule]).trim().replace(/^\||\|$/g, "").split("|").map((c) => Math.max(c.length - 2, 0));
	return `${t.quote}| ${row.map((c, i) => c.padEnd(widths[i] ?? 0)).join(" | ")} |`;
}

/** The new history row, or today's row with more in it, or null. */
function rowEdit(lines: string[], t: Table, job: Job): { edit: Edit; version: string; drop?: Edit[] } | null {
	const s = job.settings;
	const used = t.rows.filter((r) => r.cells.some(Boolean));
	const plain = (c: string | undefined) => unlink(c ?? "");
	const dated = used.map((r) => plain(r.cells[t.date])).filter((d) => formatOf(d, job.dayFirst));
	const format = s.tableDateFormat.trim() || formatOf(dated[dated.length - 1] ?? "", job.dayFirst) || job.tableDate || "YYYY-MM-DD";
	const today = job.now(format);
	const text = job.note ?? changeText(s, job.sections);

	if (job.row !== "force" && used.some((r) => (r.cells[t.date] ?? "").includes(today))) {
		const own = t.change < 0 ? undefined : used.find((r) => lines[r.line] === job.mine && (r.cells[t.date] ?? "").includes(today));
		if (!own) return null;
		const next = rowText(lines, t, own.cells.map((c, i) => (i === t.change ? escape(text) : c)));
		return next === lines[own.line] ? null : { edit: { at: own.line, del: 1, ins: [next], row: true }, version: "" };
	}

	if (job.row !== "force" && job.added) return null;

	const keys = dated.map((d) => sortKey(d, format));
	const newestFirst = s.order === "top" || (s.order === "auto" && keys.length > 1 && keys[0] > keys[keys.length - 1]);
	const newest = newestFirst ? used[0] : used[used.length - 1];
	const highest = used.map((r) => r.cells[t.version] ?? "").sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
	const version = t.version < 0 ? "" : highest === undefined ? "1" : bump(highest, job.major, s.versionStyle);

	const row = Array<string>(t.columns).fill("");
	row[t.date] = s.linkDates || newest?.cells[t.date]?.startsWith("[[") ? `[[${today}]]` : today;
	if (t.version >= 0) row[t.version] = version;
	if (t.change >= 0) row[t.change] = escape(text);
	if (t.author >= 0) row[t.author] = escape(s.author);
	const ins = [rowText(lines, t, row)];

	const blank = t.rows.find((r) => !r.cells.some(Boolean));
	if (blank) return { edit: { at: blank.line, del: 1, ins, row: true }, version };
	const last = t.rows[t.rows.length - 1]?.line ?? t.rule;
	// Old rows beyond the limit go, from the old end.
	const extra = s.keepRows > 0 ? Math.max(used.length + 1 - s.keepRows, 0) : 0;
	const old = extra ? (newestFirst ? used.slice(-extra) : used.slice(0, extra)) : [];
	const drop = old.map((r) => ({ at: r.line, del: 1, ins: [] as string[] }));
	return { edit: { at: newestFirst ? t.rule + 1 : last + 1, del: 0, ins, row: true }, version, drop };
}

/** Put the rows of the history table in date order. */
export function sortRows(lines: string[], s: Settings, newestFirst: boolean, dayFirst = false): Edit[] {
	const t = findTable(lines, s);
	if (!t) return [];
	const key = (r: Table["rows"][number]) => {
		const date = unlink(r.cells[t.date] ?? "");
		const format = formatOf(date, dayFirst);
		return format ? sortKey(date, format) : "";
	};
	const version = (r: Table["rows"][number]) => (t.version < 0 ? "" : (r.cells[t.version] ?? ""));
	const oldestFirst = [...t.rows].sort((a, b) => key(a).localeCompare(key(b)) || version(a).localeCompare(version(b), undefined, { numeric: true }));
	// Rows without a date stay at the bottom.
	const dated = oldestFirst.filter(key);
	const sorted = [...(newestFirst ? dated.reverse() : dated), ...t.rows.filter((r) => !key(r))];
	return t.rows.map((r, i) => ({ at: r.line, del: 1, ins: [lines[sorted[i].line]] })).filter((e) => e.ins[0] !== lines[e.at]);
}

/** A first history table, as lines. */
export function newTable(s: Settings, today: string, text = s.firstText): string[] {
	const author = escape(s.author);
	const name = (names: string, fallback: string) => list(names)[0] ?? fallback;
	const head = [name(s.dateColumns, "Date"), name(s.versionColumns, "Version"), name(s.changeColumns, "Change"), ...(author ? [name(s.authorColumns, "Author")] : [])];
	const row = [s.linkDates ? `[[${today}]]` : today, "1", escape(text), ...(author ? [author] : [])];
	const line = (c: string[]) => `| ${c.join(" | ")} |`;
	return [`# ${list(s.headings)[0] ?? "History"}`, "", line(head), line(head.map(() => "---")), line(row)];
}

/** Where a new history section goes, or null when the note has its own. */
function tablePlace(lines: string[], block: string[], headings: string): Edit | null {
	const wanted = list(headings).map(lower);
	const heading = /^#{1,6}\s+(.*?)\s*#*$/;
	const at = lines.findIndex((l) => wanted.includes(lower(heading.exec(l)?.[1] ?? "")));
	if (at < 0) {
		// At the very end, so a cursor on the last lines stays where it is.
		return { at: lines.length, del: 0, ins: lines[lines.length - 1].trim() ? ["", ...block] : block };
	}
	// An empty history heading gets the table. One with text in it is left alone.
	let next = at + 1;
	while (next < lines.length && !lines[next].trim()) next++;
	if (next < lines.length && !heading.test(lines[next])) return null;
	return { at: at + 1, del: 0, ins: ["", ...block.slice(2), ...(next === at + 1 && next < lines.length ? [""] : [])] };
}

/** Every change one edit of the note calls for, in line order. */
export function plan(lines: string[], job: Job): Edit[] {
	const s = job.settings;
	const fm = frontmatter(lines);
	const off = find(fm.props, s.optOutProperty);
	if ((off && lower(unquote(off.raw)) === "false") || find(fm.props, "excalidraw-plugin") || lines[0]?.startsWith("<%")) return [];

	const edits: Edit[] = [];
	const table = s.table && job.row !== "no" ? findTable(lines, s) : null;
	const row = table ? rowEdit(lines, table, job) : null;
	if (row) {
		edits.push(row.edit, ...(row.drop ?? []));
		const v = s.versionProperty.trim() ? find(fm.props, s.versionProperty) : undefined;
		if (v && row.version) edits.push(setProp(v, row.version));
	}

	const bodyStart = fm.end > 0 ? fm.end + 1 : 0;
	const empty = lines.slice(bodyStart).every((l) => !l.trim());
	if (s.table && s.addTable && job.row !== "no" && !job.added && !table && !empty && !list(s.specialProperties).some((n) => find(fm.props, n))) {
		const block = newTable(s, job.now(s.tableDateFormat.trim() || job.tableDate || "YYYY-MM-DD"), job.note);
		const place = tablePlace(lines, block, s.headings);
		if (place) edits.push({ ...place, table: true });
	}

	if (s.stamp && job.stamp) {
		const { prop: p, blocked } = dateProperty(fm.props, s, job.dayFirst);
		const name = p?.key ?? (s.property.trim() || s.newProperty.trim());
		if (blocked || job.leave?.some((l) => lower(l) === lower(name))) {
			// Another plugin writes it, or its style cannot be read.
		} else if (p) {
			const value = job.now(s.propertyFormat.trim() || formatOf(dateIn(p.raw), job.dayFirst) || FULL);
			if (value !== dateIn(p.raw)) edits.push(setProp(p, value));
		} else if (s.addMissing && name && !find(fm.props, name)) {
			const line = `${name}: ${job.now(s.propertyFormat.trim() || FULL)}`;
			if (fm.end > 0) edits.push({ at: fm.end, del: 0, ins: [line], added: name });
			else if (lines[0] !== "---") edits.push({ at: 0, del: 0, ins: ["---", line, "---"], added: name });
		}
	}
	return edits.sort((a, b) => a.at - b.at);
}

export function apply(lines: string[], edits: Edit[]): string[] {
	const out = [...lines];
	for (const e of [...edits].reverse()) out.splice(e.at, e.del, ...e.ins);
	return out;
}

/** The heading a line sits under, or "" above the first one. History headings do not count. */
export function sectionAt(lines: string[], line: number, s: Settings): string {
	let fence = "";
	let found = "";
	for (let i = 0; i <= line && i < lines.length; i++) {
		const f = /^\s*(```|~~~)/.exec(lines[i]);
		if (f) fence = !fence ? f[1] : f[1] === fence ? "" : fence;
		const h = fence ? null : /^#{1,6}\s+(.*?)\s*#*$/.exec(lines[i]);
		if (h) found = h[1];
	}
	return list(s.headings).map(lower).includes(lower(found)) ? "" : found;
}

export interface Due {
	path: string;
	date: string;
	days: number;
}

/** Notes whose date is older than the limit, oldest first. */
export function dueForReview(notes: { path: string; frontmatter: Record<string, unknown> }[], s: Settings, today: string, dayFirst = false): Due[] {
	const names = s.property.trim() ? [s.property] : [...list(s.knownProperties), s.newProperty];
	const day = (key: string) => Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6, 8))) / 86400000;
	const now = day(sortKey(today, "YYYY-MM-DD"));
	const due: Due[] = [];
	for (const note of notes) {
		const keys = Object.keys(note.frontmatter);
		for (const name of names) {
			const key = keys.find((k) => lower(k) === lower(name));
			const raw = key ? note.frontmatter[key] : undefined;
			const value = typeof raw === "string" ? unlink(raw) : "";
			const format = formatOf(value, dayFirst);
			if (!format) continue;
			const days = Math.round(now - day(sortKey(value, format)));
			if (days >= s.reviewDays) due.push({ path: note.path, date: value, days });
			break;
		}
	}
	return due.sort((a, b) => b.days - a.days);
}

/** A Bases view of notes not changed for a while. */
export function reviewBase(names: string[], days: number): string {
	const quote = (v: string) => `'${v.replace(/'/g, "''")}'`;
	const old = names.map((n) => `        - ${quote(`note["${n}"] && date(note["${n}"]) < today() - "${days}d"`)}`);
	return ["views:", "  - type: table", "    name: To review", "    filters:", "      or:", ...old, "    order:", "      - file.name", ...names.map((n) => `      - ${quote(`note.${n}`)}`), ""].join("\n");
}
