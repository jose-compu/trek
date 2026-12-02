import { createRequire } from "node:module";
import { decodeHtmlEntityAt } from "./html.ts";

interface Hljs {
	highlight(code: string, options: { language: string; ignoreIllegals?: boolean }): { value: string };
	highlightAuto(code: string, languageSubset?: string[]): { value: string };
	getLanguage(name: string): unknown;
}

let hljs: Hljs | undefined;

/**
 * Load highlight.js on first use (keeps it off the CLI cold start).
 *
 * The literal `require("highlight.js/lib/index.js")` must stay in the source: bundlers
 * (`bun build --compile`, esbuild) only embed modules they can see as a plain
 * `require("...")`/`import`. A `createRequire(import.meta.url)(...)` call is opaque to
 * them, so standalone binaries shipped without highlight.js and crashed with
 * "Cannot find module 'highlight.js/lib/index.js'" on the first highlighted code block.
 * In a bundle `require` is defined; under plain Node ESM it is not, so fall back to
 * `createRequire`, which resolves from node_modules.
 */
function loadHighlightJs(): Hljs & { default?: Hljs } {
	if (typeof require === "function") {
		return require("highlight.js/lib/index.js");
	}
	return createRequire(import.meta.url)("highlight.js/lib/index.js");
}

function getHljs(): Hljs {
	if (!hljs) {
		const required = loadHighlightJs();
		hljs = required.default ?? required;
	}
	return hljs;
}

export type HighlightFormatter = (text: string) => string;
export type HighlightTheme = Partial<Record<string, HighlightFormatter>>;

export interface HighlightOptions {
	language?: string;
	ignoreIllegals?: boolean;
	languageSubset?: string[];
	theme?: HighlightTheme;
}

const SPAN_CLOSE = "</span>";
const HIGHLIGHT_CLASS_PREFIX = "hljs-";

function getScopeFromSpanTag(tag: string): string | undefined {
	const match = /\sclass\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(tag);
	const classValue = match?.[1] ?? match?.[2];
	if (!classValue) {
		return undefined;
	}

	for (const className of classValue.split(/\s+/)) {
		if (className.startsWith(HIGHLIGHT_CLASS_PREFIX)) {
			return className.slice(HIGHLIGHT_CLASS_PREFIX.length);
		}
	}

	return undefined;
}

function getScopeFormatter(scope: string, theme: HighlightTheme): HighlightFormatter | undefined {
	const exact = theme[scope];
	if (exact) {
		return exact;
	}

	const dotIndex = scope.indexOf(".");
	if (dotIndex !== -1) {
		const prefixFormatter = theme[scope.slice(0, dotIndex)];
		if (prefixFormatter) {
			return prefixFormatter;
		}
	}

	const dashIndex = scope.indexOf("-");
	if (dashIndex !== -1) {
		const prefixFormatter = theme[scope.slice(0, dashIndex)];
		if (prefixFormatter) {
			return prefixFormatter;
		}
	}

	return undefined;
}

function getActiveFormatter(scopes: Array<string | undefined>, theme: HighlightTheme): HighlightFormatter | undefined {
	for (let i = scopes.length - 1; i >= 0; i--) {
		const scope = scopes[i];
		if (!scope) {
			continue;
		}
		const formatter = getScopeFormatter(scope, theme);
		if (formatter) {
			return formatter;
		}
	}
	return theme.default;
}

function isSpanOpenTagStart(html: string, index: number): boolean {
	if (!html.startsWith("<span", index)) {
		return false;
	}
	const nextChar = html[index + "<span".length];
	return nextChar === ">" || nextChar === " " || nextChar === "\t" || nextChar === "\n" || nextChar === "\r";
}

export function renderHighlightedHtml(html: string, theme: HighlightTheme = {}): string {
	let output = "";
	let textBuffer = "";
	const scopes: Array<string | undefined> = [];

	const flushText = () => {
		if (!textBuffer) {
			return;
		}
		const formatter = getActiveFormatter(scopes, theme);
		output += formatter ? formatter(textBuffer) : textBuffer;
		textBuffer = "";
	};

	let index = 0;
	while (index < html.length) {
		if (isSpanOpenTagStart(html, index)) {
			const tagEndIndex = html.indexOf(">", index + 5);
			if (tagEndIndex !== -1) {
				flushText();
				const tag = html.slice(index, tagEndIndex + 1);
				const scope = getScopeFromSpanTag(tag);
				scopes.push(scope);
				index = tagEndIndex + 1;
				continue;
			}
		}

		if (html.startsWith(SPAN_CLOSE, index)) {
			flushText();
			if (scopes.length > 0) {
				scopes.pop();
			}
			index += SPAN_CLOSE.length;
			continue;
		}

		if (html[index] === "&") {
			const decoded = decodeHtmlEntityAt(html, index);
			if (decoded) {
				textBuffer += decoded.text;
				index += decoded.length;
				continue;
			}
		}

		textBuffer += html[index];
		index++;
	}

	flushText();
	return output;
}

const MAX_HIGHLIGHT_CHARS = 65_536;

export function highlight(code: string, options: HighlightOptions = {}): string {
	if (code.length > MAX_HIGHLIGHT_CHARS) {
		const theme = options.theme;
		const defaultFmt = theme?.default;
		return defaultFmt
			? code
					.split("\n")
					.map((line) => defaultFmt(line))
					.join("\n")
			: code;
	}
	const engine = getHljs();
	const html = options.language
		? engine.highlight(code, {
				language: options.language,
				ignoreIllegals: options.ignoreIllegals,
			}).value
		: engine.highlightAuto(code, options.languageSubset).value;
	return renderHighlightedHtml(html, options.theme);
}

export function supportsLanguage(name: string): boolean {
	return getHljs().getLanguage(name) !== undefined;
}
