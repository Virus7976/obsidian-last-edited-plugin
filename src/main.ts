import { EditorSelection, Transaction, type ChangeSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { MarkdownView, Notice, Plugin, TFile, moment, type Editor, type Menu } from "obsidian";
import { DEFAULTS, apply, dueForReview, findTable, formatOf, reviewBase, list, newTable, plan, sectionAt, sortRows, type Edit, type Job, type Settings } from "./core";
import { t } from "./i18n";
import { AskBar, ChangeModal, ReviewModal, WelcomeModal } from "./modals";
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
	answer?: string;
	fresh?: boolean;
}

export default class LastEditedPlugin extends Plugin {
	settings: Settings = { ...DEFAULTS };
	/** Notes waiting for the pause after the last edit. */
	private pending = new Map<string, number>();
	/** What the plugin last wrote, so its own change is not seen as an edit. */
	private wrote = new Map<string, string>();
	private lastEdit = new Map<string, number>();
	private afterBreak = new Set<string>();
	/** Headings edited today, per note. */
	private sections = new Map<string, { day: string; names: Set<string> }>();
	/** A click or key that can change a note without the editor. */
	private touched?: { path: string; at: number; any: boolean };
	private wroteAt = new Map<string, number>();
	/** The row written today per note. Kept on this device, so a restart does not forget. */
	private today: Record<string, Today> = {};
	/** Notes already asked about today. */
	private askedDay = new Map<string, string>();
	private lookedAt = new Map<string, number>();
	private answers = new Map<string, { day: string; text: string }>();
	private bars = new Map<string, AskBar>();

