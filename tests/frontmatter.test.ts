import { describe, it, expect } from "vitest";
import { parse } from "yaml";
import { renderNoteTemplate } from "../src/frontmatter";
import { generateNoteContent } from "../src/note-generator";
import { DEFAULT_NOTE_TEMPLATE, DEFAULT_SETTINGS } from "../src/types";

function frontmatterOf(note: string): Record<string, unknown> {
	const match = /^---\n([\s\S]*?)\n---\n/.exec(note);
	if (!match) {
		throw new Error("no frontmatter");
	}
	return parse(match[1]) as Record<string, unknown>;
}

const base = {
	articleId: "a1",
	articleTitle: "Title",
	author: "Author",
	siteName: "Site",
	url: "https://example.com/a?b=1#c",
	highlights: "> quote",
};

const awkward = [
	"AI: what now",
	'She said "no" and left',
	"[Updated] The plan",
	"{braces} first",
	"It's fine",
	"# not a comment",
	"trailing colon:",
	"- dash first",
	"back\\slash",
	"@mention and `ticks`",
	"*star* & ampersand",
	"> quote | pipe",
	"100% true",
	"yes",
	"null",
	"2026",
	"line one\nline two",
	"tab\there",
	"",
	"  padded  ",
	"emoji 🎉 and ünïcode",
	"!tag ?question",
];

describe("renderNoteTemplate", () => {
	it.each(awkward)("keeps %j as the same string in the default template", (title) => {
		const note = renderNoteTemplate(DEFAULT_NOTE_TEMPLATE, {
			...base,
			articleTitle: title,
			author: title,
			siteName: title,
		});
		const fm = frontmatterOf(note);
		expect(fm.title).toBe(title);
		expect(fm.author).toBe(title);
		expect(fm.site).toBe(title);
		expect(fm.url).toBe(base.url);
		expect(fm.quickReadsArticleId).toBe("a1");
	});

	it("leaves values in the body exactly as they are", () => {
		const note = renderNoteTemplate(
			"---\ntitle: {{articleTitle}}\n---\n# {{articleTitle}}\n\n{{highlights}}",
			{ ...base, articleTitle: 'AI: "what" now' }
		);
		expect(note).toBe(
			'---\ntitle: "AI: \\"what\\" now"\n---\n# AI: "what" now\n\n> quote'
		);
	});

	it("does not escape anything when the template has no frontmatter", () => {
		expect(
			renderNoteTemplate("# {{articleTitle}}\n---\nby: {{author}}", {
				...base,
				articleTitle: "AI: what now",
				author: 'A "B" C',
			})
		).toBe('# AI: what now\n---\nby: A "B" C');
	});

	it("treats an unclosed frontmatter block as body text", () => {
		expect(
			renderNoteTemplate("---\ntitle: {{articleTitle}}", {
				...base,
				articleTitle: "AI: what now",
			})
		).toBe("---\ntitle: AI: what now");
	});

	it("escapes inside quotes a custom template already has", () => {
		const note = renderNoteTemplate(
			`---\ntitle: "{{articleTitle}}"\nauthor: '{{author}}'\n---\n`,
			{ ...base, articleTitle: 'Say "hi": now', author: "O'Brien: a life" }
		);
		const fm = frontmatterOf(note);
		expect(fm.title).toBe('Say "hi": now');
		expect(fm.author).toBe("O'Brien: a life");
	});

	it("quotes the whole value when a placeholder sits in other text", () => {
		const note = renderNoteTemplate(
			"---\ntitle: {{siteName}} - {{articleTitle}}\naliases:\n  - {{articleTitle}}\n---\n",
			{ ...base, siteName: "Site: A", articleTitle: "[Draft] Go" }
		);
		const fm = frontmatterOf(note);
		expect(fm.title).toBe("Site: A - [Draft] Go");
		expect(fm.aliases).toEqual(["[Draft] Go"]);
	});

	it("quotes each placeholder inside a flow list", () => {
		const note = renderNoteTemplate(
			"---\ntags: [reading, {{siteName}}]\nsource: {name: {{siteName}}}\n---\n",
			{ ...base, siteName: "A, B: C" }
		);
		const fm = frontmatterOf(note);
		expect(fm.tags).toEqual(["reading", "A, B: C"]);
		expect(fm.source).toEqual({ name: "A, B: C" });
	});

	it("leaves plain lines alone and keeps an unknown placeholder valid", () => {
		expect(
			renderNoteTemplate("---\ntype: article\nx: {{nope}}\n---\n", base)
		).toBe('---\ntype: article\nx: "{{nope}}"\n---\n');
	});
});

describe("generateNoteContent", () => {
	it("writes valid properties for a title with a colon", () => {
		const note = generateNoteContent(
			{
				articleId: "a1",
				articleTitle: "AI: what now",
				siteName: "Site",
				author: "Author",
				url: "https://example.com",
				highlights: [
					{
						id: "h1",
						articleId: "a1",
						articleTitle: "AI: what now",
						siteName: "Site",
						author: "Author",
						text: "Some: text",
						createdAt: "2026-01-01T00:00:00Z",
					},
				],
			},
			DEFAULT_SETTINGS
		);
		expect(frontmatterOf(note).title).toBe("AI: what now");
		expect(note).toContain("> Some: text");
	});
});
