import { describe, it, expect } from "vitest";
import {
	FetchPage,
	PageRequest,
	fetchEveryHighlight,
	fetchHighlightsUpdatedSince,
} from "../src/paging";
import { ApiHighlight } from "../src/types";

function row(id: string, updatedAt: string): ApiHighlight {
	return {
		id,
		articleId: "a1",
		articleTitle: "Title",
		siteName: "Site",
		author: "Author",
		text: `text ${id}`,
		createdAt: updatedAt,
		updatedAt,
	};
}

function at(ms: number): string {
	return new Date(Date.UTC(2026, 0, 1) + ms).toISOString();
}

// Behaves like GET /api/highlights: `updatedAt > updatedSince` compared as
// text, sorted by updatedAt then id, at most 200 rows a page.
function fakeServer(rows: ApiHighlight[], onRequest?: (n: number) => void) {
	const requests: PageRequest[] = [];
	const fetchPage: FetchPage = async (request) => {
		requests.push({ ...request });
		onRequest?.(requests.length);
		const since = request.updatedSince;
		const matching = rows
			.filter((r) => !since || (r.updatedAt as string) > since)
			.sort((a, b) => {
				const byTime = (a.updatedAt as string).localeCompare(
					b.updatedAt as string
				);
				const order = byTime || a.id.localeCompare(b.id);
				return since ? order : -order;
			});
		const limit = Math.min(request.limit, 200);
		return {
			highlights: matching.slice(request.offset, request.offset + limit),
			total: matching.length,
		};
	};
	return { fetchPage, requests };
}

const ids = (highlights: ApiHighlight[]) => highlights.map((h) => h.id).sort();
const pad = (n: number) => String(n).padStart(4, "0");

describe("fetchEveryHighlight", () => {
	it("walks every page", async () => {
		const rows = Array.from({ length: 450 }, (_, i) => row(pad(i), at(i)));
		const { fetchPage, requests } = fakeServer(rows);
		const result = await fetchEveryHighlight(fetchPage);
		expect(result).toHaveLength(450);
		expect(requests.map((r) => r.offset)).toEqual([0, 200, 400]);
		expect(requests.every((r) => r.updatedSince === undefined)).toBe(true);
	});

	it("stops on an empty page even when total says there is more", async () => {
		let calls = 0;
		const fetchPage: FetchPage = async () => {
			calls++;
			return {
				highlights: calls === 1 ? [row("a", at(1))] : [],
				total: 999,
			};
		};
		const result = await fetchEveryHighlight(fetchPage);
		expect(ids(result)).toEqual(["a"]);
		expect(calls).toBe(2);
	});

	it("returns nothing for an empty account", async () => {
		const { fetchPage, requests } = fakeServer([]);
		expect(await fetchEveryHighlight(fetchPage)).toEqual([]);
		expect(requests).toHaveLength(1);
	});

	it("keeps one copy of a highlight that shows up on two pages", async () => {
		const pages = [
			[row("a", at(1)), row("b", at(2))],
			[row("b", at(2)), row("c", at(3))],
		];
		let call = 0;
		const fetchPage: FetchPage = async () => ({
			highlights: pages[call++] ?? [],
			total: 4,
		});
		expect(ids(await fetchEveryHighlight(fetchPage))).toEqual(["a", "b", "c"]);
	});
});

describe("fetchHighlightsUpdatedSince", () => {
	it("returns only what changed after the cursor, in one request", async () => {
		const rows = Array.from({ length: 10 }, (_, i) => row(pad(i), at(i)));
		const { fetchPage, requests } = fakeServer(rows);
		const result = await fetchHighlightsUpdatedSince(fetchPage, at(6));
		expect(ids(result)).toEqual(["0007", "0008", "0009"]);
		expect(requests).toEqual([
			{ limit: 200, offset: 0, updatedSince: at(6) },
		]);
	});

	it("makes one request when nothing changed", async () => {
		const { fetchPage, requests } = fakeServer([row("a", at(1))]);
		expect(await fetchHighlightsUpdatedSince(fetchPage, at(5))).toEqual([]);
		expect(requests).toHaveLength(1);
	});

	it("pages through a large delta without missing or repeating rows", async () => {
		const rows = Array.from({ length: 1000 }, (_, i) => row(pad(i), at(i)));
		const { fetchPage } = fakeServer(rows);
		const result = await fetchHighlightsUpdatedSince(fetchPage, at(-1));
		expect(result).toHaveLength(1000);
		expect(new Set(result.map((h) => h.id)).size).toBe(1000);
	});

	it("does not skip rows that share a timestamp across a page boundary", async () => {
		// 190 distinct rows, then 30 that share one instant and straddle the
		// 200-row page boundary, then 50 more.
		const rows = [
			...Array.from({ length: 190 }, (_, i) => row(`a${pad(i)}`, at(i))),
			...Array.from({ length: 30 }, (_, i) => row(`b${pad(i)}`, at(500))),
			...Array.from({ length: 50 }, (_, i) => row(`c${pad(i)}`, at(600 + i))),
		];
		const { fetchPage } = fakeServer(rows);
		const result = await fetchHighlightsUpdatedSince(fetchPage, at(-1));
		expect(ids(result)).toEqual(ids(rows));
	});

	it("gets through more rows with one timestamp than fit on a page", async () => {
		// Restoring an article stamps all its highlights with the same time.
		const rows = [
			...Array.from({ length: 50 }, (_, i) => row(`a${pad(i)}`, at(i))),
			...Array.from({ length: 650 }, (_, i) => row(`b${pad(i)}`, at(500))),
			...Array.from({ length: 50 }, (_, i) => row(`c${pad(i)}`, at(600 + i))),
		];
		const { fetchPage, requests } = fakeServer(rows);
		const result = await fetchHighlightsUpdatedSince(fetchPage, at(-1));
		expect(ids(result)).toEqual(ids(rows));
		expect(requests.length).toBeLessThan(10);
	});

	it("does not skip a row when an earlier one is edited mid-walk", async () => {
		const rows = Array.from({ length: 450 }, (_, i) => row(pad(i), at(i)));
		// After the first page, a row from that page gets a new note. It
		// moves to the end, and every later row shifts up by one.
		const { fetchPage } = fakeServer(rows, (requestNumber) => {
			if (requestNumber === 2) {
				rows[10].updatedAt = at(10_000);
			}
		});
		const result = await fetchHighlightsUpdatedSince(fetchPage, at(-1));
		expect(ids(result)).toEqual(ids(rows));
		// The edited row is returned in its newer state.
		expect(result.find((h) => h.id === pad(10))?.updatedAt).toBe(at(10_000));
	});

	it("stops on an empty page even when total says there is more", async () => {
		let calls = 0;
		const fetchPage: FetchPage = async () => {
			calls++;
			return { highlights: [], total: 50 };
		};
		expect(await fetchHighlightsUpdatedSince(fetchPage, at(0))).toEqual([]);
		expect(calls).toBe(1);
	});

	it("gives up instead of looping when the server keeps returning rows", async () => {
		let n = 0;
		const fetchPage: FetchPage = async () => ({
			highlights: [row(`x${n++}`, at(0))],
			total: Number.MAX_SAFE_INTEGER,
		});
		await expect(
			fetchHighlightsUpdatedSince(fetchPage, at(-1))
		).rejects.toThrow("more pages than expected");
	});
});
