/**
 * Paging through GET /api/highlights.
 *
 * Kept free of Obsidian so it can be tested against a fake server. The
 * caller supplies `fetchPage`, which makes the actual request.
 */
import { ApiHighlight, PaginatedHighlightsResponse } from "./types";

export interface PageRequest {
	limit: number;
	offset: number;
	// Only highlights changed strictly after this instant, oldest change
	// first. Left out for a plain walk of everything.
	updatedSince?: string;
}

export type FetchPage = (
	request: PageRequest
) => Promise<PaginatedHighlightsResponse>;

// The most the API returns in one page.
export const PAGE_SIZE = 200;

// A walk this long means the server is not behaving; stop instead of
// looping forever.
const MAX_PAGES = 5000;

export function highlightStamp(highlight: ApiHighlight): string {
	return highlight.updatedAt || highlight.createdAt;
}

function uniqueById(highlights: ApiHighlight[]): ApiHighlight[] {
	// The same record can turn up on two pages when data changes mid-walk.
	// The later copy is the newer one, so it wins, in its first position.
	const byId = new Map<string, ApiHighlight>();
	for (const highlight of highlights) {
		byId.set(highlight.id, highlight);
	}
	return [...byId.values()];
}

/** Every highlight on the account. */
export async function fetchEveryHighlight(
	fetchPage: FetchPage
): Promise<ApiHighlight[]> {
	const all: ApiHighlight[] = [];
	let offset = 0;

	for (let page = 0; page < MAX_PAGES; page++) {
		const data = await fetchPage({ limit: PAGE_SIZE, offset });
		all.push(...data.highlights);

		// Stop when we have everything, or on an empty page: a `total` that
		// is wrong (or grows as we go) must not keep us asking forever.
		if (data.highlights.length === 0 || all.length >= data.total) {
			return uniqueById(all);
		}
		offset += data.highlights.length;
	}
	throw new Error("Quick Reads returned more pages than expected");
}

/**
 * Every highlight created, or given a new note, after `cursor`.
 *
 * The API filters on `updatedAt > updatedSince` and sorts by updatedAt then
 * id. Its `sinceId` tiebreaker only applies to the `since` (createdAt)
 * cursor, so there is no composite cursor to hand back here. Instead each
 * page moves the cursor up to just before the last row it saw and starts
 * again from offset 0. Rows that share that last timestamp come back once
 * more and are dropped by id, which is what keeps a row from being skipped
 * when others change while we are walking. Only when a whole page shares one
 * timestamp does it fall back to stepping the offset.
 */
export async function fetchHighlightsUpdatedSince(
	fetchPage: FetchPage,
	cursor: string
): Promise<ApiHighlight[]> {
	const all: ApiHighlight[] = [];
	let updatedSince = cursor;
	let offset = 0;

	for (let page = 0; page < MAX_PAGES; page++) {
		const data = await fetchPage({
			limit: PAGE_SIZE,
			offset,
			updatedSince,
		});
		const rows = data.highlights;
		all.push(...rows);

		if (rows.length === 0 || offset + rows.length >= data.total) {
			return uniqueById(all);
		}

		const lastMs = Date.parse(highlightStamp(rows[rows.length - 1]));
		const firstMs = Date.parse(highlightStamp(rows[0]));
		const justBeforeLast = lastMs - 1;
		if (
			Number.isFinite(lastMs) &&
			firstMs < lastMs &&
			justBeforeLast > Date.parse(updatedSince)
		) {
			updatedSince = new Date(justBeforeLast).toISOString();
			offset = 0;
		} else {
			offset += rows.length;
		}
	}
	throw new Error("Quick Reads returned more pages than expected");
}
