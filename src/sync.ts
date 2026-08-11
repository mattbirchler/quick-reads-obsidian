import { App, Notice, TFile, TFolder } from "obsidian";
import { QuickReadsApi } from "./api";
import {
	generateFilename,
	generateNoteContent,
	appendHighlightsToNote,
	filterDuplicateHighlights,
	removeDuplicateHighlightBlocks,
} from "./note-generator";
import { matchFolderPathIgnoreCase, normalizeFolderPath } from "./paths";
import {
	ApiHighlight,
	ArticleGroup,
	PluginData,
	QuickReadsSettings,
} from "./types";

export class SyncService {
	private app: App;
	private api: QuickReadsApi;
	private settings: QuickReadsSettings;
	private pluginData: PluginData;
	private savePluginData: () => Promise<void>;

	constructor(
		app: App,
		api: QuickReadsApi,
		settings: QuickReadsSettings,
		pluginData: PluginData,
		savePluginData: () => Promise<void>
	) {
		this.app = app;
		this.api = api;
		this.settings = settings;
		this.pluginData = pluginData;
		this.savePluginData = savePluginData;
	}

	updateSettings(settings: QuickReadsSettings) {
		this.settings = settings;
	}

	updatePluginData(pluginData: PluginData) {
		this.pluginData = pluginData;
	}

	async sync(
		options: { silent?: boolean } = {}
	): Promise<{ synced: number; errors: number }> {
		const silent = options.silent ?? false;

		if (!this.settings.apiKey) {
			if (!silent) {
				new Notice(
					"Please configure your quick reads API key in settings"
				);
			}
			return { synced: 0, errors: 0 };
		}

		if (!silent) {
			new Notice("Syncing highlights from quick reads...");
		}

		try {
			// Fetch all highlights from API
			const allHighlights = await this.api.fetchAllHighlights();

			// Filter out already synced highlights (Set lookup keeps this
			// fast for large libraries)
			const syncedIds = new Set(this.pluginData.syncedHighlightIds);
			const newHighlights = allHighlights.filter(
				(h) => !syncedIds.has(h.id)
			);

			if (newHighlights.length === 0) {
				if (!silent) {
					new Notice("No new highlights to sync");
				}
				this.pluginData.lastSyncTime = new Date().toISOString();
				await this.savePluginData();
				return { synced: 0, errors: 0 };
			}

			// Group highlights by article
			const articleMap = this.groupHighlightsByArticle(newHighlights);

			// Ensure folder exists, and use whatever casing the vault has
			const folderPath = await this.ensureFolder(
				this.settings.highlightsFolder
			);

			// Process each article
			let syncedCount = 0;
			let errorCount = 0;

			for (const articleGroup of articleMap.values()) {
				try {
					await this.processArticle(articleGroup, folderPath);
					// Mark highlights as synced
					for (const h of articleGroup.highlights) {
						this.pluginData.syncedHighlightIds.push(h.id);
					}
					// Persist after each article so an interrupted sync
					// doesn't re-append these highlights next time
					await this.savePluginData();
					syncedCount += articleGroup.highlights.length;
				} catch (error) {
					console.error(
						`Error processing article ${articleGroup.articleId}:`,
						error
					);
					errorCount++;
				}
			}

			// Update last sync time and save
			this.pluginData.lastSyncTime = new Date().toISOString();
			await this.savePluginData();

			// Silent (background) syncs only notify when something happened
			if (errorCount > 0) {
				new Notice(
					`Synced ${syncedCount} highlights with ${errorCount} errors`
				);
			} else if (!silent || syncedCount > 0) {
				new Notice(`Successfully synced ${syncedCount} highlights`);
			}

			return { synced: syncedCount, errors: errorCount };
		} catch (error) {
			console.error("Sync failed:", error);
			new Notice(
				`Sync failed: ${error instanceof Error ? error.message : "Unknown error"}`
			);
			return { synced: 0, errors: 1 };
		}
	}

