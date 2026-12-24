import {
	AbstractInputSuggest,
	App,
	PluginSettingTab,
	Setting,
	TFolder,
	debounce,
} from "obsidian";
import QuickReadsPlugin from "./main";
import { normalizeFolderPath } from "./paths";
import { DEFAULT_DAILY_HEADING } from "./daily-note-format";
import { DEFAULT_SETTINGS } from "./types";

class FolderSuggest extends AbstractInputSuggest<TFolder> {
	private onChoose: (path: string) => void;

	constructor(
		app: App,
		inputEl: HTMLInputElement,
		onChoose: (path: string) => void
	) {
		super(app, inputEl);
		this.onChoose = onChoose;
	}

	getSuggestions(query: string): TFolder[] {
		const folders = this.app.vault.getAllFolders();
		const lower = query.toLowerCase();
		return folders
			.filter((f) => f.path.toLowerCase().includes(lower))
			.sort((a, b) => a.path.localeCompare(b.path));
	}

	renderSuggestion(folder: TFolder, el: HTMLElement): void {
		el.setText(folder.path || "/");
	}

	// Overriding this skips the base class's own selection handling, so the
	// save has to happen here rather than through onSelect().
	selectSuggestion(folder: TFolder): void {
		this.setValue(folder.path);
		this.onChoose(folder.path);
		this.close();
	}
}

export class QuickReadsSettingTab extends PluginSettingTab {
	plugin: QuickReadsPlugin;

	constructor(app: App, plugin: QuickReadsPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl).setName("Sync").setHeading();

		new Setting(containerEl)
			.setName("API key")
			.setDesc(
				createFragment((fragment) => {
					fragment.appendText("Your Quick Reads API key. Get it from ");
					fragment.createEl("a", {
						text: "quickreads.app/app/settings/developer",
						href: "https://quickreads.app/app/settings/developer",
					});
					fragment.appendText(".");
				})
			)
			.addText((text) =>
				text
					.setPlaceholder("Enter your API key")
					.setValue(this.plugin.settings.apiKey)
					.onChange(async (value) => {
						this.plugin.settings.apiKey = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Highlights folder")
			.setDesc("Folder where highlight notes will be created")
			.addSearch((search) => {
				const saveFolder = async (value: string) => {
					this.plugin.settings.highlightsFolder =
						normalizeFolderPath(value) ||
						DEFAULT_SETTINGS.highlightsFolder;
					await this.plugin.saveSettings();
				};
				// Typing is debounced so a background sync can't fire
				// mid-keystroke and create a folder from a partial name.
				const saveTypedFolder = debounce(
					(value: string) => void saveFolder(value),
					600,
					true
				);
				new FolderSuggest(this.app, search.inputEl, (path) => {
					saveTypedFolder.cancel();
					void saveFolder(path);
				});
				search
					.setPlaceholder("Quick Reads")
					.setValue(this.plugin.settings.highlightsFolder)
					.onChange((value) => {
						saveTypedFolder(value);
					});
			});

		new Setting(containerEl)
			.setName("Sync on startup")
			.setDesc("Automatically sync highlights when Obsidian starts")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.syncOnStartup)
					.onChange(async (value) => {
						this.plugin.settings.syncOnStartup = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Auto-sync interval")
			.setDesc(
				"Minutes between automatic syncs (0 to disable auto-sync)"
			)
			.addText((text) =>
				text
					.setPlaceholder("0")
					.setValue(String(this.plugin.settings.autoSyncInterval))
					.onChange(async (value) => {
						const num = parseInt(value, 10);
						this.plugin.settings.autoSyncInterval = isNaN(num)
							? 0
							: Math.max(0, num);
						await this.plugin.saveSettings();
						this.plugin.resetAutoSync();
					})
			);

		// Template settings
		const noteTemplateSetting = new Setting(containerEl)
			.setName("Note template")
			.setDesc(
				"Customize the format of generated notes. " +
					"Supported tags: {{articleId}}, {{articleTitle}}, {{author}}, " +
					"{{siteName}}, {{url}}, {{highlights}}."
			);
		const noteTextarea = noteTemplateSetting.controlEl.createEl("textarea");
		noteTextarea.value = this.plugin.settings.noteTemplate;
		noteTextarea.rows = 10;
		noteTextarea.cols = 40;
		noteTextarea.addEventListener("change", () => {
			this.plugin.settings.noteTemplate = noteTextarea.value;
			void this.plugin.saveSettings();
		});

		const highlightTemplateSetting = new Setting(containerEl)
			.setName("Highlight template")
			.setDesc(
				"How each highlight is written inside {{highlights}}. " +
					"Supported tags: {{text}} (the passage, as a quote) and " +
					"{{note}} (your note on it). A line with {{note}} is left " +
					"out when a highlight has no note. Must include {{text}}."
			);
		const highlightTextarea =
			highlightTemplateSetting.controlEl.createEl("textarea");
		highlightTextarea.value = this.plugin.settings.highlightTemplate;
		highlightTextarea.rows = 4;
		highlightTextarea.cols = 40;
		highlightTextarea.addEventListener("change", () => {
			this.plugin.settings.highlightTemplate = highlightTextarea.value;
			void this.plugin.saveSettings();
		});

		new Setting(containerEl).setName("Daily note").setHeading();

		new Setting(containerEl)
			.setName("Add highlights to daily note")
			.setDesc(
				"Each sync adds your new highlights to the daily note for the " +
					"day you made them, with a link to the article note. Uses " +
					"the folder and date format from your Daily notes or " +
					"Periodic Notes settings."
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.dailyNoteEnabled)
					.onChange(async (value) => {
						this.plugin.settings.dailyNoteEnabled = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Daily note heading")
			.setDesc(
				"Highlights go under this heading. It is added to the note " +
					"if it is not there yet."
			)
			.addText((text) =>
				text
					.setPlaceholder(DEFAULT_DAILY_HEADING)
					.setValue(this.plugin.settings.dailyNoteHeading)
					.onChange(async (value) => {
						this.plugin.settings.dailyNoteHeading =
							value.trim() || DEFAULT_DAILY_HEADING;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Create daily note if missing")
			.setDesc(
				"When this is off, highlights wait and are added on the " +
					"next sync after the daily note exists."
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.dailyNoteCreate)
					.onChange(async (value) => {
						this.plugin.settings.dailyNoteCreate = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl).setName("Actions").setHeading();

		// Manual sync button
		new Setting(containerEl)
			.setName("Sync now")
			.setDesc("Manually sync highlights from Quick Reads")
			.addButton((button) =>
				button.setButtonText("Sync").onClick(async () => {
					await this.plugin.syncHighlights();
				})
			);

		// Display last sync time and reset button
		const lastSync = this.plugin.pluginData.lastSyncTime;
		new Setting(containerEl)
			.setName("Reset sync")
			.setDesc(
				lastSync
					? `Last synced: ${new Date(lastSync).toLocaleString()}`
					: "Never synced"
			)
			.addButton((button) =>
				button
					.setButtonText("Reset")
					.setWarning()
					.onClick(async () => {
						this.plugin.pluginData.highlightsCursor = null;
						this.plugin.pluginData.cursorSeen = {};
						delete this.plugin.pluginData.syncedHighlightIds;
						this.plugin.pluginData.lastSyncTime = null;
						await this.plugin.savePluginData();
						this.display(); // Refresh the settings view
					})
			);
	}
}
