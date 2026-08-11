import { describe, it, expect } from "vitest";
import { matchFolderPathIgnoreCase, normalizeFolderPath } from "../src/paths";

describe("normalizeFolderPath", () => {
	it("trims whitespace", () => {
		expect(normalizeFolderPath("  Quick Reads  ")).toBe("Quick Reads");
	});

	it("strips leading and trailing slashes", () => {
		expect(normalizeFolderPath("/Quick Reads/")).toBe("Quick Reads");
		expect(normalizeFolderPath("//a/b//")).toBe("a/b");
	});

	it("leaves interior slashes alone", () => {
		expect(normalizeFolderPath("Reading/Quick Reads")).toBe(
			"Reading/Quick Reads"
		);
	});

	it("returns an empty string for blank input", () => {
		expect(normalizeFolderPath("   ")).toBe("");
	});
});

describe("matchFolderPathIgnoreCase", () => {
	it("matches an existing folder that differs only in case", () => {
		expect(
			matchFolderPathIgnoreCase(["Quick Reads", "Matter"], "quick reads")
		).toBe("Quick Reads");
	});

	it("returns the existing casing, not the requested casing", () => {
		expect(matchFolderPathIgnoreCase(["Quick Reads"], "QUICK READS")).toBe(
			"Quick Reads"
		);
	});

	it("prefers an exact match when several casings exist", () => {
		expect(
			matchFolderPathIgnoreCase(["Notes", "notes"], "notes")
		).toBe("notes");
	});

	it("matches nested paths ignoring case", () => {
		expect(
			matchFolderPathIgnoreCase(
				["Reading/Quick Reads"],
				"reading/quick reads"
			)
		).toBe("Reading/Quick Reads");
	});

	it("normalizes the target before matching", () => {
		expect(matchFolderPathIgnoreCase(["Quick Reads"], "/quick reads/")).toBe(
			"Quick Reads"
		);
	});

	it("returns null when the folder does not exist", () => {
		expect(matchFolderPathIgnoreCase(["Matter"], "Quick Reads")).toBe(null);
	});

	it("returns null for a blank target", () => {
		expect(matchFolderPathIgnoreCase(["Quick Reads"], "  ")).toBe(null);
	});
});
