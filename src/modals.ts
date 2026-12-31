import { AbstractInputSuggest, FuzzySuggestModal, Modal, Platform, Setting, TFile, TFolder, setIcon, type App, type FuzzyMatch } from "obsidian";
import type { Due } from "./core";
import { t } from "./i18n";

/** The quick switcher's keys at the bottom, in its words. With a new tab: Ctrl+Enter (Cmd+Enter) opens there. */
function keys<T>(modal: FuzzySuggestModal<T>, enter: string, newTab: boolean) {
	// Key hints are for a keyboard: a phone shows none.
	if (!Platform.isMobile) modal.setInstructions([
		{ command: "↑↓", purpose: t("to navigate") },
		{ command: "↵", purpose: enter },
		...(newTab ? [{ command: Platform.isMacOS ? "cmd ↵" : "ctrl ↵", purpose: t("to open in a new tab") }] : []),
		{ command: "esc", purpose: t("to dismiss") },
	]);
	if (!newTab) return;
	modal.scope.register(["Mod"], "Enter", (e) => {
		e.preventDefault();
		modal.selectActiveSuggestion(e);
		return false;
	});
}

/** Open a note, in a new tab with Ctrl (Cmd). At a line when given. */
function openNote(app: App, path: string, evt: MouseEvent | KeyboardEvent, line?: number) {
	const file = app.vault.getAbstractFileByPath(path);
	if (file instanceof TFile) void openFile(app, file, evt.ctrlKey || evt.metaKey, line);
}

/**
 * The keyboard into a note's own editor. Not editor.focus(): after a table cell was edited, that can
 * aim at the cell's editor, which is gone once the note changes, and the keyboard is then lost.
 */
export function focusEditor(editor: unknown) {
	const e = editor as { cm?: { focus: () => void }; focus?: () => void } | null | undefined;
	if (e?.cm) e.cm.focus();
	else if (e?.focus) e.focus();
	else return false;
	return true;
}

/**
 * Open a file with the keyboard in it. Obsidian puts the keyboard back where it was before the list,
 * and when that was nowhere the note opens with no cursor: then the cursor goes in the note.
 */
export async function openFile(app: App, file: TFile, newTab = false, line?: number) {
	const leaf = app.workspace.getLeaf(newTab ? "tab" : false);
	await leaf.openFile(file, { active: true, ...(line === undefined ? {} : { eState: { line } }) });
	window.setTimeout(() => {
		const doc = activeDocument;
		if (doc.activeElement && doc.activeElement !== doc.body) return;
		app.workspace.setActiveLeaf(leaf, { focus: true });
		if (!focusEditor((leaf.view as { editor?: unknown }).editor)) leaf.view.containerEl.focus();
	}, 50);
}

/** Two lines, like the quick switcher: the note's name, then what, when and where. */
function twoLines(el: HTMLElement, title: string, note: string) {
	el.addClass("mod-complex");
	const content = el.createDiv({ cls: "suggestion-content" });
	content.createDiv({ cls: "suggestion-title", text: title });
	if (note) content.createDiv({ cls: "suggestion-note", text: note });
}

const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");

/** Shown once, so no note gets something new without a yes. */
export class WelcomeModal extends Modal {
	constructor(
		app: App,
		private done: (every: boolean) => void,
	) {
		super(app);
	}

	onOpen() {
		this.setTitle(t("Add a date and a history table to every note you edit?"));
		this.contentEl.createEl("p", { text: t("Notes that already have them are updated either way. You can change this in settings.") });
		const choose = (yes: boolean) => () => {
			this.done(yes);
			this.close();
		};
		new Setting(this.contentEl)
			.addButton((b) => b.setButtonText(t("Only notes that have them")).onClick(choose(false)))
			.addButton((b) => b.setButtonText(t("Every note")).setCta().onClick(choose(true)));
	}
}

/** Obsidian's own suggestion list, with words typed before. */
class Past extends AbstractInputSuggest<string> {
	constructor(
		app: App,
		private input: HTMLInputElement,
		private words: string[],
	) {
		super(app, input);
	}

	protected getSuggestions(query: string) {
		const q = query.trim().toLowerCase();
		return q ? this.words.filter((w) => w.toLowerCase().includes(q) && w.toLowerCase() !== q).slice(0, 5) : [];
	}

	renderSuggestion(word: string, el: HTMLElement) {
		el.setText(word);
	}

	selectSuggestion(word: string) {
		this.input.value = word;
		this.input.dispatchEvent(new Event("input"));
		this.close();
	}
}

export class ConfirmModal extends Modal {
	private from: Element | null = null;

	constructor(
		app: App,
		private question: string,
		private yes: () => void,
		/** Where, and the notes it changes: a few names, so the yes is an informed one. */
		private where = "",
		private paths: string[] = [],
	) {
		super(app);
	}

	open() {
		this.from = activeDocument.activeElement;
		super.open();
	}

	onClose() {
		backTo(this.app, this.from);
	}

