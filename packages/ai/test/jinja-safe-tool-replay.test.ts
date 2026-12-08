import { describe, expect, it } from "vitest";
import { jinjaSafeJsonValue, jinjaSafeToolCallArgumentsString } from "../src/utils/jinja-safe-tool-replay.ts";

describe("jinjaSafeToolCallArgumentsString", () => {
	it("stringifies numbers and encodes edits arrays as JSON strings", () => {
		const raw = jinjaSafeToolCallArgumentsString({
			path: "index.html",
			edits: [{ oldText: "<body>", newText: '<body>\n  <input id="result">' }],
			offset: 0,
			limit: 80,
		});
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		expect(parsed.offset).toBe("0");
		expect(parsed.limit).toBe("80");
		expect(typeof parsed.edits).toBe("string");
		expect(JSON.parse(parsed.edits as string)).toEqual([
			{ oldText: "<body>", newText: '<body>\n  <input id="result">' },
		]);
	});

	it("does not leave top-level arrays in output JSON", () => {
		const out = jinjaSafeJsonValue({ items: [1, { nested: 2 }] }) as Record<string, unknown>;
		expect(typeof out.items).toBe("string");
		expect(() => JSON.parse(out.items as string)).not.toThrow();
	});
});
