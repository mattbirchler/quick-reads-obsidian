import { describe, it, expect } from "vitest";
import {
	PENDING_DAILY_MAX_AGE_MS,
	PendingDailyEntry,
	addEntriesToDailyNote,
	dailyEntryLine,
	dailyEntryText,
	dropExpiredEntries,
	fillDailyTemplate,
	linkAlias,
	queueDailyEntries,
} from "../src/daily-note-format";

const H = "Quick Reads highlights";
const entry = (text: string, link = "[[Note|Title]]") => ({
	text,
	line: dailyEntryLine(text, link),
});

function pending(id: string, createdAt: string): PendingDailyEntry {
	return {
		id,
		createdAt,
		text: `text ${id}`,
		articleId: "a1",
		articleTitle: "Title",
		notePath: "Quick Reads/2026-01-01 Title.md",
	};
}

describe("dailyEntryLine", () => {
	it("puts a highlight on one line with its link", () => {
		expect(dailyEntryLine("One\n\n  two\tthree ", "[[N|T]]")).toBe(
			"- One two three ([[N|T]])"
		);
	});
});

describe("linkAlias", () => {
	it("removes characters that would break a link", () => {
		expect(linkAlias("[Draft] A | B")).toBe("Draft A B");
		expect(linkAlias(" ")).toBe("Untitled");
	});
});

describe("addEntriesToDailyNote", () => {
	it("adds the heading to an empty note", () => {
		expect(addEntriesToDailyNote("", H, [entry("One")])).toEqual({
			content: `## ${H}\n\n- One ([[Note|Title]])\n`,
			added: 1,
		});
	});

	it("adds the heading at the end of a note that lacks it", () => {
		const result = addEntriesToDailyNote("# Today\n\nSome thoughts.\n", H, [
			entry("One"),
			entry("Two"),
		]);
		expect(result.content).toBe(
			`# Today\n\nSome thoughts.\n\n## ${H}\n\n- One ([[Note|Title]])\n- Two ([[Note|Title]])\n`
		);
	});

	it("adds under an existing, empty heading and keeps what follows", () => {
		const before = `# Today\n\n## ${H}\n\n## Tasks\n\n- [ ] Thing\n`;
		const result = addEntriesToDailyNote(before, H, [entry("One")]);
		expect(result.content).toBe(
			`# Today\n\n## ${H}\n\n- One ([[Note|Title]])\n\n## Tasks\n\n- [ ] Thing\n`
		);
	});

	it("continues an existing list in the section", () => {
		const before = `## ${H}\n\n- One ([[Note|Title]])\n\n## Tasks\n`;
		const result = addEntriesToDailyNote(before, H, [entry("Two")]);
		expect(result.content).toBe(
			`## ${H}\n\n- One ([[Note|Title]])\n- Two ([[Note|Title]])\n\n## Tasks\n`
		);
	});

	it("adds at the end of a section that is last in the note", () => {
		const before = `## ${H}\n\n- One ([[Note|Title]])\n`;
		expect(addEntriesToDailyNote(before, H, [entry("Two")]).content).toBe(
			`## ${H}\n\n- One ([[Note|Title]])\n- Two ([[Note|Title]])\n`
		);
	});

	it("keeps subheadings inside the section and stops at the next peer", () => {
		const before = `## ${H}\n\n### Mine\n\ntext\n\n## Next\n`;
		expect(addEntriesToDailyNote(before, H, [entry("One")]).content).toBe(
			`## ${H}\n\n### Mine\n\ntext\n\n- One ([[Note|Title]])\n\n## Next\n`
		);
	});

	it("finds the heading at any level and in any case", () => {
		const before = `### quick reads HIGHLIGHTS\n`;
		expect(addEntriesToDailyNote(before, H, [entry("One")]).content).toBe(
			`### quick reads HIGHLIGHTS\n\n- One ([[Note|Title]])\n`
		);
	});

	it("never adds the same highlight twice", () => {
		const once = addEntriesToDailyNote("", H, [entry("One"), entry("Two")]);
		const twice = addEntriesToDailyNote(once.content, H, [
			entry("One"),
			entry("Two"),
			entry("Three"),
		]);
		expect(twice.added).toBe(1);
		expect(twice.content).toBe(
			`## ${H}\n\n- One ([[Note|Title]])\n- Two ([[Note|Title]])\n- Three ([[Note|Title]])\n`
		);
	});

	it("skips a highlight even if its link has changed", () => {
		const once = addEntriesToDailyNote("", H, [entry("One")]);
		const again = addEntriesToDailyNote(once.content, H, [
			entry("One", "[[Renamed|Title]]"),
		]);
		expect(again).toEqual({ content: once.content, added: 0 });
	});

	it("skips a repeat inside one batch", () => {
		expect(addEntriesToDailyNote("", H, [entry("One"), entry("One")]).added).toBe(1);
	});

	it("returns the note untouched when there is nothing to add", () => {
		const before = "# Today\n";
		expect(addEntriesToDailyNote(before, H, [])).toEqual({ content: before, added: 0 });
	});

	it("falls back to the default heading when none is set", () => {
		expect(addEntriesToDailyNote("", "  ", [entry("One")]).content).toContain(`## ${H}`);
	});
});

describe("pending entries", () => {
	const now = Date.parse("2026-12-23T12:00:00Z");

	it("queues each highlight once", () => {
		const queue = queueDailyEntries(
			[pending("a", "2026-12-23T10:00:00Z")],
			[pending("a", "2026-12-23T10:00:00Z"), pending("b", "2026-12-23T11:00:00Z")]
		);
		expect(queue.map((e) => e.id)).toEqual(["a", "b"]);
	});

	it("drops entries that have waited too long", () => {
		const old = new Date(now - PENDING_DAILY_MAX_AGE_MS - 1000).toISOString();
		const kept = dropExpiredEntries(
			[pending("old", old), pending("new", "2026-12-22T10:00:00Z"), pending("bad", "nope")],
			now
		);
		expect(kept.map((e) => e.id)).toEqual(["new"]);
	});
});

describe("fillDailyTemplate", () => {
	const format = (pattern: string) => `<${pattern}>`;
	it("fills in date, time and title", () => {
		expect(
			fillDailyTemplate(
				"# {{title}}\n{{date}} {{date:dddd}} {{time}} {{time:h:mm}}\n{{other}}",
				"2026-12-23",
				format,
				"YYYY-MM-DD"
			)
		).toBe("# 2026-12-23\n<YYYY-MM-DD> <dddd> <HH:mm> <h:mm>\n{{other}}");
	});
});

describe("dailyEntryText", () => {
	it("collapses whitespace", () => {
		expect(dailyEntryText(" a \n b ")).toBe("a b");
	});
});
