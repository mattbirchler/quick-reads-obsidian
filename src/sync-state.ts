/**
 * Working out where a sync should start and where it got to.
 * Pure functions, no Obsidian.
 */
import { highlightStamp } from "./paging";
import { ApiHighlight } from "./types";

// Each sync asks again for the last few minutes before its cursor. A
// highlight is stamped a moment before it is saved, and the cursor is
// exclusive, so without the overlap one written right at the boundary could
// be missed for good.
export const CURSOR_OVERLAP_MS = 5 * 60 * 1000;

export function cursorWithOverlap(cursor: string): string {
	const ms = Date.parse(cursor);
	if (!Number.isFinite(ms)) {
		return cursor;
	}
	return new Date(ms - CURSOR_OVERLAP_MS).toISOString();
}

/**
 * Highlights the last sync already handled. The overlap brings them back;
 * this drops the ones that have not changed since, so they are not
 * processed twice.
 */
export function dropAlreadySeen(
	highlights: ApiHighlight[],
	seen: Record<string, string>
): ApiHighlight[] {
	return highlights.filter((h) => seen[h.id] !== highlightStamp(h));
}

export interface CursorState {
	cursor: string | null;
	seen: Record<string, string>;
}

/**
 * The cursor to store after a sync.
 *
 * It moves to the newest `updatedAt` the server returned, so it never
 * depends on this device's clock. If some highlights could not be written
 * it stops just short of the oldest of them, and the next sync tries those
 * again.
 */
export function nextCursorState(
	previous: CursorState,
	fetched: ApiHighlight[],
	failedIds: Set<string> = new Set()
): CursorState {
	let newest = previous.cursor ? Date.parse(previous.cursor) : NaN;
	let oldestFailure = Infinity;

	for (const highlight of fetched) {
		const ms = Date.parse(highlightStamp(highlight));
		if (!Number.isFinite(ms)) {
			continue;
		}
		if (failedIds.has(highlight.id)) {
			oldestFailure = Math.min(oldestFailure, ms);
		} else if (!Number.isFinite(newest) || ms > newest) {
			newest = ms;
		}
	}

	if (Number.isFinite(oldestFailure)) {
		const justBefore = oldestFailure - 1;
		newest = Number.isFinite(newest)
			? Math.min(newest, justBefore)
			: justBefore;
	}

	if (!Number.isFinite(newest)) {
		return { cursor: null, seen: {} };
	}

	// Remember what sits inside the next sync's overlap window.
	const windowStart = newest - CURSOR_OVERLAP_MS;
	const seen: Record<string, string> = {};
	const remember = (id: string, stamp: string) => {
		const ms = Date.parse(stamp);
		if (Number.isFinite(ms) && ms > windowStart && !failedIds.has(id)) {
			seen[id] = stamp;
		}
	};
	for (const [id, stamp] of Object.entries(previous.seen)) {
		remember(id, stamp);
	}
	for (const highlight of fetched) {
		remember(highlight.id, highlightStamp(highlight));
	}

	return { cursor: new Date(newest).toISOString(), seen };
}
