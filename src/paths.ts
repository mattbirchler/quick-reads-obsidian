/**
 * Folder path helpers.
 *
 * Obsidian's vault index is case-sensitive, but macOS and Windows are not.
 * A setting of "quick reads" therefore misses an existing "Quick Reads"
 * folder, and creating it then fails because the directory is already there
 * on disk. These helpers let us match a configured path against the folders
 * the vault already knows about, ignoring case.
 */

/**
 * Clean up a user-entered folder path: trim whitespace and drop leading and
 * trailing slashes so "/Quick Reads/" and "Quick Reads" behave the same.
 */
export function normalizeFolderPath(path: string): string {
	return path.trim().replace(/^\/+/, "").replace(/\/+$/, "");
}

/**
 * Find the folder in `existingPaths` that matches `target` ignoring case,
 * and return it with its real casing. Returns null when there is no match.
 *
 * An exact match always wins, so a vault containing both "Notes" and "notes"
 * (possible on a case-sensitive filesystem) resolves to the one asked for.
 */
export function matchFolderPathIgnoreCase(
	existingPaths: string[],
	target: string
): string | null {
	const normalized = normalizeFolderPath(target);
	if (!normalized) {
		return null;
	}

	if (existingPaths.includes(normalized)) {
		return normalized;
	}

	const lower = normalized.toLowerCase();
	return existingPaths.find((path) => path.toLowerCase() === lower) ?? null;
}
