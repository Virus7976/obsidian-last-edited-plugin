import { PluginSettingTab, type App, type SettingDefinition, type SettingDefinitionItem } from "obsidian";
import type LastEditedPlugin from "./main";
import { list, summaries, type Settings } from "./core";
import { t } from "./i18n";
import { FolderModal } from "./modals";

export class SettingsTab extends PluginSettingTab {
	constructor(
		app: App,
		private plugin: LastEditedPlugin,
	) {
		super(app, plugin);
	}

	getControlValue(key: string): unknown {
		return this.plugin.settings[key as keyof Settings];
	}

	async setControlValue(key: string, value: unknown) {
		Object.assign(this.plugin.settings, { [key]: value });
		await this.plugin.save();
		if (key === "statusBar") this.plugin.showStatus();
		if (key === "steps") this.plugin.stepCommands();
		const open = this.app.workspace.getActiveFile();
		if (open && (key === "backToDraft" || key === "minChange" || key === "statusOnNew")) await this.plugin.keepText(open);
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const toggle = (name: string, desc: string, key: keyof Settings): SettingDefinition => ({ name: t(name), desc: t(desc), control: { type: "toggle", key } });
		const text = (name: string, desc: string, key: keyof Settings): SettingDefinition => ({ name: t(name), desc: t(desc), control: { type: "text", key } });
		// The value sits next to the slider, with its unit, so nobody has to drag it to find out.
		const slider = (name: string, desc: string, key: keyof Settings, min: number, max: number, unit: string, zero = ""): SettingDefinition => ({
			name: t(name),
			desc: t(desc),
			control: { type: "slider", key, min, max, step: 1, displayFormat: (v: number) => (v === 0 && zero ? t(zero) : `${v} ${t(unit)}`) },
		});
		const dropdown = (name: string, desc: string, key: keyof Settings, options: Record<string, string>): SettingDefinition => ({
			name: t(name),
			desc: t(desc),
			control: { type: "dropdown", key, options: Object.fromEntries(Object.entries(options).map(([k, v]) => [k, t(v)])) },
		});
		const other = this.plugin.otherProperties().join(", ");
		// Each page shows what it is set to, like Obsidian's own pages do.
		const now = (page: keyof ReturnType<typeof summaries>) => () =>
			summaries(this.plugin.settings, {
				day: t("Once a day"),
				dayBreak: t("Once a day, and after a break"),
				keep: t("Rows to keep"),
				edit: t("When I edit it"),
				open: t("When I open it"),
				allFolders: t("All folders.").replace(/\.$/, ""),
				only: t("Only"),
				skip: t("Skip"),
				noSteps: t("No steps"),
			})[page];

		const folders = (heading: string, empty: string, key: "ignoreFolders" | "onlyFolders") => {
			const all = list(this.plugin.settings[key]);
			const save = (next: string[], then?: () => void) => void this.setControlValue(key, next.join(", ")).then(() => {
				this.update();
				if (then) window.setTimeout(then, 50);
			});
			// After a delete the list is drawn again: the keyboard goes to the next folder, or to Add folder.
			const refocus = (i: number) => () => {
				const group = Array.from(activeDocument.querySelectorAll(".setting-group.mod-list")).find((g) => g.querySelector(".setting-item-heading .setting-item-name")?.textContent === t(heading));
				const rows = group?.querySelectorAll<HTMLElement>(".setting-items .extra-setting-button");
				(rows?.[Math.min(i, rows.length - 1)] ?? group?.querySelector<HTMLElement>(".setting-item-heading .extra-setting-button"))?.focus();
			};
			return {
				type: "list" as const,
				heading: t(heading),
				emptyState: t(empty),
				items: all.map((f) => ({ name: f })),
				onDelete: (i: number) => save(all.filter((_, j) => j !== i), refocus(i)),
				addItem: { name: t("Add folder"), action: () => new FolderModal(this.app, (f) => save([...new Set([...all, f])])).open() },
			};
		};

		return [
			{
				type: "group",
				items: [
					toggle("Set the date", other ? `${t("Another plugin writes this, so this plugin leaves it:")} ${other}` : "Writes the date in the note's properties.", "stamp"),
					toggle("Add it when missing", "Notes without the property get one.", "addMissing"),
					toggle("Add history rows", "In notes that have a history table.", "table"),
					dropdown("Row order", "Where the newest row goes. Automatic follows the table. To reorder old rows, use the sort commands.", "order", { auto: "Automatic", top: "Newest at the top", bottom: "Newest at the bottom" }),
					text("Change text", "Put in the change column. {changes} says what changed. {sections} is only the headings.", "changeText"),
					toggle("Link the headings", "Click a heading in the history row to jump there.", "linkHeadings"),
					toggle("Quote the changed words", "Off: the row names the heading and counts the lines.", "quoteChanges"),
					dropdown("Ask what you are changing", "At the first edit of a note each day. Your words go above the automatic text.", "askChange", { bar: "A bar under the note", popup: "A popup", off: "Do not ask" }),
					text("Your name", "Put in an author column. Kept on this device only.", "author"),
					dropdown("Notes made by Obsi apps", "In the Obsi folder, or with an app property. The app may write them again.", "appNotes", { all: "Record them like other notes", date: "Only the date", skip: "Leave them alone" }),
					toggle("Date at the bottom of the window", "Click it to change today's text. Desktop only.", "statusBar"),
				],
			},
			{
				type: "group",
				items: [
					{
						type: "page",
						name: t("Date property"),
						desc: t("Its name and date format."),
						displayValue: now("date"),
						items: [
							{
								type: "group",
								items: [
						text("Property name", "Leave empty to use the one the note already has.", "property"),
						text("Names to look for", "Used when the name above is empty. First match wins.", "knownProperties"),
						text("Name for a new property", "Used when a property is added.", "newProperty"),
						text("Date format", "Leave empty to keep the note's format.", "propertyFormat"),
								],
							},
						],
					},
					{
						type: "page",
						name: t("History table"),
						desc: t("New rows, versions and limits."),
						displayValue: now("table"),
						items: [
							{
								type: "group",
								items: [
						toggle("Give every note a table", "A note you edit that has no history table gets one, at the end or under an empty history heading.", "addTable"),
						text("Table headings", "A table under one of these headings, or with date, version and change columns.", "headings"),
						dropdown("New row", "How often a note gets a row.", "newRow", { day: "Once a day", break: "Once a day, and after a break" }),
						slider("Break in minutes", "With New row set to after a break: a pause this long starts a new row.", "breakMinutes", 10, 480, "min"),
						text("First row text", "The change text of a new table.", "firstText"),
						text("Table date format", "Leave empty to keep the table's format.", "tableDateFormat"),
						text("Version property", "Kept the same as the table, if the note has it.", "versionProperty"),
						dropdown("Version numbers", "Follow the table, or count small steps: 1, 1.1, 1.2. A command makes a big step.", "versionStyle", { follow: "Follow the table", small: "Small steps" }),
						slider("Skip very small edits", "An edit of fewer characters gets no row. The date is still set. 0 records all.", "minChange", 0, 100, "characters", "Records all"),
							text("Extra columns", "Added to new tables. For example: Approved by", "extraColumns"),
							text("Only add tables in these folders", "Separate with commas. Empty: any folder.", "tableFolders"),
							toggle("Suggest past answers", "Offers what you typed before.", "suggestAnswers"),
							toggle("List changed notes in the daily note", "Only if today's daily note exists.", "dailyList"),
							text("Daily note heading", "The list goes under this heading.", "dailyHeading"),
							slider("Rows to keep", "0 keeps all. A number deletes the oldest rows when a new one is added.", "keepRows", 0, 50, "rows", "Keeps all"),
						toggle("Link dates to daily notes", "Dates in new rows become links.", "linkDates"),
						text("No table for these", "A note with one of these properties never gets a table added.", "specialProperties"),
								],
							},
						],
					},
					{
						type: "page",
						name: t("Column names"),
						desc: t("For tables in your own words."),
						displayValue: now("columns"),
						items: [
							{
								type: "group",
								items: [
						text("Date column", "Separate with commas. The first one is used for new tables.", "dateColumns"),
						text("Version column", "Separate with commas.", "versionColumns"),
						text("Change column", "Separate with commas.", "changeColumns"),
						text("Author column", "Separate with commas.", "authorColumns"),
						text("Also a change, with a version column", "Separate with commas.", "looseColumns"),
								],
							},
						],
					},
									{
					type: "page",
					name: t("Approval and review"),
					desc: t("For work instructions that a person must check."),
					displayValue: now("approval"),
					items: [
						{
							type: "group",
							items: [
								text("Steps", "In order, with commas. Each step gets its own command.", "steps"),
								text("Approved step", "Empty: the last step.", "approvedValue"),
								toggle("Back to draft after an edit", "A change to an approved note moves it back.", "backToDraft"),
								text("Step after an edit", "Empty: the first step.", "draftValue"),
								text("Steps that fall back", "Empty: the approved step only.", "resetSteps"),
								toggle("Give new notes the first step", "A note you edit with no status gets one. Follows the table folders.", "statusOnNew"),
								toggle("Add a history row for each step", "Records who moved the note and when.", "statusRow"),
								text("Step text", "The history row. {step} is the new step.", "statusText"),
								dropdown("Version on approval", "What Approve does to the version number.", "approvalVersion", { same: "Keep it", next: "Next number", major: "Big step" }),
								text("Who can approve", "Names with commas. Empty: anyone. This is a reminder, not a lock.", "approvers"),
								text("Status property", "Holds the step of a note.", "statusProperty"),
								text("Approval text", "The history row written by Approve.", "approveText"),
								toggle("Record who approved and when", "Turn off if only you use this vault. Approve then asks no name.", "approvalRecord"),
								text("Approved by property", "Empty: not written.", "approvedByProperty"),
								text("Approval date property", "Empty: not written.", "approvedDateProperty"),
								text("Approved by column", "Separate with commas.", "approverColumns"),
								text("Review text", "The history row written by Mark as reviewed.", "reviewText"),
								text("Reviewed property", "Holds the date of the last review.", "reviewedProperty"),
								text("Review time property", "A note can set its own time, such as 6 months.", "reviewEveryProperty"),
							],
						},
					],
				},
				{
					type: "page",
					name: t("Folders"),
						desc: t("Which notes are recorded. Template folders are always skipped."),
						displayValue: now("folders"),
						items: [
							{ type: "group", items: [toggle("Skip excluded files", "The files Obsidian hides in Files and links.", "skipExcluded")] },
							folders("Only these folders", "All folders.", "onlyFolders"), folders("Skip these folders", "No folders.", "ignoreFolders")],
					},
					{
						type: "page",
						name: t("Timing and review"),
						desc: t("When notes are recorded, and when they are old."),
						displayValue: now("timing"),
						items: [
							{
								type: "group",
								items: [
						dropdown("Record a note", "When you edit it, or each time you open it.", "when", { edit: "When I edit it", open: "When I open it" }),
						slider("Seconds to wait", "The pause after your last key before the note is updated.", "waitSeconds", 2, 60, "s"),
						text("Property to skip one note", "A note with this property set to false is left alone.", "optOutProperty"),
						slider("Review after days", "A note not changed for this many days shows in Show notes to review.", "reviewDays", 30, 730, "days"),
								],
							},
						],
					},
				],
			},
		];
	}
}