	async onload() {
		const saved = (await this.loadData()) as Partial<Settings> | null;
		this.settings = { ...DEFAULTS, ...saved };
		// A new user is asked before notes get things they did not have.
		if (!saved) Object.assign(this.settings, { addMissing: false, addTable: false });
		this.today = (this.app.loadLocalStorage("last-edited-rows") as LastEditedPlugin["today"] | null) ?? {};
		this.addSettingTab(new SettingsTab(this.app, this));

		this.registerEvent(
			this.app.workspace.on("editor-change", (editor, info) => {
				const file = info.file;
				if (this.settings.when !== "edit" || !file || this.skip(file)) return;
				const text = editor.getValue();
				if (this.wrote.get(file.path) === text) return;
				this.noteSection(file.path, text.split("\n"), editor.getCursor().line);
				this.note(file.path);
				this.wait(file.path);
				this.ask(file.path, editor);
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

		this.command("add-row", t("Add a history row now"), "list-plus", (file) => this.run(file.path, { stamp: true, row: "force" }, true));
		this.command("add-row-text", t("Add a history row and type the change"), "pen-line", async (file) => this.typeRow(file));
		this.command("add-row-major", t("Add a history row for a big change"), "arrow-up-from-line", (file) => this.run(file.path, { stamp: true, row: "force", major: true }, true));
		this.addCommand({ id: "review", name: t("Show notes to review"), icon: "calendar-clock", callback: () => void this.review() });
		this.command("stamp", t("Set the last edited date now"), "clock", (file) => this.run(file.path, { stamp: true, row: "no" }, true));
		this.command("sort-newest-top", t("Sort history table with newest at the top"), "arrow-up-wide-narrow", (file) => this.sort(file, true));
		this.command("sort-newest-bottom", t("Sort history table with newest at the bottom"), "arrow-down-wide-narrow", (file) => this.sort(file, false));
		this.command("add-table", t("Add a history table to this note"), "table", (file) => this.addTable(file));

		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu, _, info) => {
				const file = info.file;
				if (!file || file.extension !== "md") return;
				this.item(menu, t("Add a history row and type the change"), "pen-line", () => this.typeRow(file));
				this.item(menu, t("Add a history table to this note"), "table", () => void this.addTable(file));
			}),
		);
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu, file) => {
				if (!(file instanceof TFile) || file.extension !== "md") return;
				const key = this.settings.optOutProperty.trim();
				if (!key) return;
				const off = String(this.app.metadataCache.getFileCache(file)?.frontmatter?.[key]).toLowerCase() === "false";
				this.item(menu, off ? t("Record changes to this note") : t("Do not record this note"), off ? "clock" : "clock-alert", () => {
					void this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
						if (off) delete fm[key];
						else fm[key] = false;
					});
				});
			}),
		);

		if (!saved) {
			this.app.workspace.onLayoutReady(() =>
				new WelcomeModal(this.app, (every) => {
					Object.assign(this.settings, { addMissing: every, addTable: every });
					void this.saveData(this.settings);
				}).open(),
			);
		}
	}

	onunload() {
		for (const bar of this.bars.values()) bar.close();
		void this.flush(true);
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

	private typeRow(file: TFile) {
		new ChangeModal(this.app, t("What changed?"), (note) => void this.run(file.path, { stamp: true, row: "force", note }, true)).open();
	}

	/** At the first edit of the day, ask what is changing, if a row will be written. */
	private ask(path: string, editor: Editor) {
		const day = moment().format("YYYY-MM-DD");
		if (this.settings.askChange === "off" || this.askedDay.get(path) === day || this.today[path]?.day === day) return;
		if (Date.now() - (this.lookedAt.get(path) ?? 0) < 3000) return;
		this.lookedAt.set(path, Date.now());
		if (!plan(editor.getValue().split("\n"), this.job(path)).some((e) => e.row || e.table)) return;
		this.askedDay.set(path, day);
		const answer = (text: string) => {
			this.answers.set(path, { day, text });
			void this.run(path, undefined, false, false, true);
		};
		if (this.settings.askChange === "popup") {
			new ChangeModal(this.app, t("What are you changing?"), answer, () => editor.focus(), () => this.stopAsking()).open();
			return;
		}
		const view = this.viewFor(path);
		if (view) this.bars.set(path, new AskBar(view.contentEl, answer, () => view.editor.focus(), () => this.stopAsking()));
	}

	private stopAsking() {
		this.settings.askChange = "off";
		void this.saveData(this.settings);
		for (const bar of this.bars.values()) bar.close();
		this.bars.clear();
		new Notice(t("It will not ask again. You can turn this back on in settings."));
	}

	/** Everything the plan needs to know about this note today. */
	private job(path: string): Job {
		const day = moment().format("YYYY-MM-DD");
		const done = this.today[path]?.day === day ? this.today[path] : undefined;
		const typed = this.answers.get(path);
		const answer = typed?.day === day ? typed.text : done?.answer;
		const daily = (this.app as unknown as Others).internalPlugins?.plugins?.["daily-notes"]?.instance?.options?.format;
		return {
			settings: this.settings,
			now: (format) => moment().format(format),
			stamp: true,
			row: "auto",
			leave: this.otherProperties(),
			dayFirst: this.dayFirst(),
			added: done !== undefined,
			sections: [...(this.sections.get(path)?.names ?? [])],
			// The first row of a new table keeps its text until the user says more.
			mine: done && (!done.fresh || answer) ? done.row : undefined,
			note: answer,
			tableDate: daily && formatOf(moment().format(daily)) ? daily : undefined,
		};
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
		return [...list(this.settings.ignoreFolders), ...templates].some((f) => typeof f === "string" && f.replace(/\/+$/, "") !== "" && inside(f));
	}

	private touch(target: EventTarget | null) {
		const el = target as Element | null;
		const file = this.app.workspace.getActiveFile();
		if (!file || !el?.closest) return;
		// Typing in the editor is seen already. A click there must not make a sync look like an edit.
		if (el.closest(".markdown-source-view") && !el.closest(".metadata-container")) return;
		if (!el.closest(".workspace-leaf-content")) return;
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
		move(this.sections);
		move(this.wroteAt);
		move(this.askedDay);
		move(this.answers);
		move(this.bars);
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
		this.today[path] = { day, ...entry };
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
		if (names.length && (this.app as unknown as Others).internalPlugins?.plugins?.bases?.enabled) {
			const path = `${t("Notes to review")} (${s.reviewDays}).base`;
			const old = this.app.vault.getAbstractFileByPath(path);
			const file = old instanceof TFile ? old : await this.app.vault.create(path, reviewBase(names, s.reviewDays));
			await this.app.workspace.getLeaf(false).openFile(file);
			return;
		}
		const due = dueForReview(notes, s, moment().format("YYYY-MM-DD"), this.dayFirst());
		if (!due.length) new Notice(t("No note is old enough to review."));
		else new ReviewModal(this.app, due).open();
	}

	private dayFirst() {
		return moment.localeData().longDateFormat("L").startsWith("D");
	}

	private noteSection(path: string, lines: string[], line: number) {
		const day = moment().format("YYYY-MM-DD");
		let s = this.sections.get(path);
		if (s?.day !== day) this.sections.set(path, (s = { day, names: new Set() }));
		const name = sectionAt(lines, line, this.settings);
		if (name) s.names.add(name);
	}

	private note(path: string) {
		const now = Date.now();
		const before = this.lastEdit.get(path);
		this.lastEdit.set(path, now);
		if (this.settings.newRow === "break" && before && now - before > this.settings.breakMinutes * 60000) this.afterBreak.add(path);
	}

	private wait(path: string, seconds = this.settings.waitSeconds) {
		window.clearTimeout(this.pending.get(path));
		this.pending.set(path, window.setTimeout(() => void this.run(path), seconds * 1000));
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
		this.pending.delete(path);
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		const view = this.viewFor(path);
		const editor = view?.editor;
		// Writing while a table cell or a property is being typed in would take the focus.
		if (!asked && !closing && !answered && editor && activeDocument.activeElement?.closest(".cm-table-widget, .metadata-container")) return this.wait(path);

		const job: Job = { ...this.job(path), ...what };
		if (this.afterBreak.delete(path) && !what?.row) job.row = "force";

		let changed = false;
		const keep = (edits: Edit[]) => {
			changed = edits.length > 0;
			const row = edits.find((e) => e.row);
			const table = edits.find((e) => e.table);
			// Text typed with the command is theirs. It is not rewritten later.
			const entry = what?.note === undefined ? { answer: job.note } : {};
			if (row) this.remember(path, { ...entry, row: what?.note === undefined ? row.ins[0] : "" });
			else if (table) this.remember(path, { ...entry, row: [...table.ins].reverse().find(Boolean) ?? "", fresh: true });
			if (changed) this.wroteAt.set(path, Date.now());
			// A new row after a break starts its own list of headings.
			if (row && job.row === "force") this.sections.delete(path);
		};
		if (view && editor) {
			const lines = editor.getValue().split("\n");
			const edits = plan(lines, job);
			keep(edits);
			if (changed) this.write(path, editor, lines, edits);
			const added = edits.find((e) => e.added);
			if (added?.added) this.showProperty(view, added);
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
	}

	/** Give a new property its date picker, and show the Properties box at once. */
	private showProperty(view: MarkdownView | null, edit: Edit) {
		const name = edit.added ?? "";
		const types = (this.app as unknown as Others).metadataTypeManager;
		const line = edit.ins.find((l) => l.startsWith(`${name}:`)) ?? "";
		const value = line.slice(name.length + 1).trim();
		const format = formatOf(value);
		if (format && !types?.getAssignedWidget?.(name)) void types?.setType?.(name, format.includes("HH") ? "datetime" : "date");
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
		cm.dispatch({ changes: set, selection, annotations: Transaction.addToHistory.of(removes) });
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
		const block = newTable(this.settings, today).join("\n");
		await this.app.vault.process(file, (t) => `${t.replace(/\s*$/, "")}\n\n${block}\n`);
	}
}
