import { describe, expect, it } from "vitest";
import {
	assertSafeUserRegexPattern,
	compileUserRegex,
	MAX_USER_REGEX_HAYSTACK,
	searchWithUserRegex,
} from "../src/utils/safe-regexp.ts";

describe("safe-regexp", () => {
	it("rejects nested quantifiers", () => {
		expect(() => assertSafeUserRegexPattern("(.*)+")).toThrow(/nested|unbounded/i);
	});

	it("compiles benign patterns", () => {
		const re = compileUserRegex("fix-\\d+");
		expect(searchWithUserRegex(re, "try fix-13 here")).toBe(4);
	});

	it("caps haystack length", () => {
		const re = compileUserRegex("z");
		const haystack = `${"a".repeat(MAX_USER_REGEX_HAYSTACK + 10)}z`;
		expect(searchWithUserRegex(re, haystack)).toBe(-1);
	});
});