	onOpen() {
		this.setTitle(this.question);
		if (this.where) this.contentEl.createEl("p", { text: this.where });
		if (this.paths.length) {
			const ul = this.contentEl.createEl("ul");
			for (const path of this.paths.slice(0, 5)) ul.createEl("li", { text: path.replace(/\.md$/, "") });
			if (this.paths.length > 5) ul.createEl("li", { text: `+${this.paths.length - 5} ${t("more")}` });
		}
		new Setting(this.contentEl)
			.addButton((b) => b.setButtonText(t("Cancel")).onClick(() => this.close()))
			.addButton((b) =>
				b.setButtonText(t("Change them")).setCta().onClick(() => {
					this.close();
					this.yes();
				}),
			);
	}
}

type Change = { path: string; date: string; text: string; by: string; line?: number };

/** Changes in all notes, searched by typing. */
export class RecentModal extends FuzzySuggestModal<Change> {
	constructor(
		app: App,
		private rows: Change[],
	) {
		super(app);
		this.setPlaceholder(t("Recent changes, newest first"));
		keys(this, t("to open"), true);
	}

	getItems() {
		return this.rows;
	}

	getItemText(c: Change) {
		return [c.date, c.path.replace(/\.md$/, ""), c.text, c.by].filter(Boolean).join("  ·  ");
	}

	renderSuggestion(m: FuzzyMatch<Change>, el: HTMLElement) {
		const c = m.item;
		twoLines(el, nameOf(c.path), [c.date, folderOf(c.path), c.text, c.by].filter(Boolean).join("  ·  "));
	}

	onChooseItem(c: Change, evt: MouseEvent | KeyboardEvent) {
		// Opens at the row, so the change is in view.
		openNote(this.app, c.path, evt, c.line);
	}
}

/** Where the keyboard was before a popup, so closing it goes back there and not to the page. */
function backTo(app: App, from: Element | null) {
	window.setTimeout(() => {
		const doc = activeDocument;
		if (doc.activeElement && doc.activeElement !== doc.body) return;
		if (from?.isConnected && "focus" in from) (from as HTMLElement).focus();
		else focusEditor(app.workspace.activeEditor?.editor);
	});
}

export class ChangeModal extends Modal {
	private from: Element | null = null;

	constructor(
		app: App,
		private title: string,
		private done: (text: string) => void,
		private past: string[] = [],
		private closed: () => void = () => {},
		private stop?: () => void,
	) {
		super(app);
	}

	open() {
		this.from = activeDocument.activeElement;
		super.open();
	}

	onOpen() {
		this.setTitle(this.title);
		let value = "";
		const save = () => {
			if (!value.trim()) return;
			this.close();
			this.done(value.trim());
		};
		new Setting(this.contentEl)
			.setName(t("Change"))
			.addText((c) => {
				c.onChange((v) => (value = v));
				new Past(this.app, c.inputEl, this.past);
				c.inputEl.addEventListener("keydown", (e) => {
					if (e.key !== "Enter" || e.isComposing) return;
					e.preventDefault();
					save();
				});
				window.setTimeout(() => c.inputEl.focus());
			})
			.addButton((b) => b.setButtonText(t("Save")).setCta().onClick(save));
		const stop = this.stop;
		if (stop) {
			new Setting(this.contentEl).addButton((b) =>
				b.setButtonText(t("Stop asking")).onClick(() => {
					this.close();
					stop();
				}),
			);
		}
	}

	onClose() {
		this.contentEl.empty();
		this.closed();
		backTo(this.app, this.from);
	}
}

/** A small line over the note. It never takes the cursor by itself. */
export class AskBar {
	private el: HTMLElement;
	private input?: HTMLInputElement;
	private open = true;

	constructor(
		app: App,
		parent: HTMLElement,
		private done: (text: string) => void,
		past: string[],
		private back: () => void,
		stop: () => void,
	) {
		this.el = parent.createDiv({ cls: "last-edited-ask" });
		const input = this.el.createEl("input", { type: "text", placeholder: t("What are you changing?") });
		input.setAttribute("aria-label", t("What are you changing?"));
		new Past(app, input, past);
		const off = this.el.createEl("button", { cls: "clickable-icon" });
		off.setAttribute("aria-label", t("Stop asking"));
		setIcon(off, "bell-off");
		off.addEventListener("click", () => {
			this.close();
			stop();
			this.back();
		});
		const x = this.el.createEl("button", { cls: "clickable-icon" });
		x.setAttribute("aria-label", t("Close"));
		setIcon(x, "x");
		x.addEventListener("click", () => {
			this.close();
			this.back();
		});
		// Esc on a button closes the bar too, and the keyboard goes back to the note.
		this.el.addEventListener("keydown", (e) => {
			if (e.key !== "Escape" || e.target === input) return;
			e.preventDefault();
			e.stopPropagation();
			this.close();
			this.back();
		});
		this.input = input;
		input.addEventListener("keydown", (e) => {
			if (e.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
			e.preventDefault();
			e.stopPropagation();
			if (e.key === "Enter") this.save(input.value);
			this.close();
			this.back();
		});
		// Text typed, then a click back into the note: keep it.
		input.addEventListener("blur", (e) => {
			if (!this.open || !input.value.trim()) return;
			this.save(input.value);
			// Tab onto the bar's own button: that button goes with the bar, so the keyboard goes back to the note.
			const inside = !!e.relatedTarget && this.el.contains(e.relatedTarget as Node);
			this.close();
			if (inside) this.back();
		});
	}

	private save(value: string) {
		if (this.open && value.trim()) this.done(value.trim());
		this.open = false;
	}

	close() {
		this.open = false;
		this.el.remove();
	}

	/** The keyboard into the bar, from a command. False when the bar is gone. */
	focus() {
		if (!this.open || !this.el.isConnected || !this.input) return false;
		this.input.focus();
		return true;
	}
}

/** Old notes, searched by typing. */
export class ReviewModal extends FuzzySuggestModal<Due> {
	constructor(
		app: App,
		private due: Due[],
	) {
		super(app);
		this.setPlaceholder(t("Notes to review, oldest first"));
		keys(this, t("to open"), true);
	}

