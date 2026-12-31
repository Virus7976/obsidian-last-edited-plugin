import { EditorSelection, Transaction, type ChangeSpec, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { MarkdownView, Notice, Plugin, TFile, TFolder, moment, type Editor, type Menu } from "obsidian";
import { DEFAULTS, WORDS, addToList, madeByApp, comparable, describe, sameParts, apply, approvedStep, statusOf, statusProps, statusText, stepFrom, changedSize, dateProperty, dueForReview, findTable, formatOf, historyRows, reviewBase, list, newTable, period, plan, sortRows, stepCounts, textDiff, undoText, type Edit, type Job, type Settings } from "./core";
import { t } from "./i18n";
import { AskBar, ChangeModal, ConfirmModal, FolderModal, PickModal, focusEditor, openFile, RecentModal, ReviewModal, StatusModal, WelcomeModal, WorkedOnModal, type Worked } from "./modals";
import { SettingsTab } from "./settings";

type Others = {
	plugins?: { plugins?: Record<string, { settings?: Record<string, unknown> }> };
	internalPlugins?: { plugins?: Record<string, { enabled?: boolean; instance?: { options?: { folder?: string; format?: string } } }> };
	metadataTypeManager?: { getAssignedWidget?: (key: string) => string | null; setType?: (key: string, type: string) => unknown };
};

/** The row written today. A "fresh" one is from a new table. */
interface Today {
	day: string;
	row: string;
	/** The note before today's row, to say what is different. */
	base?: string;
}

export default class LastEditedPlugin extends Plugin {
	settings: Settings = { ...DEFAULTS };
	/** Notes waiting for the pause after the last edit. */
	private pending = new Map<string, number>();
	/** What the plugin last wrote, so its own change is not seen as an edit. */
	private wrote = new Map<string, string>();
	private lastEdit = new Map<string, number>();
	private afterBreak = new Set<string>();
	/** A click or key that can change a note without the editor. */
	private touched?: { path: string; at: number; any: boolean };
	private wroteAt = new Map<string, number>();
	/** The row written today per note. Kept on this device, so a restart does not forget. */
	private today: Record<string, Today> = {};
	/** Notes already asked about today. */
	private askedDay = new Map<string, string>();
	private lookedAt = new Map<string, number>();
	private bars = new Map<string, AskBar>();
	/** The text of a note at its last row, to say what changed since. */
	private atRow = new Map<string, string>();
	/** The text as last seen, so a reload or a click is not an edit. */
	private atWrite = new Map<string, string>();
	private popupTimer = 0;
	private status?: HTMLElement;
	private stepBar?: HTMLElement;
	private stepIds: string[] = [];
	/** The last change to many notes, so a command can undo it after the notice is gone. */
	private lastBulk?: { done: { file: TFile; before: string; after: string }[]; at: number };

	async onload() {
		const saved = await this.read();
		this.today = (this.app.loadLocalStorage("last-edited-rows") as LastEditedPlugin["today"] | null) ?? {};
		this.addSettingTab(new SettingsTab(this.app, this));

		this.registerEvent(
			this.app.workspace.on("editor-change", (editor, info) => {
				const file = info.file;
				if (!file) return;
				// The plugin's own write is not an edit.
				const own = this.wrote.get(file.path);
				if (own !== undefined) {
					if (own === editor.getValue()) return;
					this.wrote.delete(file.path);
				}
				if (this.settings.when !== "edit" || this.skip(file)) return;
				void this.edited(file, editor);
			}),
		);

		// Properties, checkboxes and views from other plugins change a note without the editor saying so.
		const watch = (doc: Document) => {
			for (const type of ["input", "pointerup", "keydown", "dragend", "drop"] as const) this.registerDomEvent(doc, type, (e) => this.touch(e.target), true);
			this.registerDomEvent(doc, "visibilitychange", () => {
				if (doc.visibilityState === "hidden") void this.flush(false);
			});
		};
		watch(activeDocument);
		this.registerEvent(this.app.workspace.on("window-open", (_, win) => watch(win.document)));
		this.registerEvent(
			this.app.vault.on("modify", (file) => {
				const t = this.touched;
				if (!(file instanceof TFile) || this.settings.when !== "edit" || !t || Date.now() - t.at > 4000 || (!t.any && t.path !== file.path) || this.skip(file)) return;
				if (Date.now() - (this.wroteAt.get(file.path) ?? 0) < 3000) return;
				this.touched = undefined;
				this.note(file.path);
				this.wait(file.path);
			}),
		);
		this.registerEvent(this.app.vault.on("rename", (file, old) => this.renamed(old, file.path)));

		this.registerEvent(
			this.app.workspace.on("file-open", (file) => {
				// Leaving a note records it now, without the pause.
				for (const path of [...this.pending.keys()]) if (path !== file?.path) void this.run(path);
				if (file) void this.keepText(file);
				this.showStatus();
				this.keepKeyboard();
				window.clearTimeout(this.popupTimer);
				for (const [path, bar] of this.bars) {
					if (path === file?.path) continue;
					bar.close();
					this.bars.delete(path);
				}
				if (this.settings.when === "open" && file && !this.skip(file)) {
					this.note(file.path);
					this.wait(file.path, 1);
				}
			}),
		);
		// Closing Obsidian records what is still waiting.
		this.registerEvent(
			this.app.workspace.on("quit", (tasks) => {
				if (this.pending.size) tasks.addPromise(this.flush(true));
			}),
		);
		this.registerEvent(
			this.app.metadataCache.on("changed", (file) => {
				if (this.status && file === this.app.workspace.getActiveFile()) this.showStatus();
			}),
		);
		this.app.workspace.onLayoutReady(() => {
			const file = this.app.workspace.getActiveFile();
			if (file) void this.keepText(file);
			this.showStatus();
		});

		this.command("add-row", t("Add a history row now"), "list-plus", (file) => this.run(file.path, { stamp: true, row: "force" }, true));
		this.command("add-row-text", t("Add a history row and type the change"), "pen-line", async (file) => this.typeRow(file));
		this.command("add-row-major", t("Add a history row for a big change"), "arrow-up-from-line", (file) => this.run(file.path, { stamp: true, row: "force", major: true }, true));
		this.addCommand({ id: "review", name: t("Show notes to review"), icon: "calendar-clock", callback: () => void this.review() });
		this.command("stamp", t("Set the last edited date now"), "clock", (file) => this.run(file.path, { stamp: true, row: "no" }, true));
		this.command("sort-newest-top", t("Sort history table with newest at the top"), "arrow-up-wide-narrow", (file) => this.sort(file, true));
		this.command("sort-newest-bottom", t("Sort history table with newest at the bottom"), "arrow-down-wide-narrow", (file) => this.sort(file, false));
		this.command("add-table", t("Add a history table to this note"), "table", (file) => this.addTable(file));
		this.command("go-to-change", t("Jump to a change in this note"), "history", async (file) => this.goToChange(file));
		this.command("jump-table", t("Jump to the history table and back"), "table-properties", async (file) => this.jumpTable(file));
		this.command("change-today", t("Add your words to today's history row"), "text-cursor-input", async (file) => this.changeToday(file));
		this.command("reviewed", t("Mark as reviewed"), "check", (file) => this.reviewed(file));
		this.command("approve", t("Approve this note"), "badge-check", async (file) => this.setStep(file, approvedStep(this.settings)));
		this.command("status", t("Change status"), "list-checks", async (file) => this.pickStep(file));
		this.command("status-next", t("Move to the next step"), "arrow-right", async (file) => this.moveStep(file, 1));
		this.command("status-back", t("Move back one step"), "arrow-left", async (file) => this.moveStep(file, -1));
		this.addCommand({ id: "by-status", name: t("Show notes by status"), icon: "kanban", callback: () => this.byStatus() });
		this.stepCommands();
		this.addCommand({ id: "worked-on", name: t("Find a note I worked on"), icon: "file-clock", callback: () => void this.workedOn() });
		this.addCommand({ id: "recent", name: t("Show recent changes in all notes"), icon: "history", callback: () => void this.recent() });
		this.addCommand({ id: "today", name: t("Show today's changes in all notes"), icon: "calendar-check", callback: () => void this.recent(true) });
		this.addCommand({ id: "add-tables", name: t("Add history tables to all notes"), icon: "table", callback: () => void this.addTables() });
		this.addCommand({ id: "add-dates", name: t("Add missing dates from file dates"), icon: "calendar-plus", callback: () => void this.addDates() });
		// The folder items of the file menu, without the menu.
		this.addCommand({ id: "add-tables-folder", name: t("Add history tables to a folder"), icon: "table", callback: () => new FolderModal(this.app, (f) => void this.addTables(f)).open() });
		this.addCommand({ id: "add-dates-folder", name: t("Add missing dates in a folder"), icon: "calendar-plus", callback: () => new FolderModal(this.app, (f) => void this.addDates(f)).open() });
		// The Undo button of the notice, for the keyboard and after the notice is gone.
		this.addCommand({
			id: "undo-bulk",
			name: t("Undo the change to many notes"),
			icon: "undo-2",
			checkCallback: (checking) => {
				const last = this.lastBulk;
				if (!last || Date.now() - last.at > 3600000) return false;
				if (!checking) {
					this.lastBulk = undefined;
					for (const n of activeDocument.querySelectorAll(".notice:has(.last-edited-undo)")) n.remove();
					void this.undo(last.done);
				}
				return true;
			},
		});
		this.command("record-toggle", t("Record this note or not"), "clock-alert", async (file) => this.toggleRecord(file));

		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu, _, info) => {
				const file = info.file;
				if (!file || file.extension !== "md") return;
				this.item(menu, t("Add a history row and type the change"), "pen-line", () => this.typeRow(file));
				this.item(menu, t("Jump to a change in this note"), "history", () => void this.goToChange(file));
				this.item(menu, t("Add a history table to this note"), "table", () => void this.addTable(file));
				this.item(menu, t("Mark as reviewed"), "check", () => void this.reviewed(file));
				this.item(menu, t("Change status"), "list-checks", () => this.pickStep(file));
				this.item(menu, t("Move to the next step"), "arrow-right", () => this.moveStep(file, 1));
			}),
		);
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu, file) => {
				if (file instanceof TFolder) {
					// The vault itself is every note.
					const folder = file.isRoot() ? undefined : file.path;
					this.item(menu, t("Add history tables to this folder"), "table", () => void this.addTables(folder));
					this.item(menu, t("Add missing dates in this folder"), "calendar-plus", () => void this.addDates(folder));
					return;
				}
				if (!(file instanceof TFile) || file.extension !== "md") return;
				this.item(menu, t("Mark as reviewed"), "check", () => void this.reviewed(file));
				this.item(menu, t("Change status"), "list-checks", () => this.pickStep(file));
				this.item(menu, t("Move to the next step"), "arrow-right", () => this.moveStep(file, 1));
				const key = this.settings.optOutProperty.trim();
				if (!key) return;
				const off = String(this.app.metadataCache.getFileCache(file)?.frontmatter?.[key]).toLowerCase() === "false";
				this.item(menu, off ? t("Record changes to this note") : t("Do not record this note"), off ? "clock" : "clock-alert", () => void this.toggleRecord(file));
			}),
		);

		if (!saved) {
			this.app.workspace.onLayoutReady(() =>
				new WelcomeModal(this.app, (every) => {
					Object.assign(this.settings, { addMissing: every, addTable: every });
					void this.save();
				}).open(),
			);
		}
	}

	onunload() {
		window.clearTimeout(this.popupTimer);
		for (const bar of this.bars.values()) bar.close();
		void this.flush(true);
	}

	/** Your name stays on this device, so a team does not sign with one name. */
	private async read() {
		const saved = (await this.loadData()) as Partial<Settings> | null;
		this.settings = { ...DEFAULTS, ...saved };
		if (saved && !("linkHeadings" in saved) && saved.askChange === "bar") this.settings.askChange = "off";
		if (this.settings.changeText === "Updated {sections}") this.settings.changeText = DEFAULTS.changeText;
		// A new user is asked before notes get things they did not have.
		if (!saved) Object.assign(this.settings, { addMissing: false, addTable: false });
		let name = this.app.loadLocalStorage("last-edited-author") as string | null;
		if (name === null && saved?.author) {
			this.app.saveLocalStorage("last-edited-author", (name = saved.author));
			await this.saveData({ ...this.settings, author: "" });
		}
		this.settings.author = name ?? "";
		return saved;
	}

	async save() {
		this.app.saveLocalStorage("last-edited-author", this.settings.author);
		await this.saveData({ ...this.settings, author: "" });
	}

	/** Settings changed by sync. */
	async onExternalSettingsChange() {
		await this.read();
		this.stepCommands();
		this.showStatus();
	}

	/** A line at the bottom of the window. Made only when it is turned on. */
	showStatus() {
		if (!this.settings.statusBar) {
			this.status?.remove();
			this.stepBar?.remove();
			this.status = this.stepBar = undefined;
			return;
		}
		if (!this.status) {
			this.status = this.addStatusBarItem();
			this.status.addClass("mod-clickable");
			this.status.setAttribute("aria-label", t("Add your words to today's history row"));
			this.registerDomEvent(this.status, "click", () => {
				const file = this.app.workspace.getActiveFile();
				if (file?.extension === "md") this.changeToday(file);
			});
		}
		const file = this.app.workspace.getActiveFile();
		const fm = file ? this.app.metadataCache.getFileCache(file)?.frontmatter : undefined;
		const props = Object.entries(fm ?? {}).map(([key, v]) => ({ line: 0, key, raw: typeof v === "string" ? v : "" }));
		const date = dateProperty(props, this.settings, this.dayFirst()).prop?.raw.replace("T", " ");
		this.status.setText(date ? `${t("Edited")} ${date}` : "");
		// A row still waiting for the pause shows on the date itself.
		const waiting = !!file && this.pending.has(file.path);
		this.status.toggleClass("last-edited-waiting", waiting);
		this.status.setAttribute("aria-label", waiting ? t("A row is waiting to be written") : t("Add your words to today's history row"));
		if (!this.stepBar) {
			this.stepBar = this.addStatusBarItem();
			this.stepBar.addClass("mod-clickable");
			this.stepBar.setAttribute("aria-label", t("Change status"));
			this.registerDomEvent(this.stepBar, "click", () => {
				const open = this.app.workspace.getActiveFile();
				if (open?.extension === "md") this.pickStep(open);
			});
		}
		this.stepBar.setText(file ? this.stepOf(file) : "");
	}

	/**
	 * After a table cell was being edited, Obsidian can open the next note with the keyboard nowhere,
	 * so keys do nothing until a click. Put it in the new note then. Only when it is truly lost.
	 */
	private keepKeyboard(tries = 4) {
		window.setTimeout(() => {
			const doc = activeDocument;
			const at = doc.activeElement;
			if (at && at !== doc.body && at.isConnected) return;
			// A list still closing puts the keyboard back itself: look again after it.
			if (doc.querySelector(".modal-container, .menu")) {
				if (tries > 1) this.keepKeyboard(tries - 1);
				return;
			}
			const view = this.app.workspace.getActiveViewOfType(MarkdownView);
			if (view) focusEditor(view.editor);
		}, 150);
	}

	/** The properties other date plugins write, so two plugins do not write one. */
	otherProperties(): string[] {
		const all = (this.app as unknown as Others).plugins?.plugins ?? {};
		const linter = (all["obsidian-linter"]?.settings?.ruleConfigs as Record<string, Record<string, unknown>> | undefined)?.["yaml-timestamp"];
		const names = [
			all["frontmatter-modified-date"]?.settings?.frontmatterProperty,
			all["update-time-on-edit"] ? (all["update-time-on-edit"].settings?.headerUpdated ?? "updated") : undefined,
			linter?.enabled && linter["date-modified"] ? (linter["date-modified-key"] ?? "date modified") : undefined,
		];
		return names.filter((n): n is string => typeof n === "string" && n !== "");
	}

	/** Turn the property that skips one note on or off. The notice says which, since the command name cannot. */
	private async toggleRecord(file: TFile) {
		const key = this.settings.optOutProperty.trim();
		if (!key) {
			new Notice(`${t("Property to skip one note")}: ${t("empty in settings.")}`);
			return;
		}
		const off = String(this.app.metadataCache.getFileCache(file)?.frontmatter?.[key]).toLowerCase() === "false";
		await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			if (off) delete fm[key];
			else fm[key] = false;
		});
		new Notice(off ? t("This note is recorded again.") : t("This note is no longer recorded."));
	}

	private item(menu: Menu, title: string, icon: string, act: () => void) {
		menu.addItem((i) => i.setTitle(title).setIcon(icon).onClick(act));
	}

	private command(id: string, name: string, icon: string, act: (file: TFile) => Promise<void>) {
		this.addCommand({
			id,
			name,
			icon,
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file || file.extension !== "md") return false;
				if (!checking) void act(file);
				return true;
			},
		});
	}

	/** Words typed before, offered again. */
	private past(): string[] {
		return this.settings.suggestAnswers ? ((this.app.loadLocalStorage("last-edited-answers") as string[] | null) ?? []) : [];
	}

	private keepAnswer(text: string) {
		if (this.settings.suggestAnswers) this.app.saveLocalStorage("last-edited-answers", [text, ...this.past().filter((a) => a !== text)].slice(0, 30));
	}

	private askText(title: string, done: (text: string) => void) {
		new ChangeModal(this.app, title, done, this.past()).open();
	}

	private typeRow(file: TFile) {
		this.askText(t("What changed?"), (note) => {
			this.keepAnswer(note);
			void this.run(file.path, { stamp: true, row: "force", words: note }, true);
		});
	}

	private changeToday(file: TFile) {
		// The question bar is open: the keyboard goes there, so the words answer it.
		const bar = this.bars.get(file.path);
		if (bar?.focus()) return;
		this.askText(t("What changed?"), (note) => {
			this.keepAnswer(note);
			void this.run(file.path, { stamp: true, row: "auto", amend: true, words: note }, true);
		});
	}

	private async reviewed(file: TFile) {
		const s = this.settings;
		const set: Record<string, string> = s.reviewedProperty.trim() ? { [s.reviewedProperty]: moment().format("YYYY-MM-DD") } : {};
		await this.run(file.path, { stamp: false, row: "force", note: s.reviewText, keepVersion: true, set }, true);
	}

	/** One command for each step, so each can have a hotkey. */
	stepCommands() {
		for (const id of this.stepIds) this.removeCommand(id);
		this.stepIds = list(this.settings.steps).map((step) => {
			const id = `step-${step.toLowerCase().replace(/\s+/g, "-")}`;
			this.command(id, t("Set the status to {step}").replace("{step}", step), "circle-dot", async (file) => this.setStep(file, step));
			return id;
		});
	}

	private stepOf(file: TFile) {
		// An open note can be ahead of Obsidian's list of properties.
		const editor = this.viewFor(file.path)?.editor;
		if (editor) return statusOf(editor.getValue().split("\n"), this.settings);
		const value: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter?.[this.settings.statusProperty.trim()];
		return typeof value === "string" ? value : "";
	}

	private pickStep(file: TFile) {
		const now = this.stepOf(file);
		new PickModal(this.app, t("Change status"), list(this.settings.steps), (step) => (step === now ? `${step}  ✓` : step), (step) => this.setStep(file, step), t("to set the status")).open();
	}

	private moveStep(file: TFile, by: 1 | -1) {
		const step = stepFrom(this.settings, this.stepOf(file), by);
		if (step) this.setStep(file, step);
		// Say which steps there are, so the fix is in view.
		else new Notice(`${t("There is no step there.")} ${t("Steps")}: ${list(this.settings.steps).join(", ")}`);
	}

	private setStep(file: TFile, step: string) {
		const s = this.settings;
		if (!s.statusProperty.trim()) return;
		const approving = step.toLowerCase() === approvedStep(s).toLowerCase();
		const record = approving && s.approvalRecord;
		if (record && !s.author) {
			this.askText(t("Your name"), (name) => {
				s.author = name;
				void this.save().then(() => this.setStep(file, step));
			});
			return;
		}
		const may = list(s.approvers).map((n) => n.toLowerCase());
		if (record && may.length && !may.includes(s.author.toLowerCase())) {
			new Notice(`${t("Your name is not in the list of approvers.")} ${t("Your name")}: ${s.author}. ${t("Who can approve")}: ${list(s.approvers).join(", ")}`);
			return;
		}
		const job: Partial<Job> = {
			stamp: false,
			row: s.statusRow ? "force" : "no",
			note: statusText(s, step),
			keepVersion: !approving || s.approvalVersion === "same",
			major: approving && s.approvalVersion === "major",
			approver: record ? s.author : "",
			set: statusProps(s, step, s.author, moment().format("YYYY-MM-DD")),
		};
		void this.run(file.path, job, true);
	}

	private byStatus() {
		const order = list(this.settings.steps).map((n) => n.toLowerCase());
		const rank = (step: string) => (order.indexOf(step.toLowerCase()) + 1 || order.length + 1);
		const notes = this.app.vault
			.getMarkdownFiles()
			.filter((f) => !this.skip(f))
			.map((file) => ({ file, step: this.stepOf(file) }))
			.filter((n) => n.step)
			.sort((a, b) => rank(a.step) - rank(b.step) || a.file.path.localeCompare(b.file.path));
		if (!notes.length) new Notice(`${t("No note has a status.")} ${t("Run Change status in a note to give it one.")}`);
		// The count at each step goes in the search box, so the whole picture shows before any typing.
		else new StatusModal(this.app, notes, stepCounts(list(this.settings.steps), notes.map((n) => n.step))).open();
	}

	/** The body of a note, without its properties. */
	private body(text: string) {
		return text.replace(/\r\n/g, "\n").replace(/^---\n[\s\S]*?\n---(\n|$)/, "");
	}

	async keepText(file: TFile) {
		if (file.extension !== "md" || this.pending.has(file.path)) return;
		const disk = await this.app.vault.cachedRead(file);
		const seen = this.atWrite.get(file.path);
		if (seen !== undefined && this.same(seen, disk)) return;
		this.atWrite.set(file.path, disk);
		this.atRow.set(file.path, disk);
		this.forgetOld();
	}

	/** Keep the text of the last 20 notes only. */
	private forgetOld() {
		for (const map of [this.atWrite, this.atRow]) {
			for (const path of map.keys()) {
				if (map.size <= 20) break;
				if (!this.pending.has(path)) map.delete(path);
			}
		}
	}

	private async edited(file: TFile, editor: Editor) {
		if (!this.pending.has(file.path)) {
			const disk = await this.app.vault.cachedRead(file);
			const text = editor.getValue();
			// Git, sync and other plugins change the file first, and the editor follows.
			if ((disk.includes("\r") ? disk.replace(/\r\n/g, "\n") : disk) === text) {
				this.atWrite.set(file.path, text);
				// What someone else changed is not part of this person's row.
				if (this.today[file.path]?.day !== moment().format("YYYY-MM-DD")) this.atRow.set(file.path, text);
				return;
			}
			if (!this.atWrite.has(file.path)) {
				this.atWrite.set(file.path, disk);
				this.atRow.set(file.path, disk);
			}
		}
		this.note(file.path);
		this.wait(file.path);
		this.ask(file.path, editor);
	}

	private parts(text: string) {
		return comparable(text.split(/\r?\n/), this.settings, this.otherProperties());
	}

	private same(a: string, b: string) {
		return a === b || sameParts(this.parts(a), this.parts(b));
	}

	/** What is different since the last row, or since the day started. */
	private changes(path: string, now: string, forced: boolean) {
		const day = moment().format("YYYY-MM-DD");
		const base = (!forced && this.today[path]?.day === day ? this.today[path].base : undefined) ?? this.atRow.get(path);
		if (base === undefined) return { base: now, text: "" };
		const words = { ...WORDS };
		for (const key of Object.keys(words) as (keyof typeof WORDS)[]) words[key] = t(words[key]);
		return { base, text: describe(this.parts(base), this.parts(now), this.settings.quoteChanges, words, this.settings.linkHeadings, "<br>") };
	}

	/** Too little changed for a row of its own. */
	private tooSmall(path: string, text: string) {
		const before = this.atRow.get(path);
		return this.settings.minChange > 0 && before !== undefined && this.today[path]?.day !== moment().format("YYYY-MM-DD") && changedSize(before, this.body(text)) < this.settings.minChange;
	}

	/** At the first edit of the day, ask what is changing, if a row will be written. */
	private ask(path: string, editor: Editor) {
		const day = moment().format("YYYY-MM-DD");
		if (this.settings.askChange === "off" || this.askedDay.get(path) === day || this.today[path]?.day === day) return;
		// A popup takes the keys, so it waits until the typing stops.
		if (this.settings.askChange === "popup") {
			window.clearTimeout(this.popupTimer);
			this.popupTimer = window.setTimeout(() => this.askNow(path, editor, day), Math.min(2500, this.settings.waitSeconds * 1000 - 500));
		} else if (Date.now() - (this.lookedAt.get(path) ?? 0) >= 3000) this.askNow(path, editor, day);
	}

	private askNow(path: string, editor: Editor, day: string) {
		this.lookedAt.set(path, Date.now());
		const text = editor.getValue();
		if (this.askedDay.get(path) === day || this.today[path]?.day === day || this.tooSmall(path, text)) return;
		if (!plan(text.split("\n"), this.job(path)).some((e) => e.row || e.table)) return;
		this.askedDay.set(path, day);
		const answer = (change: string) => {
			this.keepAnswer(change);
			void this.run(path, { words: change }, false, false, true);
		};
		if (this.settings.askChange === "popup") {
			new ChangeModal(this.app, t("What are you changing?"), answer, this.past(), () => focusEditor(editor), () => this.stopAsking()).open();
			return;
		}
		const view = this.viewFor(path);
		if (view) this.bars.set(path, new AskBar(this.app, view.contentEl, answer, this.past(), () => focusEditor(view.editor), () => this.stopAsking()));
	}

	private stopAsking() {
		this.settings.askChange = "off";
		void this.save();
		for (const bar of this.bars.values()) bar.close();
		this.bars.clear();
		new Notice(t("It will not ask again. You can turn this back on in settings."));
	}

	/** Everything the plan needs to know about this note today. */
	private job(path: string): Job {
		const day = moment().format("YYYY-MM-DD");
		const done = this.today[path]?.day === day ? this.today[path] : undefined;
		const daily = (this.app as unknown as Others).internalPlugins?.plugins?.["daily-notes"]?.instance?.options?.format;
		const folders = list(this.settings.tableFolders);
		// A note an Obsi app writes again later keeps only the date, unless asked.
		const tables = (!folders.length || folders.some((f) => path.startsWith(f.replace(/\/+$/, "") + "/"))) && !(this.settings.appNotes === "date" && this.fromApp(path));
		return {
			settings: tables ? this.settings : { ...this.settings, addTable: false, statusOnNew: false },
			approver: this.settings.author,
			now: (format) => moment().format(format),
			stamp: true,
			row: "auto",
			leave: this.otherProperties(),
			dayFirst: this.dayFirst(),
			added: done !== undefined,
			mine: done?.row || undefined,
			tableDate: daily && formatOf(moment().format(daily)) ? daily : undefined,
		};
	}

	private fromApp(path: string) {
		const file = this.app.vault.getAbstractFileByPath(path);
		return madeByApp(path, file instanceof TFile ? this.app.metadataCache.getFileCache(file)?.frontmatter : undefined);
	}

	/** The folders set in settings, plus the ones Obsidian and Templater keep templates in. */
	private skip(file: TFile) {
		if (file.extension !== "md") return true;
		const cache = this.app.metadataCache as unknown as { isUserIgnored?: (path: string) => boolean };
		if (this.settings.skipExcluded && cache.isUserIgnored?.(file.path)) return true;
		const app = this.app as unknown as Others & { internalPlugins?: { plugins?: Record<string, { instance?: { options?: { folder?: string } } }> } };
		const templates = [app.internalPlugins?.plugins?.templates?.instance?.options?.folder, app.plugins?.plugins?.["templater-obsidian"]?.settings?.templates_folder];
		const inside = (f: string) => file.path.startsWith(f.replace(/\/+$/, "") + "/");
		const only = list(this.settings.onlyFolders);
		if (only.length && !only.some(inside)) return true;
		if (this.settings.appNotes === "skip" && this.fromApp(file.path)) return true;
		return [...list(this.settings.ignoreFolders), ...templates].some((f) => typeof f === "string" && f.replace(/\/+$/, "") !== "" && inside(f));
	}

	private touch(target: EventTarget | null) {
		const el = target as Element | null;
		const file = this.app.workspace.getActiveFile();
		if (!file || !el?.closest) return;
		// Typing in the editor is seen already. A click there must not make a sync look like an edit.
		if (el.closest(".markdown-source-view") && !el.closest(".metadata-container")) return;
		if (!el.closest(".workspace-leaf-content")) return;
		// Clicks in the file list, search and other side panes change no note. The Properties pane does.
		if (el.closest(".mod-left-split, .mod-right-split, .workspace-drawer") && !el.closest('.workspace-leaf-content[data-type="file-properties"]')) return;
		// A checkbox in an embedded note changes that other note.
		this.touched = { path: file.path, at: Date.now(), any: el.matches("input.task-list-item-checkbox") };
	}

	/** A note renamed while it waits keeps its place. */
	private renamed(from: string, to: string) {
		const move = <T>(map: Map<string, T>) => {
			const v = map.get(from);
			if (v === undefined) return;
			map.delete(from);
			map.set(to, v);
		};
		const timer = this.pending.get(from);
		if (timer !== undefined) {
			window.clearTimeout(timer);
			this.pending.delete(from);
			this.wait(to);
		}
		move(this.lastEdit);
		move(this.wroteAt);
		move(this.askedDay);
		move(this.bars);
		move(this.atRow);
		move(this.atWrite);
		if (this.afterBreak.delete(from)) this.afterBreak.add(to);
		if (this.today[from]) {
			this.today[to] = this.today[from];
			delete this.today[from];
			this.app.saveLocalStorage("last-edited-rows", this.today);
		}
	}

	private remember(path: string, entry: Omit<Today, "day">) {
		const day = moment().format("YYYY-MM-DD");
		for (const [p, v] of Object.entries(this.today)) if (v.day !== day) delete this.today[p];
		delete this.today[path];
		this.today[path] = { day, ...entry };
		// The saved space is shared with Obsidian: full texts for a few notes only.
		const held = Object.values(this.today).filter((v) => v.base !== undefined);
		for (const [i, v] of held.entries()) {
			if (i >= held.length - 5 && (v.base?.length ?? 0) < 200000) continue;
			delete v.base;
			// Without the old text the row can no longer be rewritten safely.
			v.row = "";
		}
		this.app.saveLocalStorage("last-edited-rows", this.today);
	}

	/** A Bases view when Bases is on. A search list when it is off. */
	private async review() {
		const notes = this.app.vault
			.getMarkdownFiles()
			.filter((f) => !this.skip(f))
			.map((f) => ({ path: f.path, frontmatter: (this.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) }));
		const s = this.settings;
		const wanted = (s.property.trim() ? [s.property] : [...list(s.knownProperties), s.newProperty]).map((n) => n.toLowerCase());
		const names = [...new Set(notes.flatMap((n) => Object.keys(n.frontmatter)).filter((k) => wanted.includes(k.toLowerCase())))];
		const own = notes.some((n) => period(n.frontmatter[s.reviewEveryProperty]) || n.frontmatter[s.reviewedProperty]);
		if (names.length && !own && (this.app as unknown as Others).internalPlugins?.plugins?.bases?.enabled) {
			const path = `${t("Notes to review")} (${s.reviewDays}).base`;
			const old = this.app.vault.getAbstractFileByPath(path);
			const file = old instanceof TFile ? old : await this.app.vault.create(path, reviewBase(names, s.reviewDays));
			await openFile(this.app, file);
			return;
		}
		const due = dueForReview(notes, s, moment().format("YYYY-MM-DD"), this.dayFirst());
		// The number it used, so a list that stays empty can be fixed in settings.
		if (!due.length) new Notice(`${t("No note is old enough to review.")} ${t("Review after days")}: ${s.reviewDays}`);
		else new ReviewModal(this.app, due).open();
	}

	private dayFirst() {
		return moment.localeData().longDateFormat("L").startsWith("D");
	}

	/** Every change in every note that has a history table, newest first. */
	private async recent(today = false) {
		const day = moment().format("YYYYMMDD");
		const rows: { path: string; key: string; date: string; text: string; by: string; line: number }[] = [];
		for (const file of this.app.vault.getMarkdownFiles()) {
			// Obsidian already knows which notes hold a table or a callout.
			if (this.skip(file) || !this.app.metadataCache.getFileCache(file)?.sections?.some((c) => c.type === "table" || c.type === "callout")) continue;
			const lines = (await this.app.vault.cachedRead(file)).split(/\r?\n/);
			for (const row of historyRows(lines, this.settings, this.dayFirst())) if (!today || row.key === day) rows.push({ path: file.path, ...row });
		}
		if (!rows.length) new Notice(today ? t("No note changed today.") : `${t("No history rows yet.")} ${t("Run Add a history table to this note in a note you edit.")}`);
		else new RecentModal(this.app, rows.sort((a, b) => b.key.localeCompare(a.key))).open();
	}

	/**
	 * Notes changed in the last 90 days, newest first. Each carries its day in words (Today, Monday,
	 * 2026-12-14) and the newest row of its history table, so any of those finds it.
	 */
	private async workedOn() {
		const since = Date.now() - 90 * 86400000;
		const files = this.app.vault
			.getMarkdownFiles()
			.filter((f) => f.stat.mtime >= since)
			.sort((a, b) => b.stat.mtime - a.stat.mtime)
			.slice(0, 400);
		if (!files.length) {
			new Notice(t("No note changed lately."));
			return;
		}
		const today = moment().startOf("day");
		const notes: Worked[] = [];
		for (const file of files) {
			const at = moment(file.stat.mtime);
			const days = today.diff(at.clone().startOf("day"), "days");
			const when = days === 0 ? `${t("Today")} ${at.format("HH:mm")}` : days === 1 ? t("Yesterday") : days < 7 ? at.format("dddd") : at.format("YYYY-MM-DD");
			let change = "";
			// Only notes Obsidian knows hold a table are read.
			if (this.app.metadataCache.getFileCache(file)?.sections?.some((c) => c.type === "table" || c.type === "callout")) {
				const rows = historyRows((await this.app.vault.cachedRead(file)).split(/\r?\n/), this.settings, this.dayFirst());
				change = rows.reduce<(typeof rows)[number] | undefined>((a, b) => (!a || b.key > a.key || (b.key === a.key && b.line > a.line) ? b : a), undefined)?.text ?? "";
			}
			const search = [file.basename, file.parent?.path ?? "", when, at.format("dddd YYYY-MM-DD"), change].join(" ");
			notes.push({ file, when, change, search });
		}
		new WorkedOnModal(this.app, notes).open();
	}

	/** A link to the changed note in today's daily note, if that note exists. */
	private async listInDaily(file: TFile) {
		const options = (this.app as unknown as Others).internalPlugins?.plugins?.["daily-notes"]?.instance?.options;
		const folder = options?.folder?.replace(/^\/+|\/+$/g, "");
		const path = `${folder ? folder + "/" : ""}${moment().format(options?.format || "YYYY-MM-DD")}.md`;
		const daily = this.app.vault.getAbstractFileByPath(path);
		if (!(daily instanceof TFile) || daily === file) return;
		const item = `- ${this.app.fileManager.generateMarkdownLink(file, daily.path)}`;
		this.wroteAt.set(path, Date.now());
		await this.change(daily, (lines) => {
			const edit = addToList(lines, this.settings.dailyHeading, item);
			return edit ? [edit] : [];
		});
	}

	/** Edit a note where it is open, or in its file. */
	/** Returns the text before and after (with \n breaks), or null when nothing changed, so Undo knows what was really written. */
	private async change(file: TFile, edits: (lines: string[]) => Edit[]): Promise<{ before: string; after: string } | null> {
		const view = this.viewFor(file.path);
		if (view) {
			const lines = view.editor.getValue().split("\n");
			const found = edits(lines);
			if (!found.length) return null;
			this.write(file.path, view.editor, lines, found);
			return { before: lines.join("\n"), after: apply(lines, found).join("\n") };
		}
		let done: { before: string; after: string } | null = null;
		await this.app.vault.process(file, (text) => {
			const lines = text.split(/\r?\n/);
			const found = edits(lines);
			if (!found.length) return text;
			const after = apply(lines, found);
			done = { before: lines.join("\n"), after: after.join("\n") };
			return after.join(text.includes("\r\n") ? "\r\n" : "\n");
		});
		return done;
	}

	/** The one change to many notes, after a yes. */
	private async bulk(folder: string | undefined, question: string, edits: (file: TFile, lines: string[]) => Edit[]) {
		const todo: TFile[] = [];
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (this.skip(file) || (folder && !file.path.startsWith(folder + "/"))) continue;
			if (edits(file, (await this.app.vault.cachedRead(file)).split(/\r?\n/)).length) todo.push(file);
		}
		if (!todo.length) {
			new Notice(t("Nothing to change."));
			return;
		}
		const where = folder ? `${t("Folder")}: ${folder}` : t("Every note in the vault");
		new ConfirmModal(
			this.app,
			`${question} (${todo.length})`,
			() => {
				void (async () => {
					const done: { file: TFile; before: string; after: string }[] = [];
					for (const file of todo) {
						this.wroteAt.set(file.path, Date.now());
						// Undo keeps what was really written: a snapshot read before (cachedRead can lag the disk) would not match it.
						const wrote = await this.change(file, (lines) => edits(file, lines));
						if (wrote) done.push({ file, ...wrote });
					}
					this.undoNotice(`${t("Notes changed:")} ${done.length}`, done);
				})();
			},
			where,
			todo.map((f) => f.path),
		).open();
	}

	/** A notice with an Undo button, like Obsidian's own after a big change. */
	private undoNotice(message: string, done: { file: TFile; before: string; after: string }[]) {
		const notice = new Notice(message, 10000);
		if (!done.length) return;
		this.lastBulk = { done, at: Date.now() };
		const button = notice.messageEl.createEl("button", { text: t("Undo"), cls: "last-edited-undo" });
		button.addEventListener("click", () => {
			notice.hide();
			this.lastBulk = undefined;
			void this.undo(done);
		});
	}

	/** Put each note back as it was. A note edited since is left alone, and the notice says how many. */
	private async undo(done: { file: TFile; before: string; after: string }[]) {
		let back = 0;
		for (const { file, before, after } of done) {
			const view = this.viewFor(file.path);
			this.wroteAt.set(file.path, Date.now());
			if (view) {
				const now = view.editor.getValue();
				const old = undoText(now, after, before);
				if (old === null) continue;
				const d = textDiff(now, old);
				// The plugin's own write is not an edit, so no row is added for it.
				this.wrote.set(file.path, old);
				this.dispatch((view.editor as unknown as { cm: EditorView }).cm, { changes: { from: d.from, to: d.to, insert: d.insert } });
				back++;
				continue;
			}
			await this.app.vault.process(file, (text) => {
				const old = undoText(text, after, before);
				if (old === null) return text;
				back++;
				return old.split("\n").join(text.includes("\r\n") ? "\r\n" : "\n");
			});
		}
		// The notice's button is gone with the notice: the keyboard goes back to the note.
		window.setTimeout(() => {
			const doc = activeDocument;
			if (!doc.activeElement || doc.activeElement === doc.body || doc.activeElement.closest(".notice")) focusEditor(this.app.workspace.activeEditor?.editor);
		}, 50);
		const kept = done.length - back;
		new Notice(kept ? `${t("Notes put back:")} ${back}. ${t("Changed since, so left alone:")} ${kept}` : `${t("Notes put back:")} ${back}`);
	}

	private async addTables(folder?: string) {
		await this.bulk(folder, t("Add a history table to these notes?"), (file, lines) => {
			// A folder picked by hand beats the folder setting.
			const settings = { ...this.settings, table: true, addTable: true };
			return plan(lines, { ...this.job(file.path), settings, stamp: false, added: false, words: undefined }).filter((e) => e.table);
		});
	}

	private async addDates(folder?: string) {
		await this.bulk(folder, t("Add the file date to these notes?"), (file, lines) => {
			const settings = { ...this.settings, stamp: true, addMissing: true };
			const modified = file.stat.mtime;
			return plan(lines, { ...this.job(file.path), settings, row: "no", now: (f) => moment(modified).format(f) }).filter((e) => e.added);
		});
	}

	private note(path: string) {
		const now = Date.now();
		const before = this.lastEdit.get(path);
		this.lastEdit.set(path, now);
		if (this.settings.newRow === "break" && before && now - before > this.settings.breakMinutes * 60000) this.afterBreak.add(path);
	}

	private wait(path: string, seconds = this.settings.waitSeconds) {
		window.clearTimeout(this.pending.get(path));
		const fresh = !this.pending.has(path);
		this.pending.set(path, window.setTimeout(() => void this.run(path), seconds * 1000));
		if (fresh) this.showStatus();
	}

	private async flush(closing: boolean) {
		await Promise.all([...this.pending.keys()].map((path) => this.run(path, undefined, false, closing)));
	}

	private viewFor(path: string): MarkdownView | null {
		for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
			const view = leaf.view;
			if (view instanceof MarkdownView && view.file?.path === path && view.getMode() === "source") return view;
		}
		return null;
	}

	private async run(path: string, what?: Partial<Job>, asked = false, closing = false, answered = false) {
		window.clearTimeout(this.pending.get(path));
		if (this.pending.delete(path)) this.showStatus();
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		const view = this.viewFor(path);
		const editor = view?.editor;
		// Writing while a table cell or a property is being typed in would take the focus.
		if (!asked && !closing && !answered && editor && activeDocument.activeElement?.closest(".cm-table-widget, .metadata-container")) return this.wait(path);

		// An answer to the question is part of an ordinary run.
		const usual = !what || answered;
		const job: Job = { ...this.job(path), edited: usual, ...what };
		if (this.afterBreak.delete(path) && !what?.row) job.row = "force";
		const now = editor?.getValue() ?? (await this.app.vault.cachedRead(file));
		if (usual) {
			const seen = this.atWrite.get(path);
			if (!answered && this.settings.when === "edit" && seen !== undefined && this.same(seen, now)) return;
			// The text of an approved note must have changed, not only its properties.
			if (seen !== undefined && this.body(seen) === this.body(now)) job.edited = false;
			if (!job.words && this.tooSmall(path, now)) job.row = "no";
		}
		const change = this.changes(path, now, job.row === "force");
		job.changes = change.text;
		// {sections} is the headings that really changed.
		job.sections = [...new Set(this.parts(now).filter((p) => p.section && change.text.includes(p.section)).map((p) => p.section))];

		let changed = false;
		let madeRow = false;
		const keep = (edits: Edit[]) => {
			changed = edits.length > 0;
			const row = edits.find((e) => e.row);
			const table = edits.find((e) => e.table);
			const written = row ?? table;
			if (written) this.remember(path, { base: change.base, row: written.fixed ? "" : (written.auto ?? "") });
			if (changed) this.wroteAt.set(path, Date.now());
			madeRow = !!(row || table);
		};
		if (view && editor) {
			const lines = editor.getValue().split("\n");
			const edits = plan(lines, job);
			keep(edits);
			if (changed) this.write(path, editor, lines, edits);
			const added = edits.find((e) => e.added);
			if (added || edits.some((e) => e.del && !e.row)) this.showProperty(view, added);
			if (changed && closing) await view.save();
		} else {
			await this.app.vault.process(file, (text) => {
				const eol = text.includes("\r\n") ? "\r\n" : "\n";
				const lines = text.split(/\r?\n/);
				const edits = plan(lines, job);
				keep(edits);
				const added = edits.find((e) => e.added);
				if (added) this.showProperty(null, added);
				return changed ? apply(lines, edits).join(eol) : text;
			});
		}
		if (asked && !changed) new Notice(t("Nothing to change in this note."));
		{
			const after = this.body(this.viewFor(path)?.editor.getValue() ?? (await this.app.vault.cachedRead(file)));
			this.atWrite.set(path, after);
			if (madeRow || !this.atRow.has(path)) this.atRow.set(path, after);
		}
		if (changed && !closing && this.settings.dailyList) await this.listInDaily(file);
	}

	/** Give new date properties their date picker, and show the Properties box at once. */
	private showProperty(view: MarkdownView | null, edit?: Edit) {
		const types = (this.app as unknown as Others).metadataTypeManager;
		for (const line of edit?.ins ?? []) {
			const at = line.indexOf(": ");
			const name = line.slice(0, at);
			const format = at > 0 ? formatOf(line.slice(at + 2)) : null;
			if (format && !types?.getAssignedWidget?.(name)) void types?.setType?.(name, format.includes("HH") ? "datetime" : "date");
		}
		// Obsidian does not redraw the box for a change made by a plugin in the editor.
		const note = view as unknown as { loadFrontmatter?: (data: string) => void; editor: Editor } | null;
		note?.loadFrontmatter?.(note.editor.getValue());
	}

	/** Change only the lines that need it, so the cursor stays and undo skips it. */
	private write(path: string, editor: Editor, lines: string[], edits: Edit[]) {
		this.wrote.set(path, apply(lines, edits).join("\n"));
		const cm = (editor as unknown as { cm: EditorView }).cm;
		const doc = cm.state.doc;
		const changes: ChangeSpec[] = edits.map((e) => {
			const text = e.ins.join("\n");
			if (e.del) {
				const line = doc.line(e.at + 1);
				// A removed row takes its line break with it.
				return e.ins.length ? { from: line.from, to: line.to, insert: text } : { from: doc.line(e.at).to, to: line.to };
			}
			// Add after the line above, so a cursor at the start of the next line stays on it.
			return e.at ? { from: doc.line(e.at).to, insert: "\n" + text } : { from: 0, insert: text + "\n" };
		});
		const set = cm.state.changes(changes);
		// Text added under the cursor goes after it. A cursor at the very top moves down with its text.
		const top = edits[0]?.at === 0 && !edits[0].del;
		const move = (pos: number) => set.mapPos(pos, top && pos === 0 ? 1 : -1);
		const sel = cm.state.selection;
		const selection = EditorSelection.create(sel.ranges.map((r) => EditorSelection.range(move(r.anchor), move(r.head))), sel.mainIndex);
		// Removed rows must be possible to undo.
		const removes = edits.some((e) => e.del && !e.ins.length);
		this.dispatch(cm, { changes: set, selection, annotations: Transaction.addToHistory.of(removes) });
	}

	/**
	 * A change made by the plugin, not typed. Marked "set": with the cursor in a table cell, Obsidian
	 * throws away any other change outside that cell, so a status or date was silently not written.
	 * "set" closes the cell first. The keyboard stays in the note.
	 */
	private dispatch(cm: EditorView, spec: TransactionSpec) {
		const inCell = !!activeDocument.activeElement?.closest(".cm-table-widget") && cm.dom.contains(activeDocument.activeElement);
		cm.dispatch({ ...spec, userEvent: "set" });
		if (inCell) window.setTimeout(() => {
			const doc = activeDocument;
			if (!doc.activeElement || doc.activeElement === doc.body || !doc.activeElement.isConnected) cm.focus();
		});
	}

	/** The lines of a note: from its editor when open, so unsaved text counts. */
	private async linesOf(file: TFile) {
		return (this.viewFor(file.path)?.editor.getValue() ?? (await this.app.vault.cachedRead(file))).split(/\r?\n/);
	}

	/** Put the cursor on a line, in the open editor or by opening the note there. */
	private async goTo(file: TFile, line: number) {
		const view = this.viewFor(file.path);
		if (!view) {
			await openFile(this.app, file, false, line);
			return;
		}
		this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
		const at = { line, ch: 0 };
		view.editor.setCursor(at);
		view.editor.scrollIntoView({ from: at, to: at }, true);
		view.editor.focus();
	}

	/** Pick a row from this note's history. It goes to the changed heading, or to the row. */
	private async goToChange(file: TFile) {
		const lines = await this.linesOf(file);
		const rows = historyRows(lines, this.settings, this.dayFirst()).sort((a, b) => b.key.localeCompare(a.key) || b.line - a.line);
		if (!rows.length) {
			new Notice(findTable(lines, this.settings) ? t("No history rows yet.") : `${t("This note has no history table.")} ${t("Run Add a history table to this note.")}`);
			return;
		}
		new PickModal(this.app, t("Jump to a change in this note"), rows, (r) => [r.date, r.text, r.by].filter(Boolean).join("  ·  "), (r) => {
			// Found in the text itself: Obsidian's list of headings lags a moment behind a row just written.
			const head = r.heads.map((h) => lines.findIndex((l) => /^#{1,6}\s/.test(l) && l.replace(/^#{1,6}\s+/, "").replace(/\s+#*\s*$/, "").trim() === h)).find((i) => i >= 0);
			void this.goTo(file, head ?? r.line);
		}, t("to jump there")).open();
	}

	/** Where the cursor was before a jump to the table, per note. */
	private before = new Map<string, number>();

	private async jumpTable(file: TFile) {
		const view = this.viewFor(file.path);
		const lines = await this.linesOf(file);
		const rows = historyRows(lines, this.settings, this.dayFirst());
		const table = findTable(lines, this.settings);
		if (!table) {
			new Notice(`${t("This note has no history table.")} ${t("Run Add a history table to this note.")}`);
			return;
		}
		const first = table.rule - 1;
		const last = rows.length ? Math.max(...rows.map((r) => r.line)) : table.rule;
		const here = view?.editor.getCursor().line;
		const back = this.before.get(file.path);
		// In the table: go back. Elsewhere: go to the newest row.
		if (here !== undefined && here >= first && here <= last + 1 && back !== undefined) {
			this.before.delete(file.path);
			await this.goTo(file, back);
			return;
		}
		if (here !== undefined) this.before.set(file.path, here);
		const newest = rows.length ? rows.reduce((a, b) => (b.key > a.key || (b.key === a.key && b.line > a.line) ? b : a)).line : table.rule;
		await this.goTo(file, newest);
	}

	private async sort(file: TFile, newestFirst: boolean) {
		const dayFirst = this.dayFirst();
		const view = this.viewFor(file.path);
		let changed = false;
		const rows = (lines: string[]) => {
			const edits = sortRows(lines, this.settings, newestFirst, dayFirst);
			changed = edits.length > 0;
			return edits;
		};
		if (view) {
			const lines = view.editor.getValue().split("\n");
			const edits = rows(lines);
			if (changed) this.write(file.path, view.editor, lines, edits);
		} else {
			await this.app.vault.process(file, (text) => {
				const eol = text.includes("\r\n") ? "\r\n" : "\n";
				const lines = text.split(/\r?\n/);
				return apply(lines, rows(lines)).join(eol);
			});
		}
		if (!changed) new Notice(t("Nothing to sort in this note."));
	}

	private async addTable(file: TFile) {
		const text = await this.app.vault.read(file);
		if (findTable(text.split(/\r?\n/), this.settings)) {
			new Notice(t("This note already has a history table."));
			return;
		}
		const today = moment().format(this.settings.tableDateFormat || this.job(file.path).tableDate || "YYYY-MM-DD");
		const block = newTable(this.settings, today, this.settings.firstText, this.settings.author).join("\n");
		await this.app.vault.process(file, (t) => `${t.replace(/\s*$/, "")}\n\n${block}\n`);
	}
}
