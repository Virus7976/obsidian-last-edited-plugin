import { EditorSelection, Transaction, type ChangeSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { MarkdownView, Notice, Plugin, TFile, moment, type Editor } from "obsidian";
import { DEFAULTS, apply, dueForReview, findTable, list, newTable, plan, sectionAt, sortRows, type Edit, type Job, type Settings } from "./core";
import { ChangeModal, ReviewModal, WelcomeModal } from "./modals";
import { SettingsTab } from "./settings";

type Others = { plugins?: { plugins?: Record<string, { settings?: Record<string, unknown> }> } };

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
	private today: Record<string, { day: string; row: string }> = {};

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

		this.command("add-row", "Add a history row now", (file) => this.run(file.path, { stamp: true, row: "force" }, true));
		this.command("add-row-text", "Add a history row and type the change", async (file) => {
			new ChangeModal(this.app, (note) => void this.run(file.path, { stamp: true, row: "force", note }, true)).open();
		});
		this.command("add-row-major", "Add a history row for a big change", (file) => this.run(file.path, { stamp: true, row: "force", major: true }, true));
		this.addCommand({ id: "review", name: "Show notes to review", callback: () => this.review() });
		this.command("stamp", "Set the last edited date now", (file) => this.run(file.path, { stamp: true, row: "no" }, true));
		this.command("sort-newest-top", "Sort history table with newest at the top", (file) => this.sort(file, true));
		this.command("sort-newest-bottom", "Sort history table with newest at the bottom", (file) => this.sort(file, false));
		this.command("add-table", "Add a history table to this note", (file) => this.addTable(file));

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

	private command(id: string, name: string, act: (file: TFile) => Promise<void>) {
		this.addCommand({
			id,
			name,
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file || file.extension !== "md") return false;
				if (!checking) void act(file);
				return true;
			},
		});
	}

	/** The folders set in settings, plus the ones Obsidian and Templater keep templates in. */
	private skip(file: TFile) {
		if (file.extension !== "md") return true;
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
		if (this.afterBreak.delete(from)) this.afterBreak.add(to);
		if (this.today[from]) {
			this.today[to] = this.today[from];
			delete this.today[from];
			this.app.saveLocalStorage("last-edited-rows", this.today);
		}
	}

	private remember(path: string, row: string) {
		const day = moment().format("YYYY-MM-DD");
		for (const [p, v] of Object.entries(this.today)) if (v.day !== day) delete this.today[p];
		this.today[path] = { day, row };
		this.app.saveLocalStorage("last-edited-rows", this.today);
	}

	private review() {
		const notes = this.app.vault
			.getMarkdownFiles()
			.filter((f) => !this.skip(f))
			.map((f) => ({ path: f.path, frontmatter: (this.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) }));
		const due = dueForReview(notes, this.settings, moment().format("YYYY-MM-DD"), this.dayFirst());
		if (!due.length) new Notice(`No note is older than ${this.settings.reviewDays} days.`);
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

	private async run(path: string, what?: Partial<Job>, asked = false, closing = false) {
		window.clearTimeout(this.pending.get(path));
		this.pending.delete(path);
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		const view = this.viewFor(path);
		const editor = view?.editor;
		// Writing while a table cell or a property is being typed in would take the focus.
		if (!asked && !closing && editor && activeDocument.activeElement?.closest(".cm-table-widget, .metadata-container")) return this.wait(path);

		const done = this.today[path]?.day === moment().format("YYYY-MM-DD") ? this.today[path] : undefined;
		const job: Job = {
			settings: this.settings,
			now: (format) => moment().format(format),
			stamp: true,
			row: this.afterBreak.delete(path) ? "force" : "auto",
			leave: this.otherProperties(),
			dayFirst: this.dayFirst(),
			added: done !== undefined,
			sections: [...(this.sections.get(path)?.names ?? [])],
			mine: done?.row,
			...what,
		};

		let changed = false;
		const keep = (edits: Edit[]) => {
			changed = edits.length > 0;
			const row = edits.find((e) => e.row);
			// Text the user typed is theirs. It is not rewritten later.
			if (row) this.remember(path, job.note === undefined ? row.ins[0] : "");
			else if (edits.some((e) => e.table)) this.remember(path, "");
			if (changed) this.wroteAt.set(path, Date.now());
			// A new row after a break starts its own list of headings.
			if (row && job.row === "force") this.sections.delete(path);
		};
		if (view && editor) {
			const lines = editor.getValue().split("\n");
			const edits = plan(lines, job);
			keep(edits);
			if (changed) this.write(path, editor, lines, edits);
			if (changed && closing) await view.save();
		} else {
			await this.app.vault.process(file, (text) => {
				const eol = text.includes("\r\n") ? "\r\n" : "\n";
				const lines = text.split(/\r?\n/);
				const edits = plan(lines, job);
				keep(edits);
				return changed ? apply(lines, edits).join(eol) : text;
			});
		}
		if (asked && !changed) new Notice("Nothing to change in this note.");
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
		if (!changed) new Notice("Nothing to sort in this note.");
	}

	private async addTable(file: TFile) {
		const text = await this.app.vault.read(file);
		if (findTable(text.split(/\r?\n/), this.settings)) {
			new Notice("This note already has a history table.");
			return;
		}
		const today = moment().format(this.settings.tableDateFormat || "YYYY-MM-DD");
		const block = newTable(this.settings, today).join("\n");
		await this.app.vault.process(file, (t) => `${t.replace(/\s*$/, "")}\n\n${block}\n`);
	}
}
