/**
 * Standalone binaries (`bun build --compile`) must embed highlight.js.
 * A `createRequire(import.meta.url)(...)` load is invisible to bundlers, so compiled Trek
 * crashed with "Cannot find module 'highlight.js/lib/index.js'" on the first code block.
 * esbuild follows the same rule as Bun's bundler (only literal require/import specifiers
 * are embedded), so bundle the module and run it from a directory with no node_modules.
 * Run: npx vitest run test/syntax-highlight-bundle.test.ts --reporter=verbose
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { afterAll, describe, expect, it } from "vitest";

const entry = join(dirname(fileURLToPath(import.meta.url)), "../src/utils/syntax-highlight.ts");
const outDir = mkdtempSync(join(tmpdir(), "trek-hl-bundle-"));

afterAll(() => {
	rmSync(outDir, { recursive: true, force: true });
});

describe("syntax highlight in a bundled binary", () => {
	it("embeds highlight.js and highlights without node_modules", async () => {
		const result = await build({
			entryPoints: [entry],
			bundle: true,
			platform: "node",
			format: "esm",
			write: false,
			logLevel: "silent",
		});
		const code = result.outputFiles[0].text;
		expect(code).toContain("registerLanguage");

		const outFile = join(outDir, "syntax-highlight.mjs");
		// esbuild's ESM output needs a `require` for bundled CommonJS, as Bun provides one.
		writeFileSync(
			outFile,
			`import { createRequire as __cr } from "node:module";\nconst require = __cr(import.meta.url);\n${code}`,
		);
		const mod = (await import(pathToFileURL(outFile).href)) as typeof import("../src/utils/syntax-highlight.ts");
		expect(mod.supportsLanguage("typescript")).toBe(true);
		expect(mod.highlight("const x = 1;", { language: "javascript", theme: { keyword: (s) => `[${s}]` } })).toBe(
			"[const] x = 1;",
		);
	});
});