	private groupHighlightsByArticle(
		highlights: ApiHighlight[]
	): Map<string, ArticleGroup> {
		const map = new Map<string, ArticleGroup>();

		for (const highlight of highlights) {
			const articleId = highlight.articleId;
			if (!map.has(articleId)) {
				map.set(articleId, {
					articleId: highlight.articleId,
					articleTitle: highlight.articleTitle,
					siteName: highlight.siteName,
					author: highlight.author,
					url: highlight.url,
					highlights: [],
				});
			}
			map.get(articleId)!.highlights.push(highlight);
		}

		// Sort highlights within each article by creation date
		for (const articleGroup of map.values()) {
			articleGroup.highlights.sort(
				(a, b) =>
					new Date(a.createdAt).getTime() -
					new Date(b.createdAt).getTime()
			);
		}

		return map;
	}

	async removeDuplicatesFromNotes(): Promise<{
		notesChanged: number;
		duplicatesRemoved: number;
	}> {
		const folderPath = this.resolveExistingFolder(
			this.settings.highlightsFolder
		);
		const folder = folderPath
			? this.app.vault.getAbstractFileByPath(folderPath)
			: null;
		if (!(folder instanceof TFolder)) {
			new Notice(
				`Highlights folder "${this.settings.highlightsFolder}" not found`
			);
			return { notesChanged: 0, duplicatesRemoved: 0 };
		}

		let notesChanged = 0;
		let duplicatesRemoved = 0;

		for (const child of folder.children) {
			if (!(child instanceof TFile) || child.extension !== "md") {
				continue;
			}
			const content = await this.app.vault.read(child);
			const result = removeDuplicateHighlightBlocks(content);
			if (result.removed > 0 && result.content !== content) {
				await this.app.vault.modify(child, result.content);
				notesChanged++;
				duplicatesRemoved += result.removed;
			}
		}

		return { notesChanged, duplicatesRemoved };
	}

	/**
	 * Find the folder the settings point at, ignoring case so a configured
	 * "quick reads" resolves to an existing "Quick Reads". Returns the path
	 * with the casing the vault actually uses, or null if there is no match.
	 */
	private resolveExistingFolder(folderPath: string): string | null {
		const existingPaths = this.app.vault
			.getAllFolders()
			.map((folder) => folder.path);
		return matchFolderPathIgnoreCase(existingPaths, folderPath);
	}

	/**
	 * Make sure the highlights folder exists and return the path to write to,
	 * using the vault's real casing for it.
	 */
	private async ensureFolder(folderPath: string): Promise<string> {
		const normalized = normalizeFolderPath(folderPath);
		if (!normalized) {
			throw new Error("No highlights folder is configured");
		}

		const existingPath = this.resolveExistingFolder(normalized);
		if (existingPath) {
			return existingPath;
		}

		const conflicting = this.app.vault.getAbstractFileByPath(normalized);
		if (conflicting && !(conflicting instanceof TFolder)) {
			throw new Error(`${normalized} exists but is not a folder`);
		}

		try {
			await this.app.vault.createFolder(normalized);
		} catch (error) {
			// Another sync (or the filesystem, on a case-insensitive volume)
			// may have created it in the meantime. Only rethrow if it really
			// isn't there.
			const nowExists = this.resolveExistingFolder(normalized);
			if (!nowExists) {
				throw error;
			}
			return nowExists;
		}

		return this.resolveExistingFolder(normalized) ?? normalized;
	}

	private async processArticle(
		articleGroup: ArticleGroup,
		folderPath: string
	): Promise<void> {
		const filename = generateFilename(articleGroup);
		const filePath = `${folderPath}/${filename}.md`;

		const existingFile = this.app.vault.getAbstractFileByPath(filePath);

		if (existingFile instanceof TFile) {
			// Append to existing note, skipping highlights already present
			const existingContent = await this.app.vault.read(existingFile);
			const newHighlights = filterDuplicateHighlights(
				existingContent,
				articleGroup.highlights
			);
			if (newHighlights.length > 0) {
				const updatedContent = appendHighlightsToNote(
					existingContent,
					newHighlights
				);
				await this.app.vault.modify(existingFile, updatedContent);
			}
		} else {
			// Create new note, deduping within the batch
			const dedupedGroup = {
				...articleGroup,
				highlights: filterDuplicateHighlights(
					"",
					articleGroup.highlights
				),
			};
			const content = generateNoteContent(dedupedGroup, this.settings);
			await this.app.vault.create(filePath, content);
		}
	}
}
