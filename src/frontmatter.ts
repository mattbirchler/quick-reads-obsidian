/**
 * Rendering a note template whose first block is YAML frontmatter.
 *
 * Article titles, authors and site names are free text. Dropped into
 * `title: {{articleTitle}}` as they are, a colon, a quote or a leading "["
 * makes the properties invalid. So inside the frontmatter block every
 * placeholder is written as a quoted, escaped YAML string. Below the
 * frontmatter values are left exactly as they are.
 */

const PLACEHOLDER = /\{\{(\w+)\}\}/g;

function substitute(
	text: string,
	variables: Record<string, string>,
	transform: (value: string, offset: number) => string = (value) => value
): string {
	return text.replace(PLACEHOLDER, (match: string, key: string, offset: number) =>
		key in variables ? transform(variables[key], offset) : match
	);
}

// The inside of a YAML double-quoted string.
export function escapeYamlDoubleQuoted(value: string): string {
	return value
		.replace(/\\/g, "\\\\")
		.replace(/"/g, '\\"')
		.replace(/\r\n|\r|\n/g, "\\n")
		.replace(/\t/g, "\\t")
		// Any other control character has no business in a property.
		// eslint-disable-next-line no-control-regex
		.replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]/g, " ");
}

// The inside of a YAML single-quoted string, where the only escape is ''.
function escapeYamlSingleQuoted(value: string): string {
	return value.replace(/\s*(\r\n|\r|\n)\s*/g, " ").replace(/'/g, "''");
}

export function yamlString(value: string): string {
	return `"${escapeYamlDoubleQuoted(value)}"`;
}

type QuoteState = "plain" | "double" | "single";

// Which kind of quotes, if any, are open at `end` in this frontmatter value.
function quoteStateAt(value: string, end: number): QuoteState {
	let state: QuoteState = "plain";
	for (let i = 0; i < end; i++) {
		const char = value[i];
		if (state === "double") {
			if (char === "\\") {
				i++;
			} else if (char === '"') {
				state = "plain";
			}
		} else if (state === "single") {
			if (char === "'") {
				state = "plain";
			}
		} else if (char === '"') {
			state = "double";
		} else if (char === "'") {
			state = "single";
		}
	}
	return state;
}

function renderFrontmatterLine(
	line: string,
	variables: Record<string, string>
): string {
	PLACEHOLDER.lastIndex = 0;
	if (!PLACEHOLDER.test(line)) {
		return line;
	}
	PLACEHOLDER.lastIndex = 0;

	// Split "key: value" (or "- value") so only the value is touched.
	const split = /^(\s*(?:-\s+)*(?:[^\s:'"{[][^:'"]*:\s+)?)(.*)$/.exec(line);
	const prefix = split ? split[1] : "";
	const value = split ? split[2] : line;
	const trimmed = value.trim();

	// Look at the template's own characters, not the placeholders' braces.
	const literal = trimmed.replace(PLACEHOLDER, "x");
	const alreadyQuoted = /["']/.test(literal);
	const isFlowCollection = literal.startsWith("[") || literal.startsWith("{");

	if (!alreadyQuoted && !isFlowCollection) {
		// A plain value such as "{{articleTitle}}" or "Read: {{articleTitle}}":
		// quote the whole thing.
		return prefix + yamlString(substitute(trimmed, variables));
	}

	// The template has its own quotes or a list: escape each placeholder for
	// the spot it sits in.
	return (
		prefix +
		substitute(value, variables, (raw, offset) => {
			const state = quoteStateAt(value, offset);
			if (state === "double") {
				return escapeYamlDoubleQuoted(raw);
			}
			if (state === "single") {
				return escapeYamlSingleQuoted(raw);
			}
			return yamlString(raw);
		})
	);
}

/**
 * Split a template into its frontmatter lines (between the opening and
 * closing "---") and the rest. Returns null when it has no frontmatter.
 */
function splitFrontmatter(
	template: string
): { open: string; lines: string[]; rest: string } | null {
	const lines = template.split("\n");
	if (lines[0].replace(/^\uFEFF/, "").trimEnd() !== "---") {
		return null;
	}
	for (let i = 1; i < lines.length; i++) {
		const line = lines[i].trimEnd();
		if (line === "---" || line === "...") {
			return {
				open: lines[0],
				lines: lines.slice(1, i),
				rest: lines.slice(i).join("\n"),
			};
		}
	}
	return null;
}

export function renderNoteTemplate(
	template: string,
	variables: Record<string, string>
): string {
	const parts = splitFrontmatter(template);
	if (!parts) {
		return substitute(template, variables);
	}
	const frontmatter = parts.lines.map((line) =>
		renderFrontmatterLine(line, variables)
	);
	return [parts.open, ...frontmatter, substitute(parts.rest, variables)].join(
		"\n"
	);
}