	getItems() {
		return this.due;
	}

	getItemText(d: Due) {
		return d.path.replace(/\.md$/, "");
	}

	renderSuggestion(m: FuzzyMatch<Due>, el: HTMLElement) {
		const d = m.item;
		// The number says what it counts, and from which day.
		twoLines(el, nameOf(d.path), [`${d.days} ${t("days without a change")}`, d.date, folderOf(d.path)].filter(Boolean).join("  ·  "));
	}

	onChooseItem(d: Due, evt: MouseEvent | KeyboardEvent) {
		openNote(this.app, d.path, evt);
	}
}

export class FolderModal extends FuzzySuggestModal<TFolder> {
	constructor(
		app: App,
		private done: (path: string) => void,
	) {
		super(app);
		this.setPlaceholder(t("Type a folder name"));
		keys(this, t("to add the folder"), false);
	}

	getItems() {
		return this.app.vault.getAllLoadedFiles().filter((f): f is TFolder => f instanceof TFolder && f.path !== "/");
	}

	getItemText(f: TFolder) {
		return f.path;
	}

	onChooseItem(f: TFolder) {
		this.done(f.path);
	}
}

/** Pick one by typing. */
export class PickModal<T> extends FuzzySuggestModal<T> {
	constructor(
		app: App,
		hint: string,
		private items: T[],
		private label: (item: T) => string,
		private done: (item: T, evt: MouseEvent | KeyboardEvent) => void,
		/** The Enter key's words in the footer. A note list also opens in a new tab with Ctrl+Enter. */
		enter = t("to open"),
		newTab = false,
	) {
		super(app);
		this.setPlaceholder(hint);
		keys(this, enter, newTab);
	}

	getItems() {
		return this.items;
	}

	getItemText(item: T) {
		return this.label(item);
	}

	onChooseItem(item: T, evt: MouseEvent | KeyboardEvent) {
		this.done(item, evt);
	}
}

/** Notes with a status, grouped by step. The name on top, the step and folder under it. */
export class StatusModal extends FuzzySuggestModal<{ file: TFile; step: string }> {
	constructor(
		app: App,
		private notes: { file: TFile; step: string }[],
		counts: { step: string; count: number }[],
	) {
		super(app);
		this.setPlaceholder(`${t("Notes by status")}: ${counts.map((c) => `${c.count} ${c.step}`).join(", ")}`);
		keys(this, t("to open"), true);
	}

	getItems() {
		return this.notes;
	}

	getItemText(n: { file: TFile; step: string }) {
		return `${n.step} ${n.file.path.replace(/\.md$/, "")}`;
	}

	renderSuggestion(m: FuzzyMatch<{ file: TFile; step: string }>, el: HTMLElement) {
		const n = m.item;
		twoLines(el, n.file.basename, [n.step, folderOf(n.file.path)].filter(Boolean).join("  ·  "));
	}

	onChooseItem(n: { file: TFile; step: string }, evt: MouseEvent | KeyboardEvent) {
		openNote(this.app, n.file.path, evt);
	}
}

export type Worked = { file: TFile; when: string; search: string; change: string };

/** Notes you changed lately, newest first. Type a name, a folder, a day or the words of a change. */
export class WorkedOnModal extends FuzzySuggestModal<Worked> {
	constructor(
		app: App,
		private notes: Worked[],
	) {
		super(app);
		this.setPlaceholder(t("Find a note you worked on: name, folder, day or change"));
		this.limit = 100;
		keys(this, t("to open"), true);
	}

	getItems() {
		return this.notes;
	}

	getItemText(w: Worked) {
		return w.search;
	}

	renderSuggestion(m: FuzzyMatch<Worked>, el: HTMLElement) {
		const w = m.item;
		twoLines(el, w.file.basename, [w.when, folderOf(w.file.path), w.change].filter(Boolean).join("  ·  "));
	}

	onChooseItem(w: Worked, evt: MouseEvent | KeyboardEvent) {
		void openFile(this.app, w.file, evt.ctrlKey || evt.metaKey);
	}
}
