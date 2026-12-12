import { PluginSettingTab, type App, type SettingDefinition, type SettingDefinitionItem } from "obsidian";
import type LastEditedPlugin from "./main";
import type { Settings } from "./core";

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
		const toggle = (name: string, desc: string, key: keyof Settings): SettingDefinition => ({ name, desc, control: { type: "toggle", key } });
		const text = (name: string, desc: string, key: keyof Settings): SettingDefinition => ({ name, desc, control: { type: "text", key } });
		const slider = (name: string, desc: string, key: keyof Settings, min: number, max: number): SettingDefinition => ({ name, desc, control: { type: "slider", key, min, max, step: 1 } });
		const dropdown = (name: string, desc: string, key: keyof Settings, options: Record<string, string>): SettingDefinition => ({ name, desc, control: { type: "dropdown", key, options } });
		const other = this.plugin.otherProperties().join(", ");

		return [
			{
				type: "group",
				heading: "When",
				items: [
					dropdown("Record a note", "When you edit it, or each time you open it.", "when", { edit: "When I edit it", open: "When I open it" }),
					slider("Seconds to wait", "The pause after your last key before the note is updated.", "waitSeconds", 2, 60),
					text("Folders to skip", "Separate with commas.", "ignoreFolders"),
					text("Property to skip one note", "A note with this property set to false is left alone.", "optOutProperty"),
				],
			},
			{
				type: "group",
				heading: "Last edited property",
				items: [
					toggle("Set the date", other ? `Another plugin writes: ${other}. This plugin leaves that to it. Turn the other one off to let this plugin write it.` : "Writes the date in the note's properties.", "stamp"),
					text("Property name", "Leave empty to use the one the note already has.", "property"),
					text("Names to look for", "Used when the name above is empty. First match wins.", "knownProperties"),
					toggle("Add it when missing", "Notes without the property get one.", "addMissing"),
					text("Name for a new property", "Used when a property is added.", "newProperty"),
					text("Date format", "Leave empty to keep the note's format.", "propertyFormat"),
				],
			},
			{
				type: "group",
				heading: "History table",
				items: [
					toggle("Add history rows", "In notes that have a history table.", "table"),
					toggle("Give every note a table", "A note you edit that has no history table gets one at the end.", "addTable"),
					text("Table headings", "A table under one of these headings, or with date, version and change columns.", "headings"),
					dropdown("New row", "How often a note gets a row.", "newRow", { day: "Once a day", break: "Once a day, and after a break" }),
					slider("Break in minutes", "Used with: after a break.", "breakMinutes", 10, 480),
					text("Change text", "Put in the change column. {sections} becomes the headings you edited.", "changeText"),
					text("First row text", "The change text of a new table.", "firstText"),
					text("Your name", "Put in an author column.", "author"),
					dropdown("Row order", "Where the newest row goes. Automatic follows the table. To reorder old rows, use the sort commands.", "order", { auto: "Automatic", top: "Newest at the top", bottom: "Newest at the bottom" }),
					text("Table date format", "Leave empty to keep the table's format.", "tableDateFormat"),
					text("Version property", "Kept the same as the table, if the note has it.", "versionProperty"),
					text("No table for these", "A note with one of these properties never gets a table added.", "specialProperties"),
				],
			},
			{
				type: "group",
				heading: "Column names",
				items: [
					text("Date column", "Separate with commas. The first one is used for new tables.", "dateColumns"),
					text("Version column", "Separate with commas.", "versionColumns"),
					text("Change column", "Separate with commas.", "changeColumns"),
					text("Author column", "Separate with commas.", "authorColumns"),
				],
			},
		];
	}
}
