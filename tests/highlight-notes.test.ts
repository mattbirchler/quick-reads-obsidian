import { describe, it, expect } from "vitest";
import {
	extractHighlightTexts,
	generateNoteContent,
	mergeHighlightsIntoNote,
	renderHighlight,
	updateHighlightNote,
} from "../src/note-generator";
import { ApiHighlight, DEFAULT_SETTINGS } from "../src/types";

function hl(id: string, text: string, note?: string | null): ApiHighlight {
	return {
		id,
		articleId: "a1",
		articleTitle: "Title",
		siteName: "Site",
		author: "Author",
		text,
		note,
		createdAt: "2026-01-01T00:00:00Z",
	};
}

const HEAD = "---\nquickReadsArticleId: a1\n---\n## Highlights\n\n";

describe("renderHighlight", () => {
	it("writes just the quote when there is no note", () => {
		expect(renderHighlight(hl("1", "Quote"))).toBe("> Quote");
		expect(renderHighlight(hl("1", "Quote", null))).toBe("> Quote");
		expect(renderHighlight(hl("1", "Quote", "   "))).toBe("> Quote");
	});

	it("writes the note under the quote, outside it", () => {
		expect(renderHighlight(hl("1", "Quote", "My thought"))).toBe(
			"> Quote\n\n**Note:** My thought"
		);
	});

	it("keeps a note with several lines", () => {
		expect(renderHighlight(hl("1", "Quote", "One\n\nTwo"))).toBe(
			"> Quote\n\n**Note:** One\n\nTwo"
		);
	});

	it("does not let a note line become a quote", () => {
		const rendered = renderHighlight(hl("1", "Quote", "see:\n> not a highlight"));
		expect(rendered).toBe("> Quote\n\n**Note:** see:\n\\> not a highlight");
		expect([...extractHighlightTexts(rendered)]).toEqual(["Quote"]);
	});

	it("follows a custom template", () => {
		const template = "{{text}}\n- 💬 {{note}}\n\n---";
		expect(renderHighlight(hl("1", "Quote", "Hi"), template)).toBe(
			"> Quote\n- 💬 Hi\n\n---"
		);
		expect(renderHighlight(hl("1", "Quote"), template)).toBe("> Quote\n\n---");
	});

	it("falls back to the default when the template has no {{text}}", () => {
		expect(renderHighlight(hl("1", "Quote", "Hi"), "{{note}}")).toBe(
			"> Quote\n\n**Note:** Hi"
		);
		expect(renderHighlight(hl("1", "Quote", "Hi"), "")).toBe(
			"> Quote\n\n**Note:** Hi"
		);
	});
});

describe("generateNoteContent", () => {
	it("puts each note under its own quote", () => {
		const note = generateNoteContent(
			{
				articleId: "a1",
				articleTitle: "Title",
				siteName: "Site",
				author: "Author",
				highlights: [hl("1", "First", "About first"), hl("2", "Second")],
			},
			DEFAULT_SETTINGS
		);
		expect(note.endsWith(
			"## Highlights\n\n> First\n\n**Note:** About first\n\n> Second\n"
		)).toBe(true);
	});
});

