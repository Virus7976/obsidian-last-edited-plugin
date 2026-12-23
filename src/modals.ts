import { AbstractInputSuggest, FuzzySuggestModal, Modal, Platform, Setting, TFile, TFolder, setIcon, type App, type FuzzyMatch } from "obsidian";
import type { Due } from "./core";
import { t } from "./i18n";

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
	constructor(
		app: App,
		private question: string,
		private yes: () => void,
	) {
		super(app);
	}

	onOpen() {
		this.setTitle(this.question);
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
	}

	getItems() {
		return this.rows;
	}

	getItemText(c: Change) {
		return [c.date, c.path.replace(/\.md$/, ""), c.text, c.by].filter(Boolean).join("  ·  ");
	}

	onChooseItem(c: Change) {
		const file = this.app.vault.getAbstractFileByPath(c.path);
		// Opens at the row, so the change is in view.
		if (file instanceof TFile) void this.app.workspace.getLeaf(false).openFile(file, c.line === undefined ? undefined : { eState: { line: c.line } });
	}
}

export class ChangeModal extends Modal {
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
	}
}

/** A small line over the note. It never takes the cursor by itself. */
export class AskBar {
	private el: HTMLElement;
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
		});
		const x = this.el.createEl("button", { cls: "clickable-icon" });
		x.setAttribute("aria-label", t("Close"));
		setIcon(x, "x");
		x.addEventListener("click", () => this.close());
		input.addEventListener("keydown", (e) => {
			if (e.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
			e.preventDefault();
			e.stopPropagation();
			if (e.key === "Enter") this.save(input.value);
			this.close();
			this.back();
		});
		// Text typed, then a click back into the note: keep it.
		input.addEventListener("blur", () => {
			if (!this.open || !input.value.trim()) return;
			this.save(input.value);
			this.close();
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
}

/** Old notes, searched by typing. */
export class ReviewModal extends FuzzySuggestModal<Due> {
	constructor(
		app: App,
		private due: Due[],
	) {
		super(app);
		this.setPlaceholder(t("Notes to review, oldest first"));
	}

	getItems() {
		return this.due;
	}

	getItemText(d: Due) {
		return `${d.path.replace(/\.md$/, "")} (${d.days})`;
	}

	onChooseItem(d: Due) {
		const file = this.app.vault.getAbstractFileByPath(d.path);
		if (file instanceof TFile) void this.app.workspace.getLeaf(false).openFile(file);
	}
}

export class FolderModal extends FuzzySuggestModal<TFolder> {
	constructor(
		app: App,
		private done: (path: string) => void,
	) {
		super(app);
		this.setPlaceholder(t("Type a folder name"));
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
		private done: (item: T) => void,
	) {
		super(app);
		this.setPlaceholder(hint);
	}

	getItems() {
		return this.items;
	}

	getItemText(item: T) {
		return this.label(item);
	}

	onChooseItem(item: T) {
		this.done(item);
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
		// The quick switcher's keys: Ctrl+Enter (Cmd+Enter) opens it in a new tab.
		this.setInstructions([
			{ command: "↵", purpose: t("open") },
			{ command: Platform.isMacOS ? "cmd ↵" : "ctrl ↵", purpose: t("open in new tab") },
			{ command: "esc", purpose: t("close") },
		]);
		this.scope.register(["Mod"], "Enter", (e) => {
			e.preventDefault();
			this.selectActiveSuggestion(e);
			return false;
		});
	}

	getItems() {
		return this.notes;
	}

	getItemText(w: Worked) {
		return w.search;
	}

	renderSuggestion(m: FuzzyMatch<Worked>, el: HTMLElement) {
		const w = m.item;
		el.addClass("mod-complex");
		const content = el.createDiv({ cls: "suggestion-content" });
		content.createDiv({ cls: "suggestion-title", text: w.file.basename });
		const where = w.file.parent && !w.file.parent.isRoot() ? w.file.parent.path : "";
		content.createDiv({ cls: "suggestion-note", text: [w.when, where, w.change].filter(Boolean).join("  ·  ") });
	}

	onChooseItem(w: Worked, evt: MouseEvent | KeyboardEvent) {
		void this.app.workspace.getLeaf(evt.ctrlKey || evt.metaKey ? "tab" : false).openFile(w.file);
	}
}
