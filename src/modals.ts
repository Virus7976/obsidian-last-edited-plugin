import { FuzzySuggestModal, Modal, Setting, TFile, TFolder, type App } from "obsidian";
import type { Due } from "./core";

/** Shown once, so no note gets a new property without a yes. */
export class WelcomeModal extends Modal {
	constructor(
		app: App,
		private done: (addMissing: boolean) => void,
	) {
		super(app);
	}

	onOpen() {
		this.setTitle("Add a date and a history table to every note you edit?");
		this.contentEl.createEl("p", { text: "Notes that already have them are updated either way. You can change this in settings." });
		const choose = (yes: boolean) => () => {
			this.done(yes);
			this.close();
		};
		new Setting(this.contentEl)
			.addButton((b) => b.setButtonText("Only notes that have them").onClick(choose(false)))
			.addButton((b) => b.setButtonText("Every note").setCta().onClick(choose(true)));
	}
}

export class ChangeModal extends Modal {
	constructor(
		app: App,
		private done: (text: string) => void,
	) {
		super(app);
	}

	onOpen() {
		this.setTitle("What changed?");
		const input = this.contentEl.createEl("input", { type: "text", cls: "prompt-input" });
		input.addEventListener("keydown", (e) => {
			if (e.key !== "Enter" || e.isComposing || !input.value.trim()) return;
			e.preventDefault();
			this.close();
			this.done(input.value.trim());
		});
		input.focus();
	}
}

/** Old notes, searched by typing. */
export class ReviewModal extends FuzzySuggestModal<Due> {
	constructor(
		app: App,
		private due: Due[],
	) {
		super(app);
		this.setPlaceholder(`${due.length} to review, oldest first`);
	}

	getItems() {
		return this.due;
	}

	getItemText(d: Due) {
		return `${d.path.replace(/\.md$/, "")} (${d.days} days)`;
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
		this.setPlaceholder("Type a folder name");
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
