/**
 * The text side of adding highlights to a daily note. Pure functions, no
 * Obsidian: dates arrive already formatted.
 */

export const DEFAULT_DAILY_HEADING = "Quick Reads highlights";

// A highlight waiting to be added to the daily note for the day it was
// made. It waits when that note does not exist yet.
export interface PendingDailyEntry {
	id: string;
	createdAt: string;
	text: string;
	articleId: string;
	articleTitle: string;
	// The article note it was written to.
	notePath: string;
}

// Entries older than this are dropped instead of waiting forever for a
// daily note that is never made.
export const PENDING_DAILY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function dropExpiredEntries(
	entries: PendingDailyEntry[],
	now: number
): PendingDailyEntry[] {
	return entries.filter((entry) => {
		const made = Date.parse(entry.createdAt);
		return Number.isFinite(made) && now - made <= PENDING_DAILY_MAX_AGE_MS;
	});
}

/** Add entries to the queue, one per highlight id. */
export function queueDailyEntries(
	pending: PendingDailyEntry[],
	added: PendingDailyEntry[]
): PendingDailyEntry[] {
	const ids = new Set(pending.map((entry) => entry.id));
	const result = [...pending];
	for (const entry of added) {
		if (!ids.has(entry.id)) {
			ids.add(entry.id);
			result.push(entry);
		}
	}
	return result;
}

// A highlight on one line, however many paragraphs it had.
export function dailyEntryText(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

// Link text must not close the link or start an alias.
export function linkAlias(title: string): string {
	return (
		title
			.replace(/[[\]|]/g, " ")
			.replace(/\s+/g, " ")
			.trim() || "Untitled"
	);
}

export function dailyEntryLine(text: string, link: string): string {
	return `- ${dailyEntryText(text)} (${link})`;
}

function headingLevel(line: string): number {
	const match = /^(#{1,6})\s/.exec(line);
	return match ? match[1].length : 0;
}

function headingText(line: string): string {
	return line
		.replace(/^#{1,6}\s+/, "")
		.replace(/\s+#+\s*$/, "")
		.trim();
}

/**
 * Add highlight entries under `heading` in a daily note.
 *
 * An entry whose text is already somewhere in the note is left out, so the
 * same highlight is never added twice. If the heading is there, entries go
 * at the end of its section; if not, the heading is added at the end of the
 * note. Nothing already in the note is changed.
 */
export function addEntriesToDailyNote(
	content: string,
	heading: string,
	entries: { text: string; line: string }[]
): { content: string; added: number } {
	const title = heading.trim() || DEFAULT_DAILY_HEADING;
	const flat = dailyEntryText(content);
	const seen = new Set<string>();
	const lines: string[] = [];
	for (const entry of entries) {
		const text = dailyEntryText(entry.text);
		if (!text || seen.has(text) || flat.includes(text)) {
			continue;
		}
		seen.add(text);
		lines.push(entry.line);
	}
	if (lines.length === 0) {
		return { content, added: 0 };
	}

	const noteLines = content.split("\n");
	const headingIndex = noteLines.findIndex(
		(line) =>
			headingLevel(line) > 0 &&
			headingText(line).toLowerCase() === title.toLowerCase()
	);

	if (headingIndex === -1) {
		const base = content.trim() === "" ? "" : content.replace(/\n*$/, "\n\n");
		return {
			content: `${base}## ${title}\n\n${lines.join("\n")}\n`,
			added: lines.length,
		};
	}

	// The section runs to the next heading of the same or a higher level.
	const level = headingLevel(noteLines[headingIndex]);
	let sectionEnd = noteLines.length;
	for (let i = headingIndex + 1; i < noteLines.length; i++) {
		const next = headingLevel(noteLines[i]);
		if (next > 0 && next <= level) {
			sectionEnd = i;
			break;
		}
	}
	// Insert after the last line of the section that has text on it.
	let last = sectionEnd - 1;
	while (last > headingIndex && noteLines[last].trim() === "") {
		last--;
	}
	const afterList = last > headingIndex && /^\s*[-*+]\s/.test(noteLines[last]);
	const insert = afterList ? lines : ["", ...lines];
	// Keep a blank line before whatever comes next.
	const needsGap =
		last + 1 < noteLines.length && noteLines[last + 1].trim() !== "";
	noteLines.splice(last + 1, 0, ...insert, ...(needsGap ? [""] : []));

	return { content: noteLines.join("\n"), added: lines.length };
}

/**
 * Fill in a daily note template the way the Daily notes plugin does:
 * {{date}}, {{time}} and {{title}}, with an optional format as in
 * {{date:YYYY-MM-DD}}. `format` formats the note's date.
 */
export function fillDailyTemplate(
	template: string,
	title: string,
	format: (pattern: string) => string,
	defaultDateFormat: string
): string {
	return template
		.replace(/\{\{\s*title\s*\}\}/gi, title)
		.replace(/\{\{\s*date\s*(?::(.*?))?\}\}/gi, (_m, pattern?: string) =>
			format(pattern?.trim() || defaultDateFormat)
		)
		.replace(/\{\{\s*time\s*(?::(.*?))?\}\}/gi, (_m, pattern?: string) =>
			format(pattern?.trim() || "HH:mm")
		);
}
