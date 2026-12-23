import { DEFAULT_DAILY_HEADING, PendingDailyEntry } from "./daily-note-format";

export interface QuickReadsSettings {
	apiKey: string;
	highlightsFolder: string;
	syncOnStartup: boolean;
	autoSyncInterval: number; // minutes, 0 = disabled
	noteTemplate: string;
	// How one highlight is written inside {{highlights}}.
	highlightTemplate: string;
	// Add each new highlight to the daily note for the day it was made.
	dailyNoteEnabled: boolean;
	dailyNoteHeading: string;
	// Create that daily note when it does not exist yet.
	dailyNoteCreate: boolean;
}

export const DEFAULT_NOTE_TEMPLATE = `---
quickReadsArticleId: {{articleId}}
title: {{articleTitle}}
author: {{author}}
site: {{siteName}}
url: {{url}}
---
## Highlights

{{highlights}}`;

// {{text}} is the passage as a quote. A line that has {{note}} on it is left
// out when the highlight has no note.
export const DEFAULT_HIGHLIGHT_TEMPLATE = `{{text}}

**Note:** {{note}}`;

export const DEFAULT_SETTINGS: QuickReadsSettings = {
	apiKey: "",
	highlightsFolder: "quick reads",
	syncOnStartup: false,
	autoSyncInterval: 0,
	noteTemplate: DEFAULT_NOTE_TEMPLATE,
	highlightTemplate: DEFAULT_HIGHLIGHT_TEMPLATE,
	dailyNoteEnabled: false,
	dailyNoteHeading: DEFAULT_DAILY_HEADING,
	dailyNoteCreate: false,
};

export interface PluginData {
	settings: QuickReadsSettings;
	// Where the last sync got to: the newest `updatedAt` it saw. The next
	// sync only asks for what changed after it. Null means "fetch everything".
	highlightsCursor: string | null;
	// Highlights right at the cursor (id to updatedAt), so the small overlap
	// each sync re-reads is not processed twice.
	cursorSeen: Record<string, string>;
	lastSyncTime: string | null;
	// The note the plugin last wrote under each highlight that has one
	// (highlight id to note text). When a note is edited in Quick Reads this
	// is how the old one is recognized in the vault, so it is only replaced
	// if it is still exactly what the plugin wrote.
	highlightNotes: Record<string, string>;
	// Highlights still to be added to a daily note that does not exist yet.
	pendingDailyEntries: PendingDailyEntry[];
	// Versions before 1.2 kept the id of every synced highlight here. It is
	// used once, to move to the cursor without importing anything again,
	// and then removed.
	syncedHighlightIds?: string[];
}

export const DEFAULT_PLUGIN_DATA: PluginData = {
	settings: DEFAULT_SETTINGS,
	highlightsCursor: null,
	cursorSeen: {},
	lastSyncTime: null,
	highlightNotes: {},
	pendingDailyEntries: [],
};

export interface PaginatedHighlightsResponse {
	highlights: ApiHighlight[];
	total: number;
}

export interface ApiHighlight {
	id: string;
	articleId: string;
	articleTitle: string;
	siteName: string;
	author: string;
	url?: string;
	text: string;
	// The same passage as Markdown, links included. Null when the server could
	// not find the passage in the article, and absent from older servers.
	markdown?: string | null;
	// The reader's own note on the highlight. Null when there is none.
	note?: string | null;
	createdAt: string;
	// Moves when the highlight's note changes. Absent from older servers.
	updatedAt?: string;
}

export interface ArticleGroup {
	articleId: string;
	articleTitle: string;
	siteName: string;
	author: string;
	url?: string;
	highlights: ApiHighlight[];
}
