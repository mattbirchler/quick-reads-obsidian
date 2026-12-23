import { requestUrl } from "obsidian";
import {
	FetchPage,
	PageRequest,
	fetchEveryHighlight,
	fetchHighlightsUpdatedSince,
} from "./paging";
import { ApiHighlight, PaginatedHighlightsResponse } from "./types";

const API_BASE_URL = "https://quickreads.app/api";

/** The API will not serve a cursor this old. Do one full fetch instead. */
export class CursorTooOldError extends Error {
	constructor() {
		super("The sync cursor is too old");
		this.name = "CursorTooOldError";
	}
}

export class QuickReadsApi {
	private apiKey: string;

	constructor(apiKey: string) {
		this.apiKey = apiKey;
	}

	setApiKey(apiKey: string) {
		this.apiKey = apiKey;
	}

	/** Every highlight on the account. */
	fetchAllHighlights(): Promise<ApiHighlight[]> {
		return fetchEveryHighlight(this.fetchPage);
	}

	/**
	 * Highlights created, or given a new note, after `cursor`.
	 * Throws CursorTooOldError when the API rejects the cursor.
	 */
	fetchHighlightsUpdatedSince(cursor: string): Promise<ApiHighlight[]> {
		return fetchHighlightsUpdatedSince(this.fetchPage, cursor);
	}

	private fetchPage: FetchPage = async (request: PageRequest) => {
		const params = new URLSearchParams({
			limit: String(request.limit),
			offset: String(request.offset),
		});
		if (request.updatedSince) {
			params.set("updatedSince", request.updatedSince);
			params.set("order", "asc");
		}

		const response = await requestUrl({
			url: `${API_BASE_URL}/highlights?${params.toString()}`,
			method: "GET",
			headers: {
				Authorization: `Bearer ${this.apiKey}`,
				"Content-Type": "application/json",
			},
			// Read error responses ourselves so the error code is not lost.
			throw: false,
		});

		if (response.status === 200) {
			return response.json as PaginatedHighlightsResponse;
		}

		let body: { error?: string; code?: string } = {};
		try {
			body = (response.json ?? {}) as typeof body;
		} catch {
			// Not JSON. Fall through to the generic message.
		}
		if (response.status === 400 && body.code === "CURSOR_TOO_OLD") {
			throw new CursorTooOldError();
		}
		if (response.status === 401 || response.status === 403) {
			throw new Error("Quick Reads did not accept the API key");
		}
		throw new Error(
			`API request failed with status ${response.status}` +
				(body.error ? `: ${body.error}` : "")
		);
	};
}
