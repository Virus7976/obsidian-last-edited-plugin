import { Transaction, type ChangeSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { MarkdownView, Notice, Plugin, TFile, moment, type Editor } from "obsidian";
import { DEFAULTS, apply, findTable, list, plan, type Edit, type Job, type Settings } from "./core";
import { SettingsTab } from "./settings";

export default class LastEditedPlugin extends Plugin {
	settings: Settings = { ...DEFAULTS };
	/** Notes waiting for the pause after the last edit. */
	private pending = new Map<string, number>();
	/** What the plugin last wrote, so its own change is not seen as an edit. */
	private wrote = new Map<string, string>();
	private lastEdit = new Map<string, number>();
	private afterBreak = new Set<string>();

	async onload() {
		this.settings = { ...DEFAULTS, ...((await this.loadData()) as Partial<Settings> | null) };
		this.addSettingTab(new SettingsTab(this.app, this));

		this.registerEvent(
			this.app.workspace.on("editor-change", (editor, info) => {
				const file = info.file;
				if (this.settings.when !== "edit" || !file || this.skip(file)) return;
				if (this.wrote.get(file.path) === editor.getValue()) return;
				this.note(file.path);
				this.wait(file.path);
			}),
		);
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

		this.command("add-row", "Add a history row now", (file) => this.run(file.path, { stamp: true, row: "force" }, true));
		this.command("stamp", "Set the last edited date now", (file) => this.run(file.path, { stamp: true, row: "no" }, true));
		this.command("add-table", "Add a history table to this note", (file) => this.addTable(file));
	}

	onunload() {
		for (const t of this.pending.values()) window.clearTimeout(t);
		this.pending.clear();
	}

	/** The property Update modified date writes, so both do not write it. */
	otherPluginProperty(): string | undefined {
		const app = this.app as unknown as { plugins?: { plugins?: Record<string, { settings?: { frontmatterProperty?: string } }> } };
		return app.plugins?.plugins?.["frontmatter-modified-date"]?.settings?.frontmatterProperty;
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

	private skip(file: TFile) {
		if (file.extension !== "md") return true;
		return list(this.settings.ignoreFolders).some((f) => file.path.startsWith(f.replace(/\/+$/, "") + "/"));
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

	private editorFor(path: string): Editor | null {
		for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
			const view = leaf.view;
			if (view instanceof MarkdownView && view.file?.path === path && view.getMode() === "source") return view.editor;
		}
		return null;
	}

	private async run(path: string, what?: Pick<Job, "stamp" | "row">, asked = false) {
		window.clearTimeout(this.pending.get(path));
		this.pending.delete(path);
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		const editor = this.editorFor(path);
		// Writing while a table cell is being typed in would close the cell.
		if (!asked && editor && activeDocument.activeElement?.closest(".cm-table-widget")) return this.wait(path);

		const job: Job = {
			settings: this.settings,
			now: (format) => moment().format(format),
			stamp: true,
			row: this.afterBreak.delete(path) ? "force" : "auto",
			leave: this.otherPluginProperty(),
			...what,
		};

		let changed = false;
		if (editor) {
			const lines = editor.getValue().split("\n");
			const edits = plan(lines, job);
			changed = edits.length > 0;
			if (changed) this.write(path, editor, lines, edits);
		} else {
			await this.app.vault.process(file, (text) => {
				const eol = text.includes("\r\n") ? "\r\n" : "\n";
				const lines = text.split(/\r?\n/);
				const edits = plan(lines, job);
				changed = edits.length > 0;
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
				return { from: line.from, to: line.to, insert: text };
			}
			// Add after the line above, so a cursor at the start of the next line stays on it.
			return e.at ? { from: doc.line(e.at).to, insert: "\n" + text } : { from: 0, insert: text + "\n" };
		});
		const set = cm.state.changes(changes);
		// At the very top of a note the cursor must move down with its text.
		cm.dispatch({ changes: set, selection: cm.state.selection.map(set, edits[0].at ? -1 : 1), annotations: Transaction.addToHistory.of(false) });
	}

	private async addTable(file: TFile) {
		const text = await this.app.vault.read(file);
		if (findTable(text.split(/\r?\n/), this.settings.headings)) {
			new Notice("This note already has a history table.");
			return;
		}
		const heading = list(this.settings.headings)[0] ?? "History";
		const today = moment().format(this.settings.tableDateFormat || "YYYY-MM-DD");
		const author = this.settings.author;
		const head = ["Date", "Version", "Change", ...(author ? ["Author"] : [])];
		const row = [today, "1", "New", ...(author ? [author] : [])];
		const line = (c: string[]) => `| ${c.join(" | ")} |`;
		const block = [`# ${heading}`, "", line(head), line(head.map(() => "---")), line(row)].join("\n");
		await this.app.vault.process(file, (t) => `${t.replace(/\s*$/, "")}\n\n${block}\n`);
	}
}
