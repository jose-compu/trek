/**
 * Shared diff computation utilities for the edit tool.
 * Used by both edit.ts (for execution) and tool-execution.ts (for preview rendering).
 */

import * as Diff from "diff";
import { constants } from "fs";
import { access, readFile } from "fs/promises";
import { resolveToCwd } from "./path-utils.ts";

export function detectLineEnding(content: string): "\r\n" | "\n" {
	const crlfIdx = content.indexOf("\r\n");
	const lfIdx = content.indexOf("\n");
	if (lfIdx === -1) return "\n";
	if (crlfIdx === -1) return "\n";
	return crlfIdx < lfIdx ? "\r\n" : "\n";
}

export function normalizeToLF(text: string): string {
	return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

export function restoreLineEndings(text: string, ending: "\r\n" | "\n"): string {
	return ending === "\r\n" ? text.replace(/\n/g, "\r\n") : text;
}

/**
 * Normalize text for fuzzy matching. Applies progressive transformations:
 * - Strip trailing whitespace from each line
 * - Normalize smart quotes to ASCII equivalents
 * - Normalize Unicode dashes/hyphens to ASCII hyphen
 * - Normalize special Unicode spaces to regular space
 */
export function normalizeForFuzzyMatch(text: string): string {
	return (
		text
			.normalize("NFKC")
			// Strip trailing whitespace per line
			.split("\n")
			.map((line) => line.trimEnd())
			.join("\n")
			// Smart single quotes → '
			.replace(/[\u2018\u2019\u201A\u201B]/g, "'")
			// Smart double quotes → "
			.replace(/[\u201C\u201D\u201E\u201F]/g, '"')
			// Various dashes/hyphens → -
			// U+2010 hyphen, U+2011 non-breaking hyphen, U+2012 figure dash,
			// U+2013 en-dash, U+2014 em-dash, U+2015 horizontal bar, U+2212 minus
			.replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, "-")
			// Special spaces → regular space
			// U+00A0 NBSP, U+2002-U+200A various spaces, U+202F narrow NBSP,
			// U+205F medium math space, U+3000 ideographic space
			.replace(/[\u00A0\u2002-\u200A\u202F\u205F\u3000]/g, " ")
	);
}

export interface FuzzyMatchResult {
	/** Whether a match was found */
	found: boolean;
	/** The index where the match starts (in the content that should be used for replacement) */
	index: number;
	/** Length of the matched text */
	matchLength: number;
	/** Whether unicode/trailing-whitespace fuzzy matching was used (false = exact or line-span) */
	usedFuzzyMatch: boolean;
	/**
	 * The content to use for replacement operations.
	 * When exact or line-span match: original content. When fuzzy match: normalized content.
	 */
	contentForReplacement: string;
	/** How the match was found. `lineSpan` and `anchor` stay in original content space. */
	kind?: "exact" | "fuzzy" | "lineSpan" | "anchor";
}

export interface Edit {
	oldText: string;
	newText: string;
	replaceAll?: boolean;
}

interface MatchedEdit {
	editIndex: number;
	matchIndex: number;
	matchLength: number;
	newText: string;
}

export interface AppliedEditsResult {
	baseContent: string;
	newContent: string;
	/** True when every replacement already matched the file. */
	unchanged?: boolean;
}

export function unchangedEditMessage(path: string): string {
	return `No change needed in ${path}. The matched text already equals the replacement. Continue with the next step. Do not rewrite the file.`;
}

/**
 * Find oldText in content, trying exact match first, then fuzzy match.
 * When fuzzy matching is used, the returned contentForReplacement is the
 * fuzzy-normalized version of the content (trailing whitespace stripped,
 * Unicode quotes/dashes normalized to ASCII).
 */
export function fuzzyFindText(content: string, oldText: string): FuzzyMatchResult {
	// Try exact match first
	const exactIndex = content.indexOf(oldText);
	if (exactIndex !== -1) {
		return {
			found: true,
			index: exactIndex,
			matchLength: oldText.length,
			usedFuzzyMatch: false,
			contentForReplacement: content,
			kind: "exact",
		};
	}

	// Try fuzzy match - work entirely in normalized space
	const fuzzyContent = normalizeForFuzzyMatch(content);
	const fuzzyOldText = normalizeForFuzzyMatch(oldText);
	const fuzzyIndex = fuzzyContent.indexOf(fuzzyOldText);

	if (fuzzyIndex !== -1) {
		// When fuzzy matching, we work in the normalized space for replacement.
		// This means the output will have normalized whitespace/quotes/dashes,
		// which is acceptable since we're fixing minor formatting differences anyway.
		return {
			found: true,
			index: fuzzyIndex,
			matchLength: fuzzyOldText.length,
			usedFuzzyMatch: true,
			contentForReplacement: fuzzyContent,
			kind: "fuzzy",
		};
	}

	const MAX_LINES_FOR_LINE_SPAN = 12_000;
	const lineSpan =
		content.split("\n").length <= MAX_LINES_FOR_LINE_SPAN ? findUniqueLineSpan(content, oldText) : undefined;
	if (lineSpan) {
		return {
			found: true,
			index: lineSpan.index,
			matchLength: lineSpan.matchLength,
			usedFuzzyMatch: false,
			contentForReplacement: content,
			kind: "lineSpan",
		};
	}

	return {
		found: false,
		index: -1,
		matchLength: 0,
		usedFuzzyMatch: false,
		contentForReplacement: content,
	};
}

