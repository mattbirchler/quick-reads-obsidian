import { describe, it, expect } from "vitest";
import {
	CURSOR_OVERLAP_MS,
	cursorWithOverlap,
	dropAlreadySeen,
	nextCursorState,
} from "../src/sync-state";
import { ApiHighlight } from "../src/types";

function row(id: string, updatedAt: string, createdAt = updatedAt): ApiHighlight {
	return {
		id,
		articleId: "a1",
		articleTitle: "Title",
		siteName: "Site",
		author: "Author",
		text: `text ${id}`,
		createdAt,
		updatedAt,
	};
}

const T = "2026-12-20T12:00:00.000Z";
const plus = (ms: number) => new Date(Date.parse(T) + ms).toISOString();
const empty = { cursor: null, seen: {} };

describe("cursorWithOverlap", () => {
	it("steps back by the overlap", () => {
		expect(cursorWithOverlap(T)).toBe(plus(-CURSOR_OVERLAP_MS));
	});
});

describe("nextCursorState", () => {
	it("moves to the newest updatedAt it was given", () => {
		const state = nextCursorState(empty, [
			row("a", plus(0)),
			row("c", plus(5000)),
			row("b", plus(1000)),
		]);
		expect(state.cursor).toBe(plus(5000));
	});

	it("stays null when there has never been anything to sync", () => {
		expect(nextCursorState(empty, [])).toEqual(empty);
	});

	it("keeps the cursor when a sync brings nothing", () => {
		const state = nextCursorState({ cursor: T, seen: { a: T } }, []);
		expect(state).toEqual({ cursor: T, seen: { a: T } });
	});

	it("never moves backwards", () => {
		const state = nextCursorState({ cursor: T, seen: {} }, [
			row("old", plus(-60_000)),
		]);
		expect(state.cursor).toBe(T);
	});

	it("uses createdAt for a server that sends no updatedAt", () => {
		const highlight = row("a", plus(0));
		delete highlight.updatedAt;
		expect(nextCursorState(empty, [highlight]).cursor).toBe(T);
	});

	it("stops short of a highlight that could not be written", () => {
		const state = nextCursorState(
			empty,
			[row("a", plus(0)), row("bad", plus(1000)), row("c", plus(2000))],
			new Set(["bad"])
		);
		expect(state.cursor).toBe(plus(999));
		// c went through, and will come back with the retry: remember it.
		expect(state.seen).toEqual({ a: plus(0), c: plus(2000) });
	});

	it("remembers only highlights inside the next overlap window", () => {
		const state = nextCursorState(empty, [
			row("ancient", plus(-CURSOR_OVERLAP_MS * 3)),
			row("recent", plus(-1000)),
			row("newest", plus(0)),
		]);
		expect(state.seen).toEqual({ recent: plus(-1000), newest: plus(0) });
	});

	it("forgets earlier entries once they fall out of the window", () => {
		const first = nextCursorState(empty, [row("a", plus(0))]);
		const second = nextCursorState(first, [
			row("b", plus(CURSOR_OVERLAP_MS * 2)),
		]);
		expect(second.seen).toEqual({ b: plus(CURSOR_OVERLAP_MS * 2) });
	});
});

describe("dropAlreadySeen", () => {
	it("drops what the last sync handled and keeps what changed", () => {
		const first = [row("a", plus(0)), row("b", plus(1000))];
		const { seen } = nextCursorState(empty, first);

		// The overlap returns both again; b has a new note since.
		const again = [row("a", plus(0)), row("b", plus(9000)), row("c", plus(9500))];
		expect(dropAlreadySeen(again, seen).map((h) => h.id)).toEqual(["b", "c"]);
	});
});
