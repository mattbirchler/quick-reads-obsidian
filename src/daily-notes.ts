/**
 * Finding and writing the user's daily notes, using their own settings:
 * the core Daily notes plugin, or Periodic Notes when that is what they use.
 */
import { App, TFile, moment, normalizePath } from "obsidian";
import {
	PendingDailyEntry,
	addEntriesToDailyNote,
	dailyEntryLine,
	fillDailyTemplate,
	linkAlias,
} from "./daily-note-format";

const DEFAULT_DATE_FORMAT = "YYYY-MM-DD";

export interface DailyNoteConfig {
	folder: string;
	format: string;
	template: string;
}

interface PeriodicConfig {
	enabled?: boolean;
	format?: string;
	folder?: string;
	template?: string;
	templatePath?: string;
}

function fromPeriodic(config: PeriodicConfig | undefined): DailyNoteConfig | null {
	if (!config?.enabled) {
		return null;
	}
	return {
		folder: config.folder?.trim() ?? "",
		format: config.format?.trim() || DEFAULT_DATE_FORMAT,
		template: (config.template ?? config.templatePath ?? "").trim(),
	};
}

// These plugin registries are not part of Obsidian's public types.
interface AppInternals {
	plugins?: {
		getPlugin?: (id: string) => { settings?: unknown } | null | undefined;
	};
	internalPlugins?: {
		getPluginById?: (id: string) =>
			| {
					enabled?: boolean;
					instance?: { options?: PeriodicConfig };
			  }
			| null
			| undefined;
	};
}

/**
 * The user's daily note settings, or null when they have daily notes
 * turned off everywhere.
 */
export function getDailyNoteConfig(app: App): DailyNoteConfig | null {
	const internals = app as unknown as AppInternals;

	// Periodic Notes takes over daily notes when its own are turned on.
	let periodic: unknown = internals.plugins?.getPlugin?.("periodic-notes")
		?.settings;
	// Periodic Notes 1.x keeps its settings in a store.
	const store = periodic as { subscribe?: (fn: (v: unknown) => void) => unknown };
	if (typeof store?.subscribe === "function") {
		let value: unknown;
		const unsubscribe = store.subscribe((v) => (value = v));
		if (typeof unsubscribe === "function") {
			(unsubscribe as () => void)();
		}
		periodic = value;
	}
	const settings = periodic as
		| {
				daily?: PeriodicConfig;
				activeCalendarSet?: string;
				calendarSets?: { id?: string; day?: PeriodicConfig }[];
		  }
		| undefined;
	if (settings) {
		const sets = settings.calendarSets;
		const active = Array.isArray(sets)
			? (sets.find((set) => set.id === settings.activeCalendarSet) ?? sets[0])
			: undefined;
		const config = fromPeriodic(settings.daily) ?? fromPeriodic(active?.day);
		if (config) {
			return config;
		}
	}

	const core = internals.internalPlugins?.getPluginById?.("daily-notes");
	if (core?.enabled) {
		const options = core.instance?.options ?? {};
		return {
			folder: options.folder?.trim() ?? "",
			format: options.format?.trim() || DEFAULT_DATE_FORMAT,
			template: options.template?.trim() ?? "",
		};
	}
	return null;
}

// The daily note for the day a highlight was made, in the user's own
// time zone.
export function dailyNotePath(config: DailyNoteConfig, isoDate: string): string {
	const name = moment(isoDate).format(config.format);
	return normalizePath(`${config.folder}/${name}.md`);
}

export function isToday(isoDate: string): boolean {
	return moment(isoDate).isSame(moment(), "day");
}

async function ensureParentFolder(app: App, path: string): Promise<void> {
	const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
	if (parent && !app.vault.getAbstractFileByPath(parent)) {
		try {
			await app.vault.createFolder(parent);
		} catch (error) {
			if (!(await app.vault.adapter.exists(parent))) {
				throw error;
			}
		}
	}
}

async function newDailyNoteContent(
	app: App,
	config: DailyNoteConfig,
	path: string,
	isoDate: string
): Promise<string> {
	if (!config.template) {
		return "";
	}
	const templatePath = normalizePath(
		config.template.endsWith(".md") ? config.template : `${config.template}.md`
	);
	const templateFile = app.vault.getAbstractFileByPath(templatePath);
	if (!(templateFile instanceof TFile)) {
		return "";
	}
	const date = moment(isoDate);
	const title = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");
	return fillDailyTemplate(
		await app.vault.cachedRead(templateFile),
		title,
		(pattern) => date.format(pattern),
		config.format
	);
}

/**
 * Add waiting highlights to their daily notes. Returns the entries that
 * still have to wait, because their daily note does not exist and may not
 * be created, or could not be written.
 */
export async function writeDailyEntries(
	app: App,
	config: DailyNoteConfig,
	entries: PendingDailyEntry[],
	options: { heading: string; createIfMissing: boolean }
): Promise<PendingDailyEntry[]> {
	const byNote = new Map<string, PendingDailyEntry[]>();
	for (const entry of entries) {
		const path = dailyNotePath(config, entry.createdAt);
		byNote.set(path, [...(byNote.get(path) ?? []), entry]);
	}

	const waiting: PendingDailyEntry[] = [];
	for (const [path, group] of byNote) {
		try {
			let file = app.vault.getAbstractFileByPath(path);
			if (!file) {
				if (!options.createIfMissing) {
					waiting.push(...group);
					continue;
				}
				await ensureParentFolder(app, path);
				file = await app.vault.create(
					path,
					await newDailyNoteContent(app, config, path, group[0].createdAt)
				);
			}
			if (!(file instanceof TFile)) {
				throw new Error(`${path} is not a note`);
			}

			group.sort(
				(a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
			);
			const lines = group.map((entry) => {
				const target = app.vault.getAbstractFileByPath(entry.notePath);
				const alias = linkAlias(entry.articleTitle);
				const link =
					target instanceof TFile
						? app.fileManager.generateMarkdownLink(target, path, "", alias)
						: alias;
				return { text: entry.text, line: dailyEntryLine(entry.text, link) };
			});

			// process() reads and writes in one step, so text typed into the
			// daily note while this runs is not lost.
			await app.vault.process(file, (content) =>
				addEntriesToDailyNote(content, options.heading, lines).content
			);
		} catch (error) {
			console.error(`Could not add highlights to ${path}:`, error);
			waiting.push(...group);
		}
	}
	return waiting;
}
