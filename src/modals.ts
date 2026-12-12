import { Modal, Setting, type App } from "obsidian";

/** Shown once, so no note gets a new property without a yes. */
export class WelcomeModal extends Modal {
	constructor(
		app: App,
		private done: (addMissing: boolean) => void,
	) {
		super(app);
	}

	onOpen() {
		this.setTitle("Add a date to every note you edit?");
		this.contentEl.createEl("p", { text: "Notes that already have a last edited property are updated either way. You can change this in settings." });
		const choose = (yes: boolean) => () => {
			this.done(yes);
			this.close();
		};
		new Setting(this.contentEl)
			.addButton((b) => b.setButtonText("Only notes that have one").onClick(choose(false)))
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