function lineMatchKey(line: string): string {
	return normalizeForFuzzyMatch(line)
		.trimStart()
		.replace(/[ \t]+/g, " ")
		.replace(/'/g, '"');
}

const COPIED_LINE_NUMBER = /^[ \t]*\d{1,6}[ \t]*[|:][ \t]?/;

/** Drop `12|` or `12:` prefixes when the model copied a numbered listing into oldText. */
export function stripCopiedLineNumbers(oldText: string): string {
	const lines = oldText.split("\n");
	const nonempty = lines.filter((line) => line.trim().length > 0);
	if (nonempty.length === 0) {
		return oldText;
	}
	const prefixed = nonempty.filter((line) => COPIED_LINE_NUMBER.test(line));
	if (prefixed.length * 2 < nonempty.length) {
		return oldText;
	}
	return lines.map((line) => line.replace(COPIED_LINE_NUMBER, "")).join("\n");
}

function needleLineKeys(oldText: string): string[] {
	const lines = oldText.split("\n").map(lineMatchKey);
	if (lines.length > 1 && lines[lines.length - 1] === "") {
		lines.pop();
	}
	return lines;
}

function lineStartOffsets(content: string): { lines: string[]; starts: number[] } {
	const lines = content.split("\n");
	const starts: number[] = [];
	let offset = 0;
	for (let i = 0; i < lines.length; i++) {
		starts.push(offset);
		offset += lines[i].length;
		if (i < lines.length - 1) {
			offset += 1;
		}
	}
	return { lines, starts };
}

function collectLineSpans(content: string, oldText: string): Array<{ index: number; matchLength: number }> {
	const needle = needleLineKeys(oldText);
	if (needle.length === 0 || needle.every((line) => line.length === 0)) {
		return [];
	}

	const { lines, starts } = lineStartOffsets(content);
	const keys = lines.map(lineMatchKey);
	const spans: Array<{ index: number; matchLength: number }> = [];

	for (let i = 0; i <= keys.length - needle.length; i++) {
		let matched = true;
		for (let j = 0; j < needle.length; j++) {
			if (keys[i + j] !== needle[j]) {
				matched = false;
				break;
			}
		}
		if (!matched) {
			continue;
		}

		const last = i + needle.length - 1;
		let end = starts[last] + lines[last].length;
		if (oldText.endsWith("\n") && last < lines.length - 1) {
			end += 1;
		}
		spans.push({ index: starts[i], matchLength: end - starts[i] });
	}

	return spans;
}

function findUniqueLineSpan(content: string, oldText: string): { index: number; matchLength: number } | undefined {
	const spans = collectLineSpans(content, oldText);
	if (spans.length !== 1) {
		return undefined;
	}
	return spans[0];
}

function orderedLineOverlap(needle: string[], keys: string[], start: number, end: number): number {
	let matched = 2;
	let cursor = start + 1;
	for (let index = 1; index < needle.length - 1; index++) {
		while (cursor < end && keys[cursor] !== needle[index]) {
			cursor++;
		}
		if (cursor >= end) {
			break;
		}
		matched++;
		cursor++;
	}
	return matched;
}

/**
 * Locate a block whose first and last lines still bound it after the middle drifted.
 * The first line must be unique. The closing line must fall in a window near the
 * size of oldText, so a short stale snippet cannot replace a much larger region.
 */
function findAnchoredBlock(content: string, oldText: string): { index: number; matchLength: number } | undefined {
	const needle = needleLineKeys(oldText).filter((line) => line.length > 0);
	if (needle.length < 3) {
		return undefined;
	}
	const startKey = needle[0];
	const endKey = needle[needle.length - 1];
	if (startKey.length < 12 || endKey.length === 0) {
		return undefined;
	}

	const { lines, starts } = lineStartOffsets(content);
	const keys = lines.map(lineMatchKey);
	const startHits: number[] = [];
	for (let i = 0; i < keys.length; i++) {
		if (keys[i] === startKey) {
			startHits.push(i);
		}
	}
	if (startHits.length !== 1) {
		return undefined;
	}

	const start = startHits[0];
	if (needle.length === 3) {
		const anchorSpan = (end: number): { index: number; matchLength: number } | undefined => {
			if (end >= lines.length || keys[end] !== endKey) {
				return undefined;
			}
			let endOffset = starts[end] + lines[end].length;
			if (oldText.endsWith("\n") && end < lines.length - 1) {
				endOffset += 1;
			}
			return { index: starts[start], matchLength: endOffset - starts[start] };
		};

		const distance2 = anchorSpan(start + 2);
		if (distance2) {
			return distance2;
		}

		const end = start + 3;
		if (end >= lines.length || keys[end] !== endKey) {
			return undefined;
		}
		let hasBlankBetween = false;
		for (let i = start + 1; i < end; i++) {
			if (keys[i] === "") {
				hasBlankBetween = true;
				break;
			}
		}
		if (!hasBlankBetween) {
			return undefined;
		}
		return anchorSpan(end);
	}
	const minSpan = Math.max(4, Math.floor(needle.length * 0.5));
	const maxSpan = Math.ceil(needle.length * 2);
	const lastAllowed = Math.min(lines.length - 1, start + maxSpan - 1);
	const candidates: Array<{ end: number; score: number; distance: number }> = [];

	for (let end = start + minSpan - 1; end <= lastAllowed; end++) {
		if (keys[end] !== endKey) {
			continue;
		}
		candidates.push({
			end,
			score: orderedLineOverlap(needle, keys, start, end),
			distance: Math.abs(end - start + 1 - needle.length),
		});
	}
	if (candidates.length === 0) {
		return undefined;
	}

	candidates.sort((left, right) => right.score - left.score || left.distance - right.distance);
	const best = candidates[0];
	const rival = candidates[1];
	if (rival && rival.score === best.score && rival.distance === best.distance) {
		return undefined;
	}

	const end = best.end;
	let endOffset = starts[end] + lines[end].length;
	if (oldText.endsWith("\n") && end < lines.length - 1) {
		endOffset += 1;
	}
	return { index: starts[start], matchLength: endOffset - starts[start] };
}

function leadingWhitespace(line: string): string {
	return /^[ \t]*/.exec(line)?.[0] ?? "";
}

/**
 * Edit matching ignores indentation, so a model may quote a block with spaces when the
 * file uses tabs, or drop the enclosing indent entirely. Writing newText as sent would then
 * break the file's indentation. Map newText indents through the indents seen on the paired
 * oldText and file lines. Lines whose indent cannot be mapped are left as sent.
 */
export function reindentReplacement(oldText: string, matchedText: string, newText: string): string {
	const oldLines = oldText.split("\n");
	const fileLines = matchedText.split("\n");
	if (oldLines.length !== fileLines.length) {
		return newText;
	}
	const map = new Map<string, string>();
	for (let i = 0; i < oldLines.length; i++) {
		if (oldLines[i].trim().length === 0 || fileLines[i].trim().length === 0) {
			continue;
		}
		const from = leadingWhitespace(oldLines[i]);
		const to = leadingWhitespace(fileLines[i]);
		const known = map.get(from);
		if (known !== undefined && known !== to) {
			return newText;
		}
		map.set(from, to);
	}
	if (map.size === 0 || [...map].every(([from, to]) => from === to)) {
		return newText;
	}

	const pairs = [...map].sort((left, right) => left[0].length - right[0].length);
	const [baseFrom, baseTo] = pairs[0];
	let stepFrom: string | undefined;
	let stepTo: string | undefined;
	for (const [from, to] of pairs.slice(1)) {
		if (from.startsWith(baseFrom) && to.startsWith(baseTo) && to.length > baseTo.length) {
			stepFrom = from.slice(baseFrom.length);
			stepTo = to.slice(baseTo.length);
			break;
		}
	}
	if (stepFrom === undefined && baseFrom.length > 0 && baseTo.length > 0) {
		if (/^ +$/.test(baseFrom) && /^\t+$/.test(baseTo) && baseFrom.length % baseTo.length === 0) {
			stepFrom = " ".repeat(baseFrom.length / baseTo.length);
			stepTo = "\t";
		} else if (/^\t+$/.test(baseFrom) && /^ +$/.test(baseTo) && baseTo.length % baseFrom.length === 0) {
			stepFrom = "\t";
			stepTo = " ".repeat(baseTo.length / baseFrom.length);
		}
	}
	const repeatsOf = (text: string, unit: string | undefined): number | undefined => {
		if (text.length === 0) return 0;
		if (!unit || text.length % unit.length !== 0 || unit.repeat(text.length / unit.length) !== text) {
			return undefined;
		}
		return text.length / unit.length;
	};
	const baseLevels = repeatsOf(baseFrom, stepFrom);
	const levelAligned = baseLevels !== undefined && stepTo !== undefined && stepTo.repeat(baseLevels) === baseTo;

	return newText
		.split("\n")
		.map((line) => {
			if (line.trim().length === 0) {
				return line;
			}
			const indent = leadingWhitespace(line);
			const body = line.slice(indent.length);
			const mapped = map.get(indent);
			if (mapped !== undefined) {
				return mapped + body;
			}
			if (indent.startsWith(baseFrom)) {
				const rest = indent.slice(baseFrom.length);
				const levels = repeatsOf(rest, stepFrom);
				return baseTo + (levels !== undefined && stepTo !== undefined ? stepTo.repeat(levels) : rest) + body;
			}
			if (levelAligned) {
				const levels = repeatsOf(indent, stepFrom);
				if (levels !== undefined && stepTo !== undefined) {
					return stepTo.repeat(levels) + body;
				}
			}
			return line;
		})
		.join("\n");
}

const ELISION_LINE = /^\s*(?:(?:\/\/|#|--|\/\*|<!--|\*)\s*(?:\.{3}|\u2026)[^\n]{0,60}|(?:\.{3}|\u2026))\s*$/;

function elisionIndexes(lines: string[]): number[] {
	const hits: number[] = [];
	for (let i = 0; i < lines.length; i++) {
		if (ELISION_LINE.test(lines[i])) {
			hits.push(i);
		}
	}
	return hits;
}

/**
 * oldText that skips unchanged lines with a single `...` (or `// ...`) line. The lines before
 * and after the marker must each match the file, the head uniquely, with the tail within a
 * bounded window. newText must keep the marker so the skipped lines are preserved verbatim.
 */
function findElidedEdit(
	content: string,
	oldText: string,
	newText: string,
): { index: number; matchLength: number; newText: string } | { error: string } | undefined {
	const oldLines = oldText.split("\n");
	const oldMarks = elisionIndexes(oldLines);
	if (oldMarks.length !== 1) {
		return undefined;
	}
	const mark = oldMarks[0];
	const head = oldLines.slice(0, mark);
	const tail = oldLines.slice(mark + 1);
	if (!head.some((line) => line.trim()) || !tail.some((line) => line.trim())) {
		return undefined;
	}
	const headSpans = collectLineSpans(content, `${head.join("\n")}\n`);
	if (headSpans.length !== 1) {
		return undefined;
	}
	const headSpan = headSpans[0];
	const headEnd = headSpan.index + headSpan.matchLength;
	const MAX_SKIPPED_LINES = 2000;
	const tailSpan = collectLineSpans(content, tail.join("\n")).find((span) => span.index >= headEnd);
	if (!tailSpan) {
		return undefined;
	}
	const middle = content.slice(headEnd, tailSpan.index);
	if (middle.split("\n").length - 1 > MAX_SKIPPED_LINES) {
		return undefined;
	}
	const newLines = newText.split("\n");
	const newMarks = elisionIndexes(newLines);
	if (newMarks.length !== 1) {
		return {
			error: "oldText skips lines with a `...` line. Keep the same `...` line in newText to leave those lines as they are, or quote the full block. Do not rewrite the file.",
		};
	}
	const newHead = newLines.slice(0, newMarks[0]);
	const newTail = newLines.slice(newMarks[0] + 1).join("\n");
	const headText = newHead.length > 0 ? `${newHead.join("\n")}\n` : "";
	return {
		index: headSpan.index,
		matchLength: tailSpan.index + tailSpan.matchLength - headSpan.index,
		newText: headText + middle + newTail,
	};
}

/** Where the quoted block stops matching the file: the first differing line after the longest matching prefix. */
function firstMismatchHint(content: string, oldText: string): string | undefined {
	const needleRaw = oldText.split("\n");
	if (needleRaw.length > 1 && needleRaw[needleRaw.length - 1] === "") {
		needleRaw.pop();
	}
	if (needleRaw.length < 2) {
		return undefined;
	}
	const needle = needleRaw.map(lineMatchKey);
	if (needle[0].length === 0) {
		return undefined;
	}
	const lines = content.split("\n");
	const keys = lines.map(lineMatchKey);
	let best: { start: number; matched: number } | undefined;
	let ties = 0;
	for (let i = 0; i < keys.length; i++) {
		if (keys[i] !== needle[0]) {
			continue;
		}
		let matched = 1;
		while (matched < needle.length && i + matched < keys.length && keys[i + matched] === needle[matched]) {
			matched++;
		}
		if (!best || matched > best.matched) {
			best = { start: i, matched };
			ties = 0;
		} else if (matched === best.matched) {
			ties++;
		}
	}
	if (!best || ties > 0 || best.matched >= needle.length) {
		return undefined;
	}
	const fileLine = best.start + best.matched;
	const expected = needleRaw[best.matched];
	const actual = fileLine < lines.length ? lines[fileLine] : "<end of file>";
	return `oldText matches L${best.start + 1}-L${fileLine} but line ${best.matched + 1} differs.\n  expected: ${expected}\n  L${fileLine + 1}| ${actual}`;
}

/**
 * True when oldText is gone and a distinctive newText already sits in the file once,
 * which means this edit was applied earlier (for example a retried call).
 */
function looksAlreadyApplied(content: string, oldText: string, newText: string): boolean {
	const replacement = newText.trim();
	if (replacement.length < 20 || replacement.split("\n").length < 2) {
		return false;
	}
	if (normalizeForFuzzyMatch(oldText).includes(normalizeForFuzzyMatch(replacement))) {
		return false;
	}
	const exact = content.split(newText).length - 1;
	if (exact === 1) {
		return true;
	}
	return exact === 0 && collectLineSpans(content, newText).length === 1;
}

function oldTextForMatch(content: string, oldText: string): string {
	if (fuzzyFindText(content, oldText).found || findAnchoredBlock(content, oldText)) {
		return oldText;
	}
	const stripped = stripCopiedLineNumbers(oldText);
	if (stripped !== oldText && (fuzzyFindText(content, stripped).found || findAnchoredBlock(content, stripped))) {
		return stripped;
	}
	return oldText;
}

/** True when a cached edit would still change the file. An already-matching replacement does not. */
export function editStillNeeded(content: string, edits: Edit[]): boolean {
	if (!Array.isArray(edits) || edits.length === 0) {
		return true;
	}
	const normalized = normalizeToLF(stripBom(content).text);
	try {
		return applyEditsToNormalizedContent(normalized, edits, "").unchanged !== true;
	} catch (error) {
		const message = error instanceof Error ? error.message : "";
		return !message.includes("Could not find");
	}
}

function collectAllMatches(
	content: string,
	oldText: string,
	kind: "exact" | "fuzzy" | "lineSpan" | "anchor" | undefined,
): Array<{ index: number; matchLength: number }> {
	if (kind === "lineSpan") {
		return collectLineSpans(content, oldText);
	}
	if (kind === "anchor") {
		const span = findAnchoredBlock(content, oldText);
		return span ? [span] : [];
	}
	const haystack = kind === "fuzzy" ? normalizeForFuzzyMatch(content) : content;
	const needle = kind === "fuzzy" ? normalizeForFuzzyMatch(oldText) : oldText;
	if (needle.length === 0) {
		return [];
	}
	const spans: Array<{ index: number; matchLength: number }> = [];
	let from = 0;
	while (from <= haystack.length - needle.length) {
		const index = haystack.indexOf(needle, from);
		if (index === -1) {
			break;
		}
		spans.push({ index, matchLength: needle.length });
		from = index + needle.length;
	}
	return spans;
}

function similarLineHint(content: string, oldText: string): { line: number; text: string } | undefined {
	const tokens = [
		...new Set(
			oldText
				.split(/\s+/)
				.map((part) => part.trim())
				.filter((part) => part.length >= 4),
		),
	].sort((left, right) => right.length - left.length);
	const lines = content.split("\n");
	let best: { firstHit: number; count: number } | undefined;
	for (const token of tokens) {
		let firstHit = -1;
		let count = 0;
		for (let i = 0; i < lines.length; i++) {
			if (!lines[i].includes(token)) {
				continue;
			}
			if (firstHit === -1) {
				firstHit = i;
			}
			count++;
		}
		if (count === 0) {
			continue;
		}
		if (!best || count < best.count) {
			best = { firstHit, count };
		}
		if (count === 1) {
			break;
		}
	}
	if (!best) {
		return undefined;
	}
	const start = best.firstHit;
	const end = Math.min(lines.length, start + 4);
	const window = lines.slice(start, end).map((line, offset) => `  ${start + offset + 1}| ${line}`);
	return { line: start + 1, text: window.join("\n") };
}

/** Strip UTF-8 BOM if present, return both the BOM (if any) and the text without it */
export function stripBom(content: string): { bom: string; text: string } {
	return content.startsWith("\uFEFF") ? { bom: "\uFEFF", text: content.slice(1) } : { bom: "", text: content };
}

function countOccurrences(content: string, oldText: string): number {
	const fuzzyContent = normalizeForFuzzyMatch(content);
	const fuzzyOldText = normalizeForFuzzyMatch(oldText);
	return fuzzyContent.split(fuzzyOldText).length - 1;
}

function getNotFoundError(
	path: string,
	editIndex: number,
	totalEdits: number,
	content: string,
	oldText: string,
): Error {
	const mismatch = firstMismatchHint(content, oldText);
	const similar = similarLineHint(content, oldText);
	const where = similar ? ` (nearest L${similar.line})` : "";
	const hint = "Re-read and retry with those lines. Do not rewrite the file.";
	const prefix =
		totalEdits === 1
			? `Could not find the exact text in ${path}${where}. ${hint}`
			: `Could not find edits[${editIndex}] in ${path}${where}. ${hint}`;
	const details = [similar?.text, mismatch].filter((part): part is string => Boolean(part));
	return new Error(details.length > 0 ? `${prefix}\n${details.join("\n")}` : prefix);
}

function getDuplicateError(path: string, editIndex: number, totalEdits: number, occurrences: number): Error {
	const hint =
		"Add more context to oldText, or set replaceAll true to change every occurrence. Do not rewrite the file.";
	if (totalEdits === 1) {
		return new Error(`Found ${occurrences} occurrences of the text in ${path}. ${hint}`);
	}
	return new Error(`Found ${occurrences} occurrences of edits[${editIndex}] in ${path}. ${hint}`);
}

/** `"version":` or `version:` when that property occurs on exactly one line. */
function propertyKey(line: string): string | undefined {
	const json = /^\s*"([^"]+)"\s*:/.exec(line);
	if (json) return json[1];
	const plain = /^\s*([A-Za-z_][\w.-]*)\s*:/.exec(line);
	return plain?.[1];
}

/**
 * An empty oldText with a one-line property replacement targets that property
 * when the file contains it once. The current line becomes oldText.
 */
function inferUniquePropertyLine(content: string, newText: string): string | undefined {
	const line = newText.endsWith("\n") ? newText.slice(0, -1) : newText;
	if (line.length === 0 || line.includes("\n")) return undefined;
	const key = propertyKey(line);
	if (!key) return undefined;
	const hits = content.split("\n").filter((row) => propertyKey(row) === key);
	return hits.length === 1 ? hits[0] : undefined;
}

function getEmptyOldTextError(path: string, editIndex: number, totalEdits: number, content: string): Error {
	const where =
		totalEdits === 1 ? `oldText was empty in ${path}.` : `edits[${editIndex}].oldText was empty in ${path}.`;
	const head = content
		.split("\n")
		.slice(0, 4)
		.map((line, index) => `  ${index + 1}| ${line}`)
		.join("\n");
	const hint = head
		? `${where} Quote a short unique snippet. Do not send an empty string. Do not rewrite the file.\n${head}`
		: `${where} Quote a short unique snippet. Do not send an empty string. Do not rewrite the file.`;
	return new Error(hint);
}

/**
 * Apply one or more exact-text replacements to LF-normalized content.
 *
 * All edits are matched against the same original content. Replacements are
 * then applied in reverse order so offsets remain stable. If any edit needs
 * fuzzy matching, the operation runs in fuzzy-normalized content space to
 * preserve current single-edit behavior.
 */
export function applyEditsToNormalizedContent(
	normalizedContent: string,
	edits: Edit[],
	path: string,
): AppliedEditsResult {
	const normalizedEdits = edits.map((edit) => ({
		oldText: oldTextForMatch(normalizedContent, normalizeToLF(edit.oldText)),
		newText: normalizeToLF(edit.newText),
		replaceAll: edit.replaceAll === true,
	}));

	for (let i = 0; i < normalizedEdits.length; i++) {
		if (normalizedEdits[i].oldText.length === 0) {
			const inferred = inferUniquePropertyLine(normalizedContent, normalizedEdits[i].newText);
			if (!inferred) {
				throw getEmptyOldTextError(path, i, normalizedEdits.length, normalizedContent);
			}
			normalizedEdits[i].oldText = inferred;
		}
	}

	const initialMatches = normalizedEdits.map((edit) => fuzzyFindText(normalizedContent, edit.oldText));
	const baseContent = initialMatches.some((match) => match.usedFuzzyMatch)
		? normalizeForFuzzyMatch(normalizedContent)
		: normalizedContent;

	const matchedEdits: MatchedEdit[] = [];
	for (let i = 0; i < normalizedEdits.length; i++) {
		const edit = normalizedEdits[i];
		const direct = fuzzyFindText(baseContent, edit.oldText);
		// An oldText that skips lines with `...` must never anchor on its first and last lines:
		// that would silently delete the skipped lines.
		const elides = !direct.found && elisionIndexes(edit.oldText.split("\n")).length > 0;
		const anchored = direct.found || elides ? undefined : findAnchoredBlock(baseContent, edit.oldText);
		if (!direct.found && !anchored) {
			const elided = findElidedEdit(baseContent, edit.oldText, edit.newText);
			if (elided && "error" in elided) {
				throw new Error(
					normalizedEdits.length === 1
						? `Could not apply the edit in ${path}: ${elided.error}`
						: `Could not apply edits[${i}] in ${path}: ${elided.error}`,
				);
			}
			if (elided) {
				matchedEdits.push({
					editIndex: i,
					matchIndex: elided.index,
					matchLength: elided.matchLength,
					newText: elided.newText,
				});
				continue;
			}
			if (looksAlreadyApplied(baseContent, edit.oldText, edit.newText)) {
				continue;
			}
			throw getNotFoundError(path, i, normalizedEdits.length, baseContent, edit.oldText);
		}
		const matchResult: FuzzyMatchResult = anchored
			? {
					found: true,
					index: anchored.index,
					matchLength: anchored.matchLength,
					usedFuzzyMatch: false,
					contentForReplacement: baseContent,
					kind: "anchor",
				}
			: direct;

		const spans = edit.replaceAll
			? collectAllMatches(baseContent, edit.oldText, matchResult.kind)
			: [
					{
						index: matchResult.index,
						matchLength: matchResult.matchLength,
					},
				];
		const occurrences =
			matchResult.kind === "lineSpan"
				? collectLineSpans(baseContent, edit.oldText).length
				: matchResult.kind === "anchor"
					? 1
					: countOccurrences(baseContent, edit.oldText);
		if (!edit.replaceAll && occurrences > 1) {
			throw getDuplicateError(path, i, normalizedEdits.length, occurrences);
		}

		for (const span of spans) {
			const newText =
				matchResult.kind === "lineSpan"
					? reindentReplacement(
							edit.oldText,
							baseContent.slice(span.index, span.index + span.matchLength),
							edit.newText,
						)
					: edit.newText;
			matchedEdits.push({
				editIndex: i,
				matchIndex: span.index,
				matchLength: span.matchLength,
				newText,
			});
		}
	}

	matchedEdits.sort((a, b) => a.matchIndex - b.matchIndex);
	for (let i = 1; i < matchedEdits.length; i++) {
		const previous = matchedEdits[i - 1];
		const current = matchedEdits[i];
		if (previous.matchIndex + previous.matchLength > current.matchIndex) {
			throw new Error(
				`edits[${previous.editIndex}] and edits[${current.editIndex}] overlap in ${path}. Merge them into one edit or target disjoint regions.`,
			);
		}
	}

	let newContent = baseContent;
	for (let i = matchedEdits.length - 1; i >= 0; i--) {
		const edit = matchedEdits[i];
		newContent =
			newContent.substring(0, edit.matchIndex) +
			edit.newText +
			newContent.substring(edit.matchIndex + edit.matchLength);
	}

	if (baseContent === newContent) {
		return { baseContent, newContent, unchanged: true };
	}

	return { baseContent, newContent };
}

/** Generate a standard unified patch. */
export function generateUnifiedPatch(path: string, oldContent: string, newContent: string, contextLines = 4): string {
	return Diff.createTwoFilesPatch(path, path, oldContent, newContent, undefined, undefined, {
		context: contextLines,
		headerOptions: Diff.FILE_HEADERS_ONLY,
	});
}

/**
 * Generate a display-oriented diff string with line numbers and context.
 * Returns both the diff string and the first changed line number (in the new file).
 */
export function generateDiffString(
	oldContent: string,
	newContent: string,
	contextLines = 4,
): { diff: string; firstChangedLine: number | undefined } {
	const parts = Diff.diffLines(oldContent, newContent);
	const output: string[] = [];

	const oldLines = oldContent.split("\n");
	const newLines = newContent.split("\n");
	const maxLineNum = Math.max(oldLines.length, newLines.length);
	const lineNumWidth = String(maxLineNum).length;

	let oldLineNum = 1;
	let newLineNum = 1;
	let lastWasChange = false;
	let firstChangedLine: number | undefined;

	for (let i = 0; i < parts.length; i++) {
		const part = parts[i];
		const raw = part.value.split("\n");
		if (raw[raw.length - 1] === "") {
			raw.pop();
		}

		if (part.added || part.removed) {
			// Capture the first changed line (in the new file)
			if (firstChangedLine === undefined) {
				firstChangedLine = newLineNum;
			}

			// Show the change
			for (const line of raw) {
				if (part.added) {
					const lineNum = String(newLineNum).padStart(lineNumWidth, " ");
					output.push(`+${lineNum} ${line}`);
					newLineNum++;
				} else {
					// removed
					const lineNum = String(oldLineNum).padStart(lineNumWidth, " ");
					output.push(`-${lineNum} ${line}`);
					oldLineNum++;
				}
			}
			lastWasChange = true;
		} else {
			// Context lines - only show a few before/after changes
			const nextPartIsChange = i < parts.length - 1 && (parts[i + 1].added || parts[i + 1].removed);
			const hasLeadingChange = lastWasChange;
			const hasTrailingChange = nextPartIsChange;

			if (hasLeadingChange && hasTrailingChange) {
				if (raw.length <= contextLines * 2) {
					for (const line of raw) {
						const lineNum = String(oldLineNum).padStart(lineNumWidth, " ");
						output.push(` ${lineNum} ${line}`);
						oldLineNum++;
						newLineNum++;
					}
				} else {
					const leadingLines = raw.slice(0, contextLines);
					const trailingLines = raw.slice(raw.length - contextLines);
					const skippedLines = raw.length - leadingLines.length - trailingLines.length;

					for (const line of leadingLines) {
						const lineNum = String(oldLineNum).padStart(lineNumWidth, " ");
						output.push(` ${lineNum} ${line}`);
						oldLineNum++;
						newLineNum++;
					}

					output.push(` ${"".padStart(lineNumWidth, " ")} ...`);
					oldLineNum += skippedLines;
					newLineNum += skippedLines;

					for (const line of trailingLines) {
						const lineNum = String(oldLineNum).padStart(lineNumWidth, " ");
						output.push(` ${lineNum} ${line}`);
						oldLineNum++;
						newLineNum++;
					}
				}
			} else if (hasLeadingChange) {
				const shownLines = raw.slice(0, contextLines);
				const skippedLines = raw.length - shownLines.length;

				for (const line of shownLines) {
					const lineNum = String(oldLineNum).padStart(lineNumWidth, " ");
					output.push(` ${lineNum} ${line}`);
					oldLineNum++;
					newLineNum++;
				}

				if (skippedLines > 0) {
					output.push(` ${"".padStart(lineNumWidth, " ")} ...`);
					oldLineNum += skippedLines;
					newLineNum += skippedLines;
				}
			} else if (hasTrailingChange) {
				const skippedLines = Math.max(0, raw.length - contextLines);
				if (skippedLines > 0) {
					output.push(` ${"".padStart(lineNumWidth, " ")} ...`);
					oldLineNum += skippedLines;
					newLineNum += skippedLines;
				}

				for (const line of raw.slice(skippedLines)) {
					const lineNum = String(oldLineNum).padStart(lineNumWidth, " ");
					output.push(` ${lineNum} ${line}`);
					oldLineNum++;
					newLineNum++;
				}
			} else {
				// Skip these context lines entirely
				oldLineNum += raw.length;
				newLineNum += raw.length;
			}

			lastWasChange = false;
		}
	}

	return { diff: output.join("\n"), firstChangedLine };
}

export interface EditDiffResult {
	diff: string;
	firstChangedLine: number | undefined;
	/** The replacement already matches the file. The TUI does not print a card for this. */
	unchanged?: boolean;
}

export interface EditDiffError {
	error: string;
}

/**
 * Compute the diff for one or more edit operations without applying them.
 * Used for preview rendering in the TUI before the tool executes.
 */
export async function computeEditsDiff(
	path: string,
	edits: Edit[],
	cwd: string,
): Promise<EditDiffResult | EditDiffError> {
	const absolutePath = resolveToCwd(path, cwd);

	try {
		// Check if file exists and is readable
		try {
			await access(absolutePath, constants.R_OK);
		} catch (error: unknown) {
			const errorMessage = error instanceof Error && "code" in error ? `Error code: ${error.code}` : String(error);
			return { error: `Could not edit file: ${path}. ${errorMessage}.` };
		}

		// Read the file
		const rawContent = await readFile(absolutePath, "utf-8");

		// Strip BOM before matching (LLM won't include invisible BOM in oldText)
		const { text: content } = stripBom(rawContent);
		const normalizedContent = normalizeToLF(content);
		const { baseContent, newContent, unchanged } = applyEditsToNormalizedContent(normalizedContent, edits, path);
		if (unchanged) {
			return { diff: "", firstChangedLine: undefined, unchanged: true };
		}

		// Generate the diff
		return generateDiffString(baseContent, newContent);
	} catch (err) {
		return { error: err instanceof Error ? err.message : String(err) };
	}
}

/**
 * Compute the diff for a single edit operation without applying it.
 * Kept as a convenience wrapper for single-edit callers.
 */
export async function computeEditDiff(
	path: string,
	oldText: string,
	newText: string,
	cwd: string,
): Promise<EditDiffResult | EditDiffError> {
	return computeEditsDiff(path, [{ oldText, newText }], cwd);
}
