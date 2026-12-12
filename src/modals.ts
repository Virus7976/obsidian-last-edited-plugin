import { FuzzySuggestModal, Modal, Setting, TFile, TFolder, setIcon, type App } from "obsidian";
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

export class ChangeModal extends Modal {
	constructor(
		app: App,
		private title: string,
		private done: (text: string) => void,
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
		parent: HTMLElement,
		private done: (text: string) => void,
		private back: () => void,
		stop: () => void,
	) {
		this.el = parent.createDiv({ cls: "last-edited-ask" });
		const input = this.el.createEl("input", { type: "text", placeholder: t("What are you changing?") });
		input.setAttribute("aria-label", t("What are you changing?"));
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
