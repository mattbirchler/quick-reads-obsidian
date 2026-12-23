export interface QuickReadsSettings {
	apiKey: string;
	highlightsFolder: string;
	syncOnStartup: boolean;
	autoSyncInterval: number; // minutes, 0 = disabled
	noteTemplate: string;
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

export const DEFAULT_SETTINGS: QuickReadsSettings = {
	apiKey: "",
	highlightsFolder: "quick reads",
	syncOnStartup: false,
	autoSyncInterval: 0,
	noteTemplate: DEFAULT_NOTE_TEMPLATE,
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
