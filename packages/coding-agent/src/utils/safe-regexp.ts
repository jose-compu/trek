/**
 * Guardrails for user-supplied RegExp patterns (session `re:` search, /patterns redact).
 * V8 has no regex timeout; reject risky patterns and cap the searched haystack.
 */

export const MAX_USER_REGEX_PATTERN_LEN = 200;

/** Max characters scanned with a user regex (session transcript search). */
export const MAX_USER_REGEX_HAYSTACK = 500_000;

const NESTED_QUANTIFIER = /\([^)]*[+*][^)]*\)[+*{]|(\.\*){2,}|(\.\+){2,}|\[[^\]]*\\s\\S[^\]]*\][+*]/;

export function assertSafeUserRegexPattern(pattern: string): void {
	const trimmed = pattern.trim();
	if (!trimmed) {
		throw new Error("regex pattern must not be empty");
	}
	if (trimmed.length > MAX_USER_REGEX_PATTERN_LEN) {
		throw new Error(`regex pattern must be ${MAX_USER_REGEX_PATTERN_LEN} characters or fewer`);
	}
	if (NESTED_QUANTIFIER.test(trimmed)) {
		throw new Error("regex pattern uses nested or unbounded quantifiers");
	}
}

export function compileUserRegex(pattern: string, flags = "i"): RegExp {
	assertSafeUserRegexPattern(pattern);
	return new RegExp(pattern, flags);
}

/** `String.prototype.search` with a bounded haystack. Resets `lastIndex` when the `g` flag is set. */
export function searchWithUserRegex(regex: RegExp, haystack: string, maxChars = MAX_USER_REGEX_HAYSTACK): number {
	const slice = haystack.length > maxChars ? haystack.slice(0, maxChars) : haystack;
	if (regex.global) {
		regex.lastIndex = 0;
	}
	return slice.search(regex);
}
