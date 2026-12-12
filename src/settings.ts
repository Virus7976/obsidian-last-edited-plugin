import { PluginSettingTab, type App, type SettingDefinition, type SettingDefinitionItem } from "obsidian";
import type LastEditedPlugin from "./main";
import { list, type Settings } from "./core";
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
		await this.plugin.saveData(this.plugin.settings);
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const toggle = (name: string, desc: string, key: keyof Settings): SettingDefinition => ({ name: t(name), desc: t(desc), control: { type: "toggle", key } });
		const text = (name: string, desc: string, key: keyof Settings): SettingDefinition => ({ name: t(name), desc: t(desc), control: { type: "text", key } });
		const slider = (name: string, desc: string, key: keyof Settings, min: number, max: number): SettingDefinition => ({ name: t(name), desc: t(desc), control: { type: "slider", key, min, max, step: 1 } });
		const dropdown = (name: string, desc: string, key: keyof Settings, options: Record<string, string>): SettingDefinition => ({
			name: t(name),
			desc: t(desc),
			control: { type: "dropdown", key, options: Object.fromEntries(Object.entries(options).map(([k, v]) => [k, t(v)])) },
		});
		const other = this.plugin.otherProperties().join(", ");

		const folders = (heading: string, empty: string, key: "ignoreFolders" | "onlyFolders") => {
			const all = list(this.plugin.settings[key]);
			const save = (next: string[]) => void this.setControlValue(key, next.join(", ")).then(() => this.update());
			return {
				type: "list" as const,
				heading: t(heading),
				emptyState: t(empty),
				items: all.map((f) => ({ name: f })),
				onDelete: (i: number) => save(all.filter((_, j) => j !== i)),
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
					text("Change text", "Put in the change column. {sections} becomes the headings you edited.", "changeText"),
					dropdown("Ask what you are changing", "At the first edit of a note each day. The bar never takes your cursor.", "askChange", { bar: "A bar over the note", popup: "A popup", off: "Do not ask" }),
					text("Your name", "Put in an author column.", "author"),
				],
			},
			{
				type: "group",
				items: [
					{
						type: "page",
						name: t("Date property"),
						desc: t("Its name and date format."),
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
						items: [
							{
								type: "group",
								items: [
						toggle("Give every note a table", "A note you edit that has no history table gets one, at the end or under an empty history heading.", "addTable"),
						text("Table headings", "A table under one of these headings, or with date, version and change columns.", "headings"),
						dropdown("New row", "How often a note gets a row.", "newRow", { day: "Once a day", break: "Once a day, and after a break" }),
						slider("Break in minutes", "Used with: after a break.", "breakMinutes", 10, 480),
						text("First row text", "The change text of a new table.", "firstText"),
						text("Table date format", "Leave empty to keep the table's format.", "tableDateFormat"),
						text("Version property", "Kept the same as the table, if the note has it.", "versionProperty"),
						dropdown("Version numbers", "Follow the table, or count small steps: 1, 1.1, 1.2. A command makes a big step.", "versionStyle", { follow: "Follow the table", small: "Small steps" }),
						slider("Rows to keep", "0 keeps all. A number deletes the oldest rows when a new one is added.", "keepRows", 0, 50),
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
						name: t("Folders"),
						desc: t("Which notes are recorded. Template folders are always skipped."),
						items: [
							{ type: "group", items: [toggle("Skip excluded files", "The files Obsidian hides in Files and links.", "skipExcluded")] },
							folders("Only these folders", "All folders.", "onlyFolders"), folders("Skip these folders", "No folders.", "ignoreFolders")],
					},
					{
						type: "page",
						name: t("Timing and review"),
						desc: t("When notes are recorded, and when they are old."),
						items: [
							{
								type: "group",
								items: [
						dropdown("Record a note", "When you edit it, or each time you open it.", "when", { edit: "When I edit it", open: "When I open it" }),
						slider("Seconds to wait", "The pause after your last key before the note is updated.", "waitSeconds", 2, 60),
						text("Property to skip one note", "A note with this property set to false is left alone.", "optOutProperty"),
						slider("Review after days", "Used by the command that shows notes to review.", "reviewDays", 30, 730),
								],
							},
						],
					},
				],
			},
		];
	}
}
