/**
 * #264: recurrent edit oldText mismatches (read, fail, read, retry).
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyEditsToNormalizedContent, reindentReplacement } from "../src/core/tools/edit-diff.ts";
import { createEditTool } from "../src/index.ts";

const editTool = createEditTool(process.cwd());

function text(result: { content: Array<{ type: string; text?: string }> }): string {
	return result.content.map((part) => part.text ?? "").join("\n");
}

describe("edit mismatch recovery (#264)", () => {
	let dir: string;
	beforeEach(() => {
		dir = join(tmpdir(), `trek-edit-264-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		mkdirSync(dir, { recursive: true });
	});
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	it("keeps the file's tab indentation when oldText used spaces", () => {
		const content = "class A {\n\tm() {\n\t\treturn 1;\n\t}\n}\n";
		const { newContent } = applyEditsToNormalizedContent(
			content,
			[
				{
					oldText: "    m() {\n        return 1;\n    }",
					newText: "    m() {\n        const x = 2;\n        return x;\n    }",
				},
			],
			"a.ts",
		);
		expect(newContent).toBe("class A {\n\tm() {\n\t\tconst x = 2;\n\t\treturn x;\n\t}\n}\n");
	});

	it("restores the enclosing indent when oldText dropped it", () => {
		const content = "def run():\n    if ok:\n        go()\n    done()\n";
		const { newContent } = applyEditsToNormalizedContent(
			content,
			[{ oldText: "if ok:\n    go()\n", newText: "if ok:\n    go()\n    log()\n" }],
			"a.py",
		);
		expect(newContent).toBe("def run():\n    if ok:\n        go()\n        log()\n    done()\n");
	});

	it("leaves newText alone when indentation already matches", () => {
		expect(reindentReplacement("  a\n  b", "  a\n  b", "  c\n    d")).toBe("  c\n    d");
	});

	it("applies an oldText that skips unchanged lines with ... when newText keeps the marker", async () => {
		const file = join(dir, "facade.ts");
		const body = Array.from({ length: 30 }, (_, i) => `\tconst v${i} = ${i};`);
		writeFileSync(file, ["export function facade() {", ...body, "\treturn v29;", "}", ""].join("\n"));

		const result = await editTool.execute("elided", {
			path: file,
			edits: [
				{
					oldText: "export function facade() {\n\t// ...\n\treturn v29;\n}",
					newText: "export function facade(): number {\n\t// ...\n\treturn v29 + 1;\n}",
				},
			],
		});
		expect(text(result)).toContain("Successfully replaced");
		const out = readFileSync(file, "utf-8");
		expect(out).toContain("export function facade(): number {");
		expect(out).toContain("\tconst v15 = 15;");
		expect(out).toContain("\treturn v29 + 1;");
		expect(out).not.toContain("// ...");
	});

	it("refuses an elided oldText whose newText would drop the skipped lines", async () => {
		const file = join(dir, "drop.ts");
		writeFileSync(file, "function f() {\n  a();\n  b();\n  return 1;\n}\n");
		await expect(
			editTool.execute("elided-drop", {
				path: file,
				edits: [{ oldText: "function f() {\n  ...\n  return 1;\n}", newText: "function f() {\n  return 2;\n}" }],
			}),
		).rejects.toThrow(/Keep the same `...` line in newText/);
		expect(readFileSync(file, "utf-8")).toContain("b();");
	});

	it("never anchors an elided oldText across the skipped lines", async () => {
		const file = join(dir, "anchor.ts");
		writeFileSync(file, "function longName() {\n  a();\n  b();\n  c();\n  return 1;\n}\n");
		await expect(
			editTool.execute("elided-anchor", {
				path: file,
				edits: [{ oldText: "function longName() {\n  ...\n  return 9;\n}", newText: "function longName() {}" }],
			}),
		).rejects.toThrow(/Could not find/);
		expect(readFileSync(file, "utf-8")).toContain("c();");
	});

	it("treats a retried edit whose newText is already in the file as no change", async () => {
		const file = join(dir, "retry.ts");
		writeFileSync(file, "const a = 1;\nexport function total(x: number) {\n  return x * 2;\n}\n");
		const result = await editTool.execute("retry", {
			path: file,
			edits: [
				{
					oldText: "export function total(x) {\n  return x + 1;\n}",
					newText: "export function total(x: number) {\n  return x * 2;\n}",
				},
			],
		});
		expect(text(result)).toContain("No change needed");
	});

	it("does not treat a short newText that happens to exist as already applied", async () => {
		const file = join(dir, "short.ts");
		writeFileSync(file, "x();\ny();\n");
		await expect(
			editTool.execute("short", { path: file, edits: [{ oldText: "z();", newText: "y();" }] }),
		).rejects.toThrow(/Could not find the exact text/);
	});

	it("names the first differing line on a near miss", async () => {
		const file = join(dir, "near.ts");
		writeFileSync(
			file,
			[
				"import { ClassGroup } from './group';",
				"export function build(disc: bigint) {",
				"  const g = ClassGroup.fromAbDiscriminant(2n, 1n, disc);",
				"  return g;",
				"}",
				"",
			].join("\n"),
		);
		await expect(
			editTool.execute("near", {
				path: file,
				edits: [
					{
						oldText:
							"export function build(disc: bigint) {\n  const g = ClassGroup.fromAbDiscriminant(1n, 1n, disc);",
						newText: "export function build(disc: bigint) {\n  const g = ClassGroup.identity(disc);",
					},
				],
			}),
		).rejects.toThrow(
			/matches L2-L2 but line 2 differs[\s\S]*expected:.*\(1n, 1n, disc\)[\s\S]*L3\| .*\(2n, 1n, disc\)/,
		);
	});
});
