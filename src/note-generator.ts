import { renderNoteTemplate } from "./frontmatter";
import { ApiHighlight, ArticleGroup, QuickReadsSettings } from "./types";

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

export function generateNoteContent(
	articleGroup: ArticleGroup,
	settings: QuickReadsSettings
): string {
	const renderedHighlights = articleGroup.highlights
		.map((h) => generateHighlightBlock(h))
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
	newHighlights: ApiHighlight[]
): string {
	const highlightBlocks = newHighlights
		.map((h) => generateHighlightBlock(h))
		.join("\n\n");

	let content = existingContent;
	if (!content.endsWith("\n")) {
		content += "\n";
	}

	content += "\n" + highlightBlocks + "\n";

	return content;
}
