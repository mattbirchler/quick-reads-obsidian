import { renderNoteTemplate } from "./frontmatter";
import {
	ApiHighlight,
	ArticleGroup,
	DEFAULT_HIGHLIGHT_TEMPLATE,
	QuickReadsSettings,
} from "./types";

export function sanitizeFilename(name: string): string {
	// Remove or replace characters that are invalid in filenames
	return name
		.replace(/[\\/:*?"<>|]/g, "-")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 200); // Limit length
}

export function generateFilename(articleGroup: ArticleGroup): string {
	const title = articleGroup.articleTitle || "Untitled";

	// Use the earliest highlight's date
	const earliestDate = articleGroup.highlights
		.map((h) => new Date(h.createdAt))
		.sort((a, b) => a.getTime() - b.getTime())[0];

	const dateStr = earliestDate
		? earliestDate.toISOString().split("T")[0]
		: new Date().toISOString().split("T")[0];

	const sanitizedTitle = sanitizeFilename(title);

	if (!sanitizedTitle || sanitizedTitle === "-") {
		return `${dateStr} article-${articleGroup.articleId}`;
	}

	return `${dateStr} ${sanitizedTitle}`;
}

export function renderTemplate(
	template: string,
	variables: Record<string, string>
): string {
	return template.replace(/\{\{(\w+)\}\}/g, (match: string, key: string) => {
		return key in variables ? variables[key] : match;
	});
}

function articleVariables(articleGroup: ArticleGroup): Record<string, string> {
	return {
		articleId: articleGroup.articleId,
		articleTitle: articleGroup.articleTitle,
		author: articleGroup.author,
		siteName: articleGroup.siteName,
		url: articleGroup.url || "",
	};
}

// What a highlight looks like in a note: the Markdown the API derived (which
// keeps the passage's links) when there is one, otherwise the plain text.
export function highlightBody(highlight: ApiHighlight): string {
	const markdown = (highlight.markdown ?? "").trim();
	return markdown || highlight.text.trim();
}

// Every line is quoted, so a passage that spans paragraphs stays one
// blockquote instead of spilling its later paragraphs out as body text.
export function generateHighlightBlock(highlight: ApiHighlight): string {
	return highlightBody(highlight)
		.split("\n")
		.map((line) => (line.trim() ? `> ${line}` : ">"))
		.join("\n");
}

export function highlightNote(highlight: ApiHighlight): string {
	return (highlight.note ?? "").trim();
}

// A note is written outside the quote. A line of it that starts with ">"
// would turn into a quote of its own (and be mistaken for a highlight), so
// that one character is escaped.
function noteForBody(note: string): string {
	return note
		.split("\n")
		.map((line) => line.replace(/^(\s*)>/, "$1\\>"))
		.join("\n");
}

// A template with no {{text}} would write highlights that cannot be
// recognized again, so it falls back to the default.
function usableHighlightTemplate(template: string | undefined): string {
	return template && template.includes("{{text}}")
		? template
		: DEFAULT_HIGHLIGHT_TEMPLATE;
}

/**
 * One highlight as it is written in a note: the quote, and the note under
 * it when there is one. `note` can be passed to render the highlight as it
 * looked with a different note.
 */
export function renderHighlight(
	highlight: ApiHighlight,
	template?: string,
	note: string = highlightNote(highlight)
): string {
	let lines = usableHighlightTemplate(template).split("\n");
	if (!note.trim()) {
		lines = lines.filter((line) => !line.includes("{{note}}"));
	}
	return renderTemplate(lines.join("\n"), {
		text: generateHighlightBlock(highlight),
		note: noteForBody(note.trim()),
	})
		.replace(/\n{3,}/g, "\n\n")
		.replace(/^\n+|\s+$/g, "");
}

export function generateNoteContent(
	articleGroup: ArticleGroup,
	settings: QuickReadsSettings
): string {
	const renderedHighlights = articleGroup.highlights
		.map((h) => renderHighlight(h, settings.highlightTemplate))
		.join("\n\n");

	const vars = {
		...articleVariables(articleGroup),
		highlights: renderedHighlights,
	};

	return renderNoteTemplate(settings.noteTemplate, vars) + "\n";
}

// Every quoted line in the note, plus every whole blockquote, so a highlight
// can be recognised whether it was written as one line or several.
export function extractHighlightTexts(content: string): Set<string> {
	const texts = new Set<string>();
	let block: string[] = [];
	const flush = () => {
		const joined = block.join("\n").trim();
		if (joined) {
			texts.add(joined);
		}
		block = [];
	};
	for (const line of content.split("\n")) {
		if (line.startsWith(">")) {
			const text = line.replace(/^>\s?/, "").trim();
			if (text) {
				texts.add(text);
			}
			block.push(text);
		} else {
			flush();
		}
	}
	flush();
	return texts;
}

export function filterDuplicateHighlights(
	existingContent: string,
	highlights: ApiHighlight[]
): ApiHighlight[] {
	const seen = extractHighlightTexts(existingContent);
	const result: ApiHighlight[] = [];
	for (const highlight of highlights) {
		// A note may hold the passage as plain text (written before links were
		// kept) or as Markdown, so either form counts as already there.
		const text = highlight.text.trim();
		const body = highlightBody(highlight)
			.split("\n")
			.map((line) => line.trim())
			.join("\n");
		if (!text || seen.has(text) || seen.has(body)) {
			continue;
		}
		seen.add(text);
		seen.add(body);
		result.push(highlight);
	}
	return result;
}

export function removeDuplicateHighlightBlocks(content: string): {
	content: string;
	removed: number;
} {
	const lines = content.split("\n");
	const seen = new Set<string>();
	const out: string[] = [];
	let removed = 0;
	let i = 0;

	while (i < lines.length) {
		if (!lines[i].startsWith(">")) {
			out.push(lines[i]);
			i++;
			continue;
		}

		const start = i;
		while (i < lines.length && lines[i].startsWith(">")) {
			i++;
		}
		const block = lines.slice(start, i);
		const text = block
			.map((line) => line.replace(/^>\s?/, ""))
			.join("\n")
			.trim();

		if (text && seen.has(text)) {
			removed++;
			// Drop the blank line that separated this block from prior content
			if (out.length > 0 && out[out.length - 1].trim() === "") {
				out.pop();
			}
		} else {
			if (text) {
				seen.add(text);
			}
			out.push(...block);
		}
	}

	return { content: out.join("\n"), removed };
}

export function appendHighlightsToNote(
	existingContent: string,
	newHighlights: ApiHighlight[],
	highlightTemplate?: string
): string {
	const highlightBlocks = newHighlights
		.map((h) => renderHighlight(h, highlightTemplate))
		.join("\n\n");

	let content = existingContent;
	if (!content.endsWith("\n")) {
		content += "\n";
	}

	content += "\n" + highlightBlocks + "\n";

	return content;
}

const isQuoteLine = (line: string | undefined) =>
	line !== undefined && line.startsWith(">");

// Where `block` sits in `lines` as a run of identical lines. A block that
// begins or ends with a quote line only counts when it covers the whole
// quote, not the start or end of a longer one.
function findBlock(lines: string[], block: string[]): number[] {
	const found: number[] = [];
	for (let i = 0; i + block.length <= lines.length; i++) {
		let same = true;
		for (let j = 0; j < block.length; j++) {
			if (lines[i + j].trimEnd() !== block[j].trimEnd()) {
				same = false;
				break;
			}
		}
		if (!same) {
			continue;
		}
		if (isQuoteLine(block[0]) && isQuoteLine(lines[i - 1])) {
			continue;
		}
		if (
			isQuoteLine(block[block.length - 1]) &&
			isQuoteLine(lines[i + block.length])
		) {
			continue;
		}
		found.push(i);
	}
	return found;
}

// True when the next thing after `index` is the end of the note, another
// quote or a heading: that is, nothing has been written under the block.
function nothingWrittenBelow(lines: string[], index: number): boolean {
	for (let i = index; i < lines.length; i++) {
		const line = lines[i].trim();
		if (line) {
			return line.startsWith(">") || /^#{1,6}\s/.test(line);
		}
	}
	return true;
}

export type NoteUpdateStatus =
	// The note in the vault was changed.
	| "updated"
	// The vault already shows this note. Nothing to write.
	| "current"
	// The highlight's block could not be identified for certain. Left alone.
	| "skipped";

/**
 * Bring the note under a highlight that is already in the vault up to date.
 *
 * `knownNote` is the note the plugin last wrote for this highlight, or
 * undefined when it never wrote one. The existing text is only touched when
 * the block is still exactly what the plugin wrote:
 *
 * - With a known note, the old rendering (quote plus that note) must appear
 *   exactly once. It is replaced by the new rendering.
 * - With no known note, the bare quote must appear exactly once with nothing
 *   written under it. The note is added below it.
 *
 * In every other case (the quote was edited, appears twice, has the user's
 * own text under it) the note is left as it is.
 */
export function updateHighlightNote(
	content: string,
	highlight: ApiHighlight,
	knownNote: string | undefined,
	highlightTemplate?: string
): { content: string; status: NoteUpdateStatus } {
	const note = highlightNote(highlight);
	const lines = content.split("\n");
	const newBlock = renderHighlight(highlight, highlightTemplate, note).split(
		"\n"
	);

	if ((knownNote ?? "") === note) {
		return { content, status: "current" };
	}

	const oldBlock = renderHighlight(
		highlight,
		highlightTemplate,
		knownNote ?? ""
	).split("\n");

	// Already there, say from another device that synced first.
	if (note && findBlock(lines, newBlock).length === 1) {
		return { content, status: "current" };
	}

	const matches = findBlock(lines, oldBlock);
	if (matches.length !== 1) {
		return { content, status: "skipped" };
	}
	const start = matches[0];
	const end = start + oldBlock.length;

	if (knownNote === undefined && !nothingWrittenBelow(lines, end)) {
		return { content, status: "skipped" };
	}

	lines.splice(start, oldBlock.length, ...newBlock);
	return { content: lines.join("\n"), status: "updated" };
}

export interface MergeResult {
	content: string;
	// Highlights that were not in the note and were added to it.
	added: ApiHighlight[];
	// Highlights whose note was added, changed or removed.
	updated: ApiHighlight[];
	// What is now known to be written under each highlight touched here:
	// the note text, or null when it has none.
	notes: Record<string, string | null>;
}

/**
 * Apply a batch of highlights for one article to its existing note: update
 * the notes of highlights already there, then append the ones that are new.
 * Highlights in `updateOnly` are never appended.
 */
export function mergeHighlightsIntoNote(
	existingContent: string,
	highlights: ApiHighlight[],
	options: {
		highlightTemplate?: string;
		knownNotes?: Record<string, string>;
		updateOnly?: Set<string>;
	} = {}
): MergeResult {
	const knownNotes = options.knownNotes ?? {};
	const updateOnly = options.updateOnly ?? new Set<string>();
	const result: MergeResult = {
		content: existingContent,
		added: [],
		updated: [],
		notes: {},
	};

	const fresh = new Set(
		filterDuplicateHighlights(
			existingContent,
			highlights.filter((h) => !updateOnly.has(h.id))
		).map((h) => h.id)
	);

	for (const highlight of highlights) {
		if (fresh.has(highlight.id)) {
			continue;
		}
		const known = Object.prototype.hasOwnProperty.call(
			knownNotes,
			highlight.id
		)
			? knownNotes[highlight.id]
			: undefined;
		const update = updateHighlightNote(
			result.content,
			highlight,
			known,
			options.highlightTemplate
		);
		if (update.status === "skipped") {
			continue;
		}
		result.content = update.content;
		result.notes[highlight.id] = highlightNote(highlight) || null;
		if (update.status === "updated") {
			result.updated.push(highlight);
		}
	}

	result.added = highlights.filter((h) => fresh.has(h.id));
	if (result.added.length > 0) {
		result.content = appendHighlightsToNote(
			result.content,
			result.added,
			options.highlightTemplate
		);
		for (const highlight of result.added) {
			result.notes[highlight.id] = highlightNote(highlight) || null;
		}
	}

	return result;
}