describe("updateHighlightNote", () => {
	const note = HEAD + "> First\n\n> Second\n";

	it("adds a note under a quote that has nothing under it", () => {
		const result = updateHighlightNote(note, hl("1", "First", "New note"), undefined);
		expect(result.status).toBe("updated");
		expect(result.content).toBe(
			HEAD + "> First\n\n**Note:** New note\n\n> Second\n"
		);
	});

	it("adds a note under the last quote in the file", () => {
		const result = updateHighlightNote(note, hl("2", "Second", "End"), undefined);
		expect(result.content).toBe(HEAD + "> First\n\n> Second\n\n**Note:** End\n");
	});

	it("replaces a note the plugin wrote, when it is unchanged", () => {
		const before = HEAD + "> First\n\n**Note:** Old\n\n> Second\n";
		const result = updateHighlightNote(before, hl("1", "First", "New"), "Old");
		expect(result.status).toBe("updated");
		expect(result.content).toBe(HEAD + "> First\n\n**Note:** New\n\n> Second\n");
	});

	it("removes a note that was cleared in Quick Reads", () => {
		const before = HEAD + "> First\n\n**Note:** Old\n\n> Second\n";
		const result = updateHighlightNote(before, hl("1", "First", null), "Old");
		expect(result.status).toBe("updated");
		expect(result.content).toBe(note);
	});

	it("leaves a note the user has edited", () => {
		const before = HEAD + "> First\n\n**Note:** Old, plus my own addition\n\n> Second\n";
		const result = updateHighlightNote(before, hl("1", "First", "New"), "Old");
		expect(result).toEqual({ content: before, status: "skipped" });
	});

	it("keeps text the user wrote right after the plugin's note", () => {
		const before = HEAD + "> First\n\n**Note:** Old\nMy follow-up line\n\n> Second\n";
		const result = updateHighlightNote(before, hl("1", "First", "New"), "Old");
		expect(result.content).toBe(
			HEAD + "> First\n\n**Note:** New\nMy follow-up line\n\n> Second\n"
		);
	});

	it("does not add a note when the user has written under the quote", () => {
		const before = HEAD + "> First\n\nMy own thoughts.\n\n> Second\n";
		const result = updateHighlightNote(before, hl("1", "First", "New"), undefined);
		expect(result).toEqual({ content: before, status: "skipped" });
	});

	it("does not guess when the same quote is in the note twice", () => {
		const before = HEAD + "> First\n\n> First\n";
		const result = updateHighlightNote(before, hl("1", "First", "New"), undefined);
		expect(result).toEqual({ content: before, status: "skipped" });
	});

	it("does not match the end of a longer quote", () => {
		const before = HEAD + "> Intro line\n> First\n";
		const result = updateHighlightNote(before, hl("1", "First", "New"), undefined);
		expect(result.status).toBe("skipped");
	});

	it("does not touch a quote the user has edited", () => {
		const before = HEAD + "> First, trimmed by me\n";
		const result = updateHighlightNote(before, hl("1", "First", "New"), undefined);
		expect(result.status).toBe("skipped");
	});

	it("does nothing when the note is already there", () => {
		const before = HEAD + "> First\n\n**Note:** Same\n";
		expect(updateHighlightNote(before, hl("1", "First", "Same"), "Same").status).toBe("current");
		// Also when this device has no record of writing it.
		expect(updateHighlightNote(before, hl("1", "First", "Same"), undefined)).toEqual({
			content: before,
			status: "current",
		});
	});

	it("does nothing for a highlight with no note and none recorded", () => {
		expect(updateHighlightNote(note, hl("1", "First"), undefined)).toEqual({
			content: note,
			status: "current",
		});
	});

	it("handles a quote of several lines", () => {
		const before = HEAD + "> Para one\n>\n> Para two\n";
		const result = updateHighlightNote(before, hl("1", "Para one\n\nPara two", "N"), undefined);
		expect(result.content).toBe(HEAD + "> Para one\n>\n> Para two\n\n**Note:** N\n");
	});

	it("updates with a custom template", () => {
		const template = "{{text}}\n- 💬 {{note}}";
		const before = HEAD + "> First\n- 💬 Old\n\n> Second\n";
		const result = updateHighlightNote(before, hl("1", "First", "New"), "Old", template);
		expect(result.content).toBe(HEAD + "> First\n- 💬 New\n\n> Second\n");
	});
});

describe("mergeHighlightsIntoNote", () => {
	it("appends new highlights with their notes and reports them", () => {
		const result = mergeHighlightsIntoNote(HEAD + "> First\n", [
			hl("1", "First"),
			hl("2", "Second", "On second"),
		]);
		expect(result.content).toBe(
			HEAD + "> First\n\n> Second\n\n**Note:** On second\n"
		);
		expect(result.added.map((h) => h.id)).toEqual(["2"]);
		expect(result.updated).toEqual([]);
		expect(result.notes).toEqual({ "1": null, "2": "On second" });
	});

	it("updates a note on a highlight that is already there", () => {
		const result = mergeHighlightsIntoNote(
			HEAD + "> First\n\n**Note:** Old\n",
			[hl("1", "First", "New")],
			{ knownNotes: { "1": "Old" } }
		);
		expect(result.content).toBe(HEAD + "> First\n\n**Note:** New\n");
		expect(result.added).toEqual([]);
		expect(result.updated.map((h) => h.id)).toEqual(["1"]);
		expect(result.notes).toEqual({ "1": "New" });
	});

	it("records nothing for a highlight it had to leave alone", () => {
		const before = HEAD + "> First\n\nMy words\n";
		const result = mergeHighlightsIntoNote(before, [hl("1", "First", "New")]);
		expect(result.content).toBe(before);
		expect(result.notes).toEqual({});
	});

	it("never appends an update-only highlight, even if its quote is gone", () => {
		const before = HEAD + "> Something else\n";
		const result = mergeHighlightsIntoNote(before, [hl("1", "First", "Note")], {
			updateOnly: new Set(["1"]),
		});
		expect(result.content).toBe(before);
		expect(result.added).toEqual([]);
	});

	it("adds a note to an update-only highlight that is in the note", () => {
		const result = mergeHighlightsIntoNote(
			HEAD + "> First\n\n> Second\n",
			[hl("1", "First", "Backfilled")],
			{ updateOnly: new Set(["1"]) }
		);
		expect(result.content).toBe(
			HEAD + "> First\n\n**Note:** Backfilled\n\n> Second\n"
		);
	});

	it("is a no-op the second time", () => {
		const batch = [hl("1", "First", "A"), hl("2", "Second")];
		const once = mergeHighlightsIntoNote(HEAD, batch);
		const known = Object.fromEntries(
			Object.entries(once.notes).filter(([, v]) => v !== null)
		) as Record<string, string>;
		const twice = mergeHighlightsIntoNote(once.content, batch, { knownNotes: known });
		expect(twice.content).toBe(once.content);
		expect(twice.added).toEqual([]);
		expect(twice.updated).toEqual([]);
	});

	it("handles two highlights with the same text in one batch", () => {
		const result = mergeHighlightsIntoNote(HEAD, [
			hl("1", "Same", "Note A"),
			hl("2", "Same", "Note B"),
		]);
		expect(result.content).toBe(HEAD + "\n> Same\n\n**Note:** Note A\n");
		expect(result.added.map((h) => h.id)).toEqual(["1"]);
	});
});
