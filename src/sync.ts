import { App, Notice, TFile, TFolder } from "obsidian";
import { CursorTooOldError, QuickReadsApi } from "./api";
import {
	generateFilename,
	generateNoteContent,
	appendHighlightsToNote,
	filterDuplicateHighlights,
	removeDuplicateHighlightBlocks,
} from "./note-generator";
import { matchFolderPathIgnoreCase, normalizeFolderPath } from "./paths";
import {
	cursorWithOverlap,
	dropAlreadySeen,
	nextCursorState,
} from "./sync-state";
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
			const { highlights: fetched, full } = await this.fetchChanges();

			// Moving up from a version that kept a list of synced ids: this
			// one full fetch is filtered by that list, exactly as before, so
			// nothing already in the vault is imported again.
			const legacyIds = new Set(this.pluginData.syncedHighlightIds ?? []);
			const migrating = full && legacyIds.size > 0;

			const toProcess = full
				? fetched.filter((h) => !legacyIds.has(h.id))
				: dropAlreadySeen(fetched, this.pluginData.cursorSeen);

			let syncedCount = 0;
			let errorCount = 0;
			const failedIds = new Set<string>();

			if (toProcess.length > 0) {
				const articleMap = this.groupHighlightsByArticle(toProcess);

				// Ensure folder exists, and use whatever casing the vault has
				const folderPath = await this.ensureFolder(
					this.settings.highlightsFolder
				);
				const notesByArticle = this.findArticleNotes(folderPath);

				for (const articleGroup of articleMap.values()) {
					try {
						syncedCount += await this.processArticle(
							articleGroup,
							folderPath,
							notesByArticle.get(articleGroup.articleId) ?? null
						);
						if (migrating) {
							// Keep the old list current until the move to the
							// cursor is complete, so an interrupted sync
							// picks up where it stopped.
							this.pluginData.syncedHighlightIds?.push(
								...articleGroup.highlights.map((h) => h.id)
							);
							await this.savePluginData();
						}
					} catch (error) {
						console.error(
							`Error processing article ${articleGroup.articleId}:`,
							error
						);
						errorCount++;
						for (const h of articleGroup.highlights) {
							failedIds.add(h.id);
						}
					}
				}
			}

			// Store where this sync got to. While migrating, only once every
			// article went through: until then the id list stays in charge.
			if (!(migrating && errorCount > 0)) {
				const next = nextCursorState(
					{
						cursor: this.pluginData.highlightsCursor,
						seen: this.pluginData.cursorSeen,
					},
					fetched,
					failedIds
				);
				this.pluginData.highlightsCursor = next.cursor;
				this.pluginData.cursorSeen = next.seen;
				if (errorCount === 0) {
					delete this.pluginData.syncedHighlightIds;
				}
			}

			this.pluginData.lastSyncTime = new Date().toISOString();
			await this.savePluginData();

			// Silent (background) syncs only notify when something happened
			if (errorCount > 0) {
				new Notice(
					`Synced ${syncedCount} highlights with ${errorCount} errors`
				);
			} else if (syncedCount > 0) {
				new Notice(
					`Synced ${syncedCount} highlight${syncedCount === 1 ? "" : "s"}`
				);
			} else if (!silent) {
				new Notice("No new highlights to sync");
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

	/**
	 * What changed since the last sync. Without a cursor, or when the API
	 * says the cursor is too old to trust, that is everything.
	 */
	private async fetchChanges(): Promise<{
		highlights: ApiHighlight[];
		full: boolean;
	}> {
		const cursor = this.pluginData.highlightsCursor;
		if (cursor) {
			try {
				const highlights = await this.api.fetchHighlightsUpdatedSince(
					cursorWithOverlap(cursor)
				);
				return { highlights, full: false };
			} catch (error) {
				if (!(error instanceof CursorTooOldError)) {
					throw error;
				}
			}
		}
		return { highlights: await this.api.fetchAllHighlights(), full: true };
	}

	/**
	 * The note each article already has, found by the article id in its
	 * properties. A sync only brings the highlights that are new, so the
	 * date in the filename cannot be worked out again from them; the id is
	 * what ties a note to its article, wherever the note has been moved.
	 */
	private findArticleNotes(folderPath: string): Map<string, TFile> {
		const notes = new Map<string, TFile>();
		const prefix = `${folderPath}/`;
		for (const file of this.app.vault.getMarkdownFiles()) {
			const frontmatter = this.app.metadataCache.getFileCache(file)
				?.frontmatter as Record<string, unknown> | undefined;
			const raw = frontmatter?.quickReadsArticleId;
			if (typeof raw !== "string" && typeof raw !== "number") {
				continue;
			}
			const articleId = String(raw);
			const current = notes.get(articleId);
			// Prefer a note in the highlights folder over a copy elsewhere.
			if (
				!current ||
				(file.path.startsWith(prefix) &&
					!current.path.startsWith(prefix))
			) {
				notes.set(articleId, file);
			}
		}
		return notes;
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

	/** Returns how many highlights were written. */
	private async processArticle(
		articleGroup: ArticleGroup,
		folderPath: string,
		knownNote: TFile | null
	): Promise<number> {
		const filename = generateFilename(articleGroup);
		const filePath = `${folderPath}/${filename}.md`;

		const existingFile =
			knownNote ?? this.app.vault.getAbstractFileByPath(filePath);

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
			return newHighlights.length;
		}

		// Create new note, deduping within the batch
		const dedupedGroup = {
			...articleGroup,
			highlights: filterDuplicateHighlights("", articleGroup.highlights),
		};
		const content = generateNoteContent(dedupedGroup, this.settings);
		await this.app.vault.create(filePath, content);
		return dedupedGroup.highlights.length;
	}
}
