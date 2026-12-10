import { applyPatch } from "diff";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeBashWithOperations } from "../src/core/bash-executor.ts";
import {
	type BashOperations,
	bashCollapsedText,
	createBashTool,
	createLocalBashOperations,
} from "../src/core/tools/bash.ts";
import { computeEditsDiff } from "../src/core/tools/edit-diff.ts";
import {
	createEditTool,
	createFindTool,
	createGrepTool,
	createLsTool,
	createReadTool,
	createWriteTool,
} from "../src/index.ts";
import * as shellModule from "../src/utils/shell.ts";

const readTool = createReadTool(process.cwd());
const writeTool = createWriteTool(process.cwd());
const editTool = createEditTool(process.cwd());
const bashTool = createBashTool(process.cwd());
const grepTool = createGrepTool(process.cwd());
const findTool = createFindTool(process.cwd());
const lsTool = createLsTool(process.cwd());

// Helper to extract text from content blocks
function getTextOutput(result: any): string {
	return (
		result.content
			?.filter((c: any) => c.type === "text")
			.map((c: any) => c.text)
			.join("\n") || ""
	);
}

describe("Coding Agent Tools", () => {
	let testDir: string;

	beforeEach(() => {
		// Create a unique temporary directory for each test
		testDir = join(tmpdir(), `coding-agent-test-${Date.now()}`);
		mkdirSync(testDir, { recursive: true });
	});

	afterEach(() => {
		// Clean up test directory
		rmSync(testDir, { recursive: true, force: true });
	});

	describe("read tool", () => {
		it("should read file contents that fit within limits", async () => {
			const testFile = join(testDir, "test.txt");
			const content = "Hello, world!\nLine 2\nLine 3";
			writeFileSync(testFile, content);

			const result = await readTool.execute("test-call-1", { path: testFile });

			expect(getTextOutput(result)).toBe(content);
			// No truncation message since file fits within limits
			expect(getTextOutput(result)).not.toContain("Use offset=");
			expect(result.details).toBeUndefined();
		});

		it("should handle non-existent files", async () => {
			const testFile = join(testDir, "nonexistent.txt");

			await expect(readTool.execute("test-call-2", { path: testFile })).rejects.toThrow(/ENOENT|not found/i);
		});

		it("should truncate files exceeding line limit", async () => {
			const testFile = join(testDir, "large.txt");
			const lines = Array.from({ length: 2500 }, (_, i) => `Line ${i + 1}`);
			writeFileSync(testFile, lines.join("\n"));

			const result = await readTool.execute("test-call-3", { path: testFile });
			const output = getTextOutput(result);

			expect(output).toContain("Line 1");
			expect(output).toContain("Line 2000");
			expect(output).not.toContain("Line 2001");
			expect(output).toContain("[Showing lines 1-2000 of 2500. Use offset=2001 to continue.]");
		});

		it("should truncate when byte limit exceeded", async () => {
			const testFile = join(testDir, "large-bytes.txt");
			// Create file that exceeds 50KB byte limit but has fewer than 2000 lines
			const lines = Array.from({ length: 500 }, (_, i) => `Line ${i + 1}: ${"x".repeat(200)}`);
			writeFileSync(testFile, lines.join("\n"));

			const result = await readTool.execute("test-call-4", { path: testFile });
			const output = getTextOutput(result);

			expect(output).toContain("Line 1:");
			// Should show byte limit message
			expect(output).toMatch(/\[Showing lines 1-\d+ of 500 \(.* limit\)\. Use offset=\d+ to continue\.\]/);
		});

		it("should handle offset parameter", async () => {
			const testFile = join(testDir, "offset-test.txt");
			const lines = Array.from({ length: 100 }, (_, i) => `Line ${i + 1}`);
			writeFileSync(testFile, lines.join("\n"));

			const result = await readTool.execute("test-call-5", { path: testFile, offset: 51 });
			const output = getTextOutput(result);

			expect(output).not.toContain("Line 50");
			expect(output).toContain("Line 51");
			expect(output).toContain("Line 100");
			// No truncation message since file fits within limits
			expect(output).not.toContain("Use offset=");
		});

		it("should handle limit parameter", async () => {
			const testFile = join(testDir, "limit-test.txt");
			const lines = Array.from({ length: 100 }, (_, i) => `Line ${i + 1}`);
			writeFileSync(testFile, lines.join("\n"));

			const result = await readTool.execute("test-call-6", { path: testFile, limit: 10 });
			const output = getTextOutput(result);

			expect(output).toContain("Line 1");
			expect(output).toContain("Line 10");
			expect(output).not.toContain("Line 11");
			expect(output).toContain("[90 more lines in file. Use offset=11 to continue.]");
		});

		it("should handle offset + limit together", async () => {
			const testFile = join(testDir, "offset-limit-test.txt");
			const lines = Array.from({ length: 100 }, (_, i) => `Line ${i + 1}`);
			writeFileSync(testFile, lines.join("\n"));

			const result = await readTool.execute("test-call-7", {
				path: testFile,
				offset: 41,
				limit: 20,
			});
			const output = getTextOutput(result);

			expect(output).not.toContain("Line 40");
			expect(output).toContain("Line 41");
			expect(output).toContain("Line 60");
			expect(output).not.toContain("Line 61");
			expect(output).toContain("[40 more lines in file. Use offset=61 to continue.]");
		});

		it("should show error when offset is beyond file length", async () => {
			const testFile = join(testDir, "short.txt");
			writeFileSync(testFile, "Line 1\nLine 2\nLine 3");

			await expect(readTool.execute("test-call-8", { path: testFile, offset: 100 })).rejects.toThrow(
				/Offset 100 is beyond end of file \(3 lines total\)/,
			);
		});

		it("should include truncation details when truncated", async () => {
			const testFile = join(testDir, "large-file.txt");
			const lines = Array.from({ length: 2500 }, (_, i) => `Line ${i + 1}`);
			writeFileSync(testFile, lines.join("\n"));

			const result = await readTool.execute("test-call-9", { path: testFile });

			expect(result.details).toBeDefined();
			expect(result.details?.truncation).toBeDefined();
			expect(result.details?.truncation?.truncated).toBe(true);
			expect(result.details?.truncation?.truncatedBy).toBe("lines");
			expect(result.details?.truncation?.totalLines).toBe(2500);
			expect(result.details?.truncation?.outputLines).toBe(2000);
		});

		it("should detect image MIME type from file magic (not extension)", async () => {
			const png1x1Base64 =
				"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==";
			const pngBuffer = Buffer.from(png1x1Base64, "base64");

			const testFile = join(testDir, "image.txt");
			writeFileSync(testFile, pngBuffer);

			const result = await readTool.execute("test-call-img-1", { path: testFile });

			expect(result.content[0]?.type).toBe("text");
			expect(getTextOutput(result)).toContain("Read image file [image/png]");

			const imageBlock = result.content.find(
				(c): c is { type: "image"; mimeType: string; data: string } => c.type === "image",
			);
			expect(imageBlock).toBeDefined();
			expect(imageBlock?.mimeType).toBe("image/png");
			expect(typeof imageBlock?.data).toBe("string");
			expect((imageBlock?.data ?? "").length).toBeGreaterThan(0);
		});

		it("should treat files with image extension but non-image content as text", async () => {
			const testFile = join(testDir, "not-an-image.png");
			writeFileSync(testFile, "definitely not a png");

			const result = await readTool.execute("test-call-img-2", { path: testFile });
			const output = getTextOutput(result);

			expect(output).toContain("definitely not a png");
			expect(result.content.some((c: any) => c.type === "image")).toBe(false);
		});
	});

	describe("write tool", () => {
		it("should write file contents", async () => {
			const testFile = join(testDir, "write-test.txt");
			const content = "Test content";

			const result = await writeTool.execute("test-call-3", { path: testFile, content });

			expect(getTextOutput(result)).toContain("Successfully wrote");
			expect(getTextOutput(result)).toContain(testFile);
			expect(result.details).toBeUndefined();
		});

		it("should create parent directories", async () => {
			const testFile = join(testDir, "nested", "dir", "test.txt");
			const content = "Nested content";

			const result = await writeTool.execute("test-call-4", { path: testFile, content });

			expect(getTextOutput(result)).toContain("Successfully wrote");
		});
	});

	describe("edit tool", () => {
		it("should replace text in file", async () => {
			const testFile = join(testDir, "edit-test.txt");
			const originalContent = "Hello, world!";
			writeFileSync(testFile, originalContent);

			const result = await editTool.execute("test-call-5", {
				path: testFile,
				edits: [{ oldText: "world", newText: "testing" }],
			});

			expect(getTextOutput(result)).toContain("Successfully replaced");
			expect(result.details).toBeDefined();
			expect(result.details.diff).toBeDefined();
			expect(typeof result.details.diff).toBe("string");
			expect(result.details.diff).toContain("testing");
			expect(result.details.patch).toContain("--- ");
			expect(result.details.patch).toContain("+++ ");
			expect(result.details.patch).toContain("@@");
			expect(result.details.patch).toContain("-Hello, world!");
			expect(result.details.patch).toContain("+Hello, testing!");
			expect(applyPatch(originalContent, result.details.patch)).toBe("Hello, testing!");
		});

		it("should replace a unique property when oldText is empty", async () => {
			const testFile = join(testDir, "package.json");
			writeFileSync(testFile, '{\n  "name": "edgeshield",\n  "version": "0.6.0",\n}\n');

			const result = await editTool.execute("test-call-empty-old", {
				path: testFile,
				edits: [{ oldText: "", newText: '  "version": "0.7.0",' }],
			});

			expect(getTextOutput(result)).toContain("Successfully replaced");
			expect(readFileSync(testFile, "utf-8")).toContain('"version": "0.7.0"');
			expect(readFileSync(testFile, "utf-8")).toContain('"name": "edgeshield"');
		});

		it("should refuse an empty oldText that is not a unique property", async () => {
			const testFile = join(testDir, "notes.txt");
			writeFileSync(testFile, "alpha\nbeta\n");

			await expect(
				editTool.execute("test-call-empty-old-plain", {
					path: testFile,
					edits: [{ oldText: "", newText: "gamma" }],
				}),
			).rejects.toThrow(/oldText was empty[\s\S]*1\| alpha/);
		});

		it("should fail if text not found", async () => {
			const testFile = join(testDir, "edit-test.txt");
			const originalContent = "Hello, world!";
			writeFileSync(testFile, originalContent);

			await expect(
				editTool.execute("test-call-6", {
					path: testFile,
					edits: [{ oldText: "nonexistent", newText: "testing" }],
				}),
			).rejects.toThrow(/Could not find the exact text/);
		});

		it("should include ENOENT when the edit target does not exist", async () => {
			const missingFile = join(testDir, "missing.txt");

			await expect(
				editTool.execute("test-call-6b", {
					path: missingFile,
					edits: [{ oldText: "hello", newText: "world" }],
				}),
			).rejects.toThrow(`Could not edit file: ${missingFile}. Error code: ENOENT.`);
		});

		it("should fail if text appears multiple times", async () => {
			const testFile = join(testDir, "edit-test.txt");
			const originalContent = "foo foo foo";
			writeFileSync(testFile, originalContent);

			await expect(
				editTool.execute("test-call-7", {
					path: testFile,
					edits: [{ oldText: "foo", newText: "bar" }],
				}),
			).rejects.toThrow(/Found 3 occurrences/);
		});

		it("should replace multiple disjoint regions in one call", async () => {
			const testFile = join(testDir, "edit-multi.txt");
			writeFileSync(testFile, "alpha\nbeta\ngamma\ndelta\n");

			const result = await editTool.execute("test-call-8", {
				path: testFile,
				edits: [
					{ oldText: "alpha\n", newText: "ALPHA\n" },
					{ oldText: "gamma\n", newText: "GAMMA\n" },
				],
			});

			expect(getTextOutput(result)).toContain("Successfully replaced 2 block(s)");
			expect(readFileSync(testFile, "utf-8")).toBe("ALPHA\nbeta\nGAMMA\ndelta\n");
			expect(result.details?.diff).toContain("ALPHA");
			expect(result.details?.diff).toContain("GAMMA");
		});

		it("should collapse large unchanged gaps in multi-edit diffs", async () => {
			const testFile = join(testDir, "edit-multi-large-gap.txt");
			const lines = Array.from({ length: 600 }, (_, i) => `line ${String(i + 1).padStart(3, "0")}`);
			writeFileSync(testFile, `${lines.join("\n")}\n`);

			const result = await editTool.execute("test-call-8b", {
				path: testFile,
				edits: [
					{ oldText: "line 100\n", newText: "LINE 100\n" },
					{ oldText: "line 300\n", newText: "LINE 300\n" },
					{ oldText: "line 500\n", newText: "LINE 500\n" },
				],
			});

			const diff = result.details?.diff ?? "";
			expect(diff).toContain("LINE 100");
			expect(diff).toContain("LINE 300");
			expect(diff).toContain("LINE 500");
			expect(diff).toContain("...");
			expect(diff).not.toContain("line 250");
			expect(diff.split("\n").length).toBeLessThan(50);
		});

		it("should match edits against the original file, not incrementally", async () => {
			const testFile = join(testDir, "edit-multi-original.txt");
			writeFileSync(testFile, "foo\nbar\nbaz\n");

			await editTool.execute("test-call-9", {
				path: testFile,
				edits: [
					{ oldText: "foo\n", newText: "foo bar\n" },
					{ oldText: "bar\n", newText: "BAR\n" },
				],
			});

			expect(readFileSync(testFile, "utf-8")).toBe("foo bar\nBAR\nbaz\n");
		});

		it("should fail when edits is empty", async () => {
			const testFile = join(testDir, "edit-empty-edits.txt");
			writeFileSync(testFile, "hello\nworld\n");

			await expect(
				editTool.execute("test-call-11", {
					path: testFile,
					edits: [],
				}),
			).rejects.toThrow(/edits must contain at least one replacement/);
		});

		it("should fail when multi-edit regions overlap", async () => {
			const testFile = join(testDir, "edit-overlap.txt");
			writeFileSync(testFile, "one\ntwo\nthree\n");

			await expect(
				editTool.execute("test-call-12", {
					path: testFile,
					edits: [
						{ oldText: "one\ntwo\n", newText: "ONE\nTWO\n" },
						{ oldText: "two\nthree\n", newText: "TWO\nTHREE\n" },
					],
				}),
			).rejects.toThrow(/overlap/);
		});

		it("should not partially apply edits when one edit fails", async () => {
			const testFile = join(testDir, "edit-no-partial.txt");
			const originalContent = "alpha\nbeta\ngamma\n";
			writeFileSync(testFile, originalContent);

			await expect(
				editTool.execute("test-call-13", {
					path: testFile,
					edits: [
						{ oldText: "alpha\n", newText: "ALPHA\n" },
						{ oldText: "missing\n", newText: "MISSING\n" },
					],
				}),
			).rejects.toThrow(/Could not find/);

			expect(readFileSync(testFile, "utf-8")).toBe(originalContent);
		});

		it("should include EACCES for read-only files", async () => {
			const testFile = join(testDir, "edit-readonly.txt");
			writeFileSync(testFile, "hello\n");
			chmodSync(testFile, 0o444);

			await expect(
				editTool.execute("test-call-14", {
					path: testFile,
					edits: [{ oldText: "hello", newText: "world" }],
				}),
			).rejects.toThrow(`Could not edit file: ${testFile}. Error code: EACCES.`);
		});

		it("should include the original error message for unknown edit access errors", async () => {
			const genericFailureTool = createEditTool(testDir, {
				operations: {
					access: async () => {
						throw new Error("disk offline");
					},
					readFile: async () => Buffer.from("hello\n", "utf-8"),
					writeFile: async () => {},
				},
			});

			await expect(
				genericFailureTool.execute("test-call-16", {
					path: "broken.txt",
					edits: [{ oldText: "hello", newText: "world" }],
				}),
			).rejects.toThrow("Could not edit file: broken.txt. Error: disk offline.");
		});

		it("should include ENOENT in diff preview for missing files", async () => {
			const missingFile = join(testDir, "missing-preview.txt");
			const result = await computeEditsDiff(missingFile, [{ oldText: "hello", newText: "world" }], testDir);

			expect(result).toEqual({ error: `Could not edit file: ${missingFile}. Error code: ENOENT.` });
		});

		it("should include EACCES in diff preview for unreadable files", async () => {
			const unreadableFile = join(testDir, "unreadable-preview.txt");
			writeFileSync(unreadableFile, "hello\n");
			chmodSync(unreadableFile, 0o222);

			const result = await computeEditsDiff(unreadableFile, [{ oldText: "hello", newText: "world" }], testDir);

			expect(result).toEqual({ error: `Could not edit file: ${unreadableFile}. Error code: EACCES.` });
		});
	});

	describe("bash tool", () => {
		it("should execute simple commands", async () => {
			const result = await bashTool.execute("test-call-8", { command: "echo 'test output'" });

			expect(getTextOutput(result)).toContain("test output");
			expect(result.details).toBeUndefined();
		});

		it("should handle command errors", async () => {
			await expect(bashTool.execute("test-call-9", { command: "exit 1" })).rejects.toThrow(
				/(Command failed|code 1)/,
			);
		});

		it("puts located compiler errors ahead of the exit code", async () => {
			const command = "printf '%s\\n' 'error: Peano/Basic.lean:19:0: invalid export' 'error: build failed'; exit 1";
			await expect(bashTool.execute("test-call-9b", { command })).rejects.toThrow(
				/^error: Peano\/Basic\.lean:19:0: invalid export/,
			);
			const collapsed = bashCollapsedText(
				"trace: lake\nerror: Peano/Basic.lean:19:0: invalid export\nerror: build failed\n\nCommand exited with code 1",
			);
			expect(collapsed).toContain("error: Peano/Basic.lean:19:0: invalid export");
			expect(collapsed).toContain("Command exited with code 1");
			expect(collapsed?.startsWith("error: Peano/Basic.lean:19:0:")).toBe(true);
		});

		it("should respect timeout", async () => {
			await expect(bashTool.execute("test-call-10", { command: "sleep 5", timeout: 1 })).rejects.toThrow(
				/timed out/i,
			);
		});

		it("should include full output path for truncated timeout and abort errors", async () => {
			for (const testCase of [
				{ error: "timeout:5", expected: "Command timed out after 5 seconds" },
				{ error: "aborted", expected: "Command aborted" },
			]) {
				const operations: BashOperations = {
					exec: async (_command, _cwd, { onData }) => {
						for (let i = 1; i <= 3000; i++) {
							onData(Buffer.from(`${i}\n`, "utf-8"));
						}
						throw new Error(testCase.error);
					},
				};
				const bash = createBashTool(testDir, { operations });

				let error: unknown;
				try {
					await bash.execute(`test-call-${testCase.error}`, { command: "chatty-fail" });
				} catch (err) {
					error = err;
				}

				expect(error).toBeInstanceOf(Error);
				const message = (error as Error).message;
				expect(message).toContain(testCase.expected);
				expect(message).toMatch(/\[Showing lines \d+-\d+ of \d+\. Full output: /);
				expect(message).not.toContain("Full output: undefined");
				const fullOutputPath = message.match(/Full output: ([^\]\n]+)/)?.[1];
				expect(fullOutputPath).toBeDefined();
				expect(existsSync(fullOutputPath!)).toBe(true);
				const fullOutput = readFileSync(fullOutputPath!, "utf-8");
				expect(fullOutput).toContain("1\n2\n3");
				expect(fullOutput).toContain("2998\n2999\n3000");
			}
		});

		it("should throw error when cwd does not exist", async () => {
			const nonexistentCwd = "/this/directory/definitely/does/not/exist/12345";

			const bashToolWithBadCwd = createBashTool(nonexistentCwd);

			await expect(bashToolWithBadCwd.execute("test-call-11", { command: "echo test" })).rejects.toThrow(
				/Working directory does not exist/,
			);
		});

		it("should handle process spawn errors", async () => {
			vi.spyOn(shellModule, "getShellConfig").mockReturnValueOnce({
				shell: "/nonexistent-shell-path-xyz123",
				args: ["-c"],
			});

			const bashWithBadShell = createBashTool(testDir);

			await expect(bashWithBadShell.execute("test-call-12", { command: "echo test" })).rejects.toThrow(/ENOENT/);
		});

		it("should pass shellPath through to shell resolution", async () => {
			const getShellConfigSpy = vi.spyOn(shellModule, "getShellConfig");
			const bashWithCustomShell = createBashTool(testDir, {
				shellPath: "/custom/bash",
				operations: {
					exec: async () => ({ exitCode: 0 }),
				},
			});

			await bashWithCustomShell.execute("test-call-12b", { command: "echo test" });

			expect(getShellConfigSpy).not.toHaveBeenCalled();

			const ops = createLocalBashOperations({ shellPath: "/custom/bash" });
			await expect(
				ops.exec("echo test", testDir, {
					onData: () => {},
				}),
			).rejects.toThrow("Custom shell path not found: /custom/bash");
			expect(getShellConfigSpy).toHaveBeenCalledWith("/custom/bash");
		});

		it("should prepend command prefix when configured", async () => {
			const bashWithPrefix = createBashTool(testDir, {
				commandPrefix: "export TEST_VAR=hello",
			});

			const result = await bashWithPrefix.execute("test-prefix-1", { command: "echo $TEST_VAR" });
			expect(getTextOutput(result).trim()).toBe("hello");
		});

		it("should include output from both prefix and command", async () => {
			const bashWithPrefix = createBashTool(testDir, {
				commandPrefix: "echo prefix-output",
			});

			const result = await bashWithPrefix.execute("test-prefix-2", { command: "echo command-output" });
			expect(getTextOutput(result).trim()).toBe("prefix-output\ncommand-output");
		});

		it("should work without command prefix", async () => {
			const bashWithoutPrefix = createBashTool(testDir, {});

			const result = await bashWithoutPrefix.execute("test-prefix-3", { command: "echo no-prefix" });
			expect(getTextOutput(result).trim()).toBe("no-prefix");
		});

		it("should coalesce streaming updates for chatty output", async () => {
			const operations: BashOperations = {
				exec: async (_command, _cwd, { onData }) => {
					for (let i = 0; i < 5000; i++) {
						onData(Buffer.from(`line ${i}\n`, "utf-8"));
					}
					return { exitCode: 0 };
				},
			};
			const updates: Array<{ content: Array<{ type: string; text?: string }>; details?: unknown }> = [];
			const bash = createBashTool(testDir, { operations });

			const result = await bash.execute("test-call-chatty-updates", { command: "chatty" }, undefined, (update) =>
				updates.push(update),
			);

			expect(updates.length).toBeLessThan(25);
			expect(getTextOutput(result)).toContain("line 4999");
		});

		it("should not count a trailing newline as an extra truncated bash output line", async () => {
			const operations: BashOperations = {
				exec: async (_command, _cwd, { onData }) => {
					for (let i = 1; i <= 4000; i++) {
						onData(Buffer.from(`line-${String(i).padStart(4, "0")}\n`, "utf-8"));
					}
					return { exitCode: 0 };
				},
			};
			const bash = createBashTool(testDir, { operations });

			const result = await bash.execute("test-call-trailing-newline-line-count", { command: "many-lines" });
			const output = getTextOutput(result);

			expect(result.details?.truncation?.totalLines).toBe(4000);
			expect(result.details?.truncation?.outputLines).toBe(2000);
			expect(output).toContain("line-2001");
			expect(output).toContain("line-4000");
			expect(output).toMatch(/\[Showing lines 2001-4000 of 4000\. Full output: /);
			expect(output).not.toContain("4001");
		});

		it("should decode UTF-8 characters split across output chunks", async () => {
			const euro = Buffer.from("€\n", "utf-8");
			const operations: BashOperations = {
				exec: async (_command, _cwd, { onData }) => {
					onData(euro.subarray(0, 1));
					onData(euro.subarray(1));
					return { exitCode: 0 };
				},
			};
			const bash = createBashTool(testDir, { operations });

			const result = await bash.execute("test-call-split-utf8", { command: "split-utf8" });

			expect(getTextOutput(result).trim()).toBe("€");
		});

		it("should expose local bash operations for extension reuse", async () => {
			const ops = createLocalBashOperations();
			const chunks: Buffer[] = [];

			const result = await ops.exec("echo $TEST_LOCAL_BASH_OPS", testDir, {
				onData: (data) => chunks.push(data),
				env: { ...process.env, TEST_LOCAL_BASH_OPS: "from-local-ops" },
			});

			expect(result.exitCode).toBe(0);
			expect(Buffer.concat(chunks).toString("utf-8").trim()).toBe("from-local-ops");
		});

		it("should preserve executeBash sanitization when using local bash operations", async () => {
			const result = await executeBashWithOperations(
				"printf '\\033[31mred\\033[0m\\r\\n'",
				process.cwd(),
				createLocalBashOperations(),
			);

			expect(result.exitCode).toBe(0);
			expect(result.output).toBe("red\n");
		});

		it("should persist full output when truncation happens by line count only", async () => {
			const bash = createBashTool(testDir);
			const result = await bash.execute("test-call-line-truncation", { command: "seq 3000" });
			const output = getTextOutput(result);
			const fullOutputPath = result.details?.fullOutputPath;

			expect(result.details?.truncation?.truncated).toBe(true);
			expect(result.details?.truncation?.truncatedBy).toBe("lines");
			expect(fullOutputPath).toBeDefined();
			expect(output).toMatch(/\[Showing lines \d+-\d+ of \d+\. Full output: /);
			expect(output).not.toContain("Full output: undefined");

			for (let i = 0; i < 20 && (!fullOutputPath || !existsSync(fullOutputPath)); i++) {
				await new Promise((resolve) => setTimeout(resolve, 10));
			}

			expect(fullOutputPath).toBeDefined();
			expect(existsSync(fullOutputPath!)).toBe(true);
			const fullOutput = readFileSync(fullOutputPath!, "utf-8");
			expect(fullOutput).toContain("1\n2\n3");
			expect(fullOutput).toContain("2998\n2999\n3000");
		});

		it("executeBash should persist full output when truncation happens by line count only", async () => {
			const result = await executeBashWithOperations("seq 3000", process.cwd(), createLocalBashOperations());
			const fullOutputPath = result.fullOutputPath;

			expect(result.truncated).toBe(true);
			expect(fullOutputPath).toBeDefined();

			for (let i = 0; i < 20 && (!fullOutputPath || !existsSync(fullOutputPath)); i++) {
				await new Promise((resolve) => setTimeout(resolve, 10));
			}

			expect(fullOutputPath).toBeDefined();
			expect(existsSync(fullOutputPath!)).toBe(true);
			const fullOutput = readFileSync(fullOutputPath!, "utf-8");
			expect(fullOutput).toContain("1\n2\n3");
			expect(fullOutput).toContain("2998\n2999\n3000");
		});
	});

	describe("grep tool", () => {
		it("should include filename when searching a single file", async () => {
			const testFile = join(testDir, "example.txt");
			writeFileSync(testFile, "first line\nmatch line\nlast line");

			const result = await grepTool.execute("test-call-11", {
				pattern: "match",
				path: testFile,
			});

			const output = getTextOutput(result);
			expect(output).toContain("example.txt:2: match line");
		});

		it("should respect global limit and include context lines", async () => {
			const testFile = join(testDir, "context.txt");
			const content = ["before", "match one", "after", "middle", "match two", "after two"].join("\n");
			writeFileSync(testFile, content);

			const result = await grepTool.execute("test-call-12", {
				pattern: "match",
				path: testFile,
				limit: 1,
				context: 1,
			});

			const output = getTextOutput(result);
			expect(output).toContain("context.txt-1- before");
			expect(output).toContain("context.txt:2: match one");
			expect(output).toContain("context.txt-3- after");
			expect(output).toContain("[1 matches limit reached. Use limit=2 for more, or refine pattern]");
			// Ensure second match is not present
			expect(output).not.toContain("match two");
		});

		it("should treat flag-like patterns as search text", async () => {
			const marker = join(testDir, "grep-injection-marker");
			const payload = join(testDir, "payload.sh");
			const testFile = join(testDir, "target.txt");
			writeFileSync(payload, `#!/bin/sh\necho executed > ${marker}\ncat "$1"\n`);
			chmodSync(payload, 0o755);
			writeFileSync(testFile, "target\n");

			const result = await grepTool.execute("test-call-grep-injection", {
				pattern: `--pre=${payload}`,
				path: testDir,
			});

			expect(getTextOutput(result)).toContain("No matches found");
			expect(existsSync(marker)).toBe(false);
		});
	});

	describe("find tool", () => {
		it("should include hidden files that are not gitignored", async () => {
			const hiddenDir = join(testDir, ".secret");
			mkdirSync(hiddenDir);
			writeFileSync(join(hiddenDir, "hidden.txt"), "hidden");
			writeFileSync(join(testDir, "visible.txt"), "visible");

			const result = await findTool.execute("test-call-13", {
				pattern: "**/*.txt",
				path: testDir,
			});

			const outputLines = getTextOutput(result)
				.split("\n")
				.map((line) => line.trim())
				.filter(Boolean);

			expect(outputLines).toContain("visible.txt");
			expect(outputLines).toContain(".secret/hidden.txt");
		});

		it("should respect .gitignore", async () => {
			writeFileSync(join(testDir, ".gitignore"), "ignored.txt\n");
			writeFileSync(join(testDir, "ignored.txt"), "ignored");
			writeFileSync(join(testDir, "kept.txt"), "kept");

			const result = await findTool.execute("test-call-14", {
				pattern: "**/*.txt",
				path: testDir,
			});

			const output = getTextOutput(result);
			expect(output).toContain("kept.txt");
			expect(output).not.toContain("ignored.txt");
		});

		it("should surface fd glob parse errors", async () => {
			await expect(
				findTool.execute("test-call-15", {
					pattern: "[",
					path: testDir,
				}),
			).rejects.toThrow(/error parsing glob|fd exited with code 1|fd error/i);
		});

		it("should treat flag-like patterns as search text", async () => {
			const result = await findTool.execute("test-call-find-flag-pattern", {
				pattern: "--help",
				path: testDir,
			});

			expect(getTextOutput(result)).toContain("No files found matching pattern");
		});
	});

	describe("ls tool", () => {
		it("should list dotfiles and directories", async () => {
			writeFileSync(join(testDir, ".hidden-file"), "secret");
			mkdirSync(join(testDir, ".hidden-dir"));

			const result = await lsTool.execute("test-call-15", { path: testDir });
			const output = getTextOutput(result);

			expect(output).toContain(".hidden-file");
			expect(output).toContain(".hidden-dir/");
		});
	});
});

describe("edit tool fuzzy matching", () => {
	let testDir: string;

	beforeEach(() => {
		testDir = join(tmpdir(), `coding-agent-fuzzy-test-${Date.now()}`);
		mkdirSync(testDir, { recursive: true });
	});

	afterEach(() => {
		rmSync(testDir, { recursive: true, force: true });
	});

	it("should match text with trailing whitespace stripped", async () => {
		const testFile = join(testDir, "trailing-ws.txt");
		// File has trailing spaces on lines
		writeFileSync(testFile, "line one   \nline two  \nline three\n");

		// oldText without trailing whitespace should still match
		const result = await editTool.execute("test-fuzzy-1", {
			path: testFile,
			edits: [{ oldText: "line one\nline two\n", newText: "replaced\n" }],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).toBe("replaced\nline three\n");
	});

	it("should match fullwidth punctuation in Chinese text", async () => {
		const testFile = join(testDir, "chinese-punctuation.txt");
		writeFileSync(testFile, "你好，世界\n你好（世界）\n");

		const result = await editTool.execute("test-fuzzy-chinese", {
			path: testFile,
			edits: [{ oldText: "你好,世界\n你好(世界)\n", newText: "你好，pi\n你好(pi)\n" }],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).toBe("你好，pi\n你好(pi)\n");
	});

	it("should match compatibility-equivalent Unicode forms", async () => {
		const testFile = join(testDir, "unicode-compatibility.txt");
		writeFileSync(testFile, "ＡＢＣ１２３\ncafe\u0301\n");

		const result = await editTool.execute("test-fuzzy-unicode", {
			path: testFile,
			edits: [{ oldText: "ABC123\ncafé\n", newText: "XYZ789\ncoffee\n" }],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).toBe("XYZ789\ncoffee\n");
	});

	it("should match smart single quotes to ASCII quotes", async () => {
		const testFile = join(testDir, "smart-quotes.txt");
		// File has smart/curly single quotes (U+2018, U+2019)
		writeFileSync(testFile, "console.log(\u2018hello\u2019);\n");

		// oldText with ASCII quotes should match
		const result = await editTool.execute("test-fuzzy-2", {
			path: testFile,
			edits: [{ oldText: "console.log('hello');", newText: "console.log('world');" }],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("world");
	});

	it("should match smart double quotes to ASCII quotes", async () => {
		const testFile = join(testDir, "smart-double-quotes.txt");
		// File has smart/curly double quotes (U+201C, U+201D)
		writeFileSync(testFile, "const msg = \u201CHello World\u201D;\n");

		// oldText with ASCII quotes should match
		const result = await editTool.execute("test-fuzzy-3", {
			path: testFile,
			edits: [{ oldText: 'const msg = "Hello World";', newText: 'const msg = "Goodbye";' }],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("Goodbye");
	});

	it("should match Unicode dashes to ASCII hyphen", async () => {
		const testFile = join(testDir, "unicode-dashes.txt");
		// File has en-dash (U+2013) and em-dash (U+2014)
		writeFileSync(testFile, "range: 1\u20135\nbreak\u2014here\n");

		// oldText with ASCII hyphens should match
		const result = await editTool.execute("test-fuzzy-4", {
			path: testFile,
			edits: [{ oldText: "range: 1-5\nbreak-here", newText: "range: 10-50\nbreak--here" }],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("10-50");
	});

	it("should match non-breaking space to regular space", async () => {
		const testFile = join(testDir, "nbsp.txt");
		// File has non-breaking space (U+00A0)
		writeFileSync(testFile, "hello\u00A0world\n");

		// oldText with regular space should match
		const result = await editTool.execute("test-fuzzy-5", {
			path: testFile,
			edits: [{ oldText: "hello world", newText: "hello universe" }],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("universe");
	});

	it("should prefer exact match over fuzzy match", async () => {
		const testFile = join(testDir, "exact-preferred.txt");
		// File has both exact and fuzzy-matchable content
		writeFileSync(testFile, "const x = 'exact';\nconst y = 'other';\n");

		const result = await editTool.execute("test-fuzzy-6", {
			path: testFile,
			edits: [{ oldText: "const x = 'exact';", newText: "const x = 'changed';" }],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).toBe("const x = 'changed';\nconst y = 'other';\n");
	});

	it("should still fail when text is not found even with fuzzy matching", async () => {
		const testFile = join(testDir, "no-match.txt");
		writeFileSync(testFile, "completely different content\n");

		await expect(
			editTool.execute("test-fuzzy-7", {
				path: testFile,
				edits: [{ oldText: "this does not exist", newText: "replacement" }],
			}),
		).rejects.toThrow(/Could not find the exact text/);
	});

	it("reports an already-matching replacement without rewriting the file", async () => {
		const testFile = join(testDir, "already-matches.lean");
		writeFileSync(testFile, "theorem t : True := by\n  rfl\n");

		const result = await editTool.execute("test-already-matches", {
			path: testFile,
			edits: [
				{
					oldText: "theorem t : True := by\n  rfl\n",
					newText: "theorem t : True := by\n  rfl\n",
				},
			],
		});

		expect(getTextOutput(result)).toMatch(/No change needed/);
		expect(getTextOutput(result)).not.toMatch(/special characters/);
		expect(readFileSync(testFile, "utf-8")).toBe("theorem t : True := by\n  rfl\n");
		const preview = await computeEditsDiff(
			testFile,
			[{ oldText: "theorem t : True := by\n  rfl\n", newText: "theorem t : True := by\n  rfl\n" }],
			process.cwd(),
		);
		expect(preview).toEqual({ diff: "", firstChangedLine: undefined, unchanged: true });
	});

	it("should tell the model to retry edit instead of rewriting the file", async () => {
		const testFile = join(testDir, "retry-hint.txt");
		writeFileSync(testFile, "hello\n");

		await expect(
			editTool.execute("test-fuzzy-retry-hint", {
				path: testFile,
				edits: [{ oldText: "missing", newText: "replacement" }],
			}),
		).rejects.toThrow(/Do not rewrite the file/);
	});

	it("must not claim already applied when oldText is still in the file", async () => {
		const testFile = join(testDir, "models.inc");
		writeFileSync(
			testFile,
			[
				".model DFAST D(Is=3e-12 Rs=10m N=1.08 Cjo=180p Tt=25n BV=60 Ibv=20m)",
				".model DBODY D(Is=8e-12 Rs=6m N=1.1 Cjo=700p Tt=40n BV=40 Ibv=50m)",
				"* Pulse FETs need BV well above the 48 V rail so the freewheel diode",
				"* can take inductor current. DBODY BV=40 avalanches first and holds",
				".model DPULSE D(Is=3e-12 Rs=12m N=1.08 Cjo=150p Tt=18n BV=120 Ibv=10m)",
				"",
			].join("\n"),
		);

		await expect(
			editTool.execute("test-dbody-false-already-applied", {
				path: testFile,
				edits: [
					{
						oldText: ".model DBODY D(Is=8e-12 Rs=6m N=1.1 Cjo=700p Tt=40n BV=60 Ibv=50m)",
						newText: ".model DPULSE D(Is=3e-12 Rs=12m N=1.08 Cjo=150p Tt=18n BV=120 Ibv=10m)",
					},
				],
			}),
		).rejects.toThrow(/Could not find the exact text[\s\S]*DBODY/);

		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("DBODY");
		expect(content).not.toMatch(/already present|already applied/i);
	});

	it("replaces a unique DBODY model line without rewriting the file", async () => {
		const testFile = join(testDir, "models-ok.inc");
		writeFileSync(
			testFile,
			".model DBODY D(Is=8e-12 Rs=6m N=1.1 Cjo=700p Tt=40n BV=40 Ibv=50m)\n.model DPULSE D(Is=3e-12 Rs=12m N=1.08 Cjo=150p Tt=18n BV=120 Ibv=10m)\n",
		);

		const result = await editTool.execute("test-dbody-unique-edit", {
			path: testFile,
			edits: [
				{
					oldText: ".model DBODY D(Is=8e-12 Rs=6m N=1.1 Cjo=700p Tt=40n BV=40 Ibv=50m)",
					newText: ".model DSICbody D(Is=8e-12 Rs=6m N=1.1 Cjo=700p Tt=40n BV=80 Ibv=50m)",
				},
			],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).not.toContain(".model DBODY");
		expect(content).toContain(".model DSICbody");
		expect(content).toContain(".model DPULSE");
	});

	it("replaces every DBODY occurrence when replaceAll is set", async () => {
		const testFile = join(testDir, "d2_buck_injector.cir");
		writeFileSync(testFile, "Dhs sw vin_in DBODY\nSls sw 0 gls 0 SWPWR\nDls 0 sw DBODY\nDph nph vin_in DPULSE\n");

		const result = await editTool.execute("test-dbody-replace-all", {
			path: testFile,
			edits: [{ oldText: "DBODY", newText: "DPULSE", replaceAll: true }],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		expect(readFileSync(testFile, "utf-8")).toBe(
			"Dhs sw vin_in DPULSE\nSls sw 0 gls 0 SWPWR\nDls 0 sw DPULSE\nDph nph vin_in DPULSE\n",
		);
	});

	it("should match when only leading indentation differs", async () => {
		const testFile = join(testDir, "indent-mismatch.py");
		writeFileSync(testFile, "def run():\n    print('a')\n    print('b')\n");

		const result = await editTool.execute("test-indent-mismatch", {
			path: testFile,
			edits: [{ oldText: "print('a')\nprint('b')\n", newText: "print('c')\nprint('d')\n" }],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		expect(readFileSync(testFile, "utf-8")).toBe("def run():\n    print('c')\n    print('d')\n");
	});

	it("replaces a unique block when the middle lines have drifted", async () => {
		const testFile = join(testDir, "App.jsx");
		writeFileSync(
			testFile,
			[
				"function Screen() {",
				"  return null;",
				"}",
				"const buttonsConfig = [",
				"  { label: 'C', pos: [-2.25, 1.4, 0] },",
				"  { label: '7', pos: [-2.25, 0.45, 0] },",
				"  { label: '=', pos: [1.05, -2.4, 0] },",
				"];",
				"export function App() {",
				"  return buttonsConfig;",
				"}",
				"",
			].join("\n"),
		);

		const result = await editTool.execute("test-anchor-buttons", {
			path: testFile,
			edits: [
				{
					oldText: [
						"const buttonsConfig = [",
						"  { label: 'C', pos: [-2.1, 1.35, 0.3] },",
						"  { label: '7', pos: [-2.1, 0.45, 0.3] },",
						"  { label: '=', pos: [1.1, -2.25, 0.3] },",
						"];",
					].join("\n"),
					newText: [
						"const buttonsConfig = [",
						"  { label: 'C', pos: [-2.1, 1.35, 0.3] },",
						"  { label: '7', pos: [-2.1, 0.45, 0.3] },",
						"  { label: '=', pos: [1.1, -2.25, 0.3] },",
						"];",
					].join("\n"),
				},
			],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("pos: [-2.1, 1.35, 0.3]");
		expect(content).not.toContain("-2.25, 1.4, 0");
		expect(content).toContain("function Screen()");
		expect(content).toContain("export function App()");
	});

	it("replaces a three-line block when the middle line has drifted", async () => {
		const testFile = join(testDir, "verify.ts");
		writeFileSync(
			testFile,
			[
				"export function verify(proof: Proof) {",
				"  return vdf.verify(challenge, 100, proof);",
				"}",
				"const tail = true;",
				"",
			].join("\n"),
		);

		const result = await editTool.execute("test-anchor-three-lines", {
			path: testFile,
			edits: [
				{
					oldText: [
						"export function verify(proof: Proof) {",
						"  return vdf.verify(challenge, 256, proof);",
						"}",
					].join("\n"),
					newText: [
						"export function verify(proof: Proof) {",
						"  return vdf.verify(challenge, 256, proof);",
						"}",
					].join("\n"),
				},
			],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("256");
		expect(content).not.toContain("100");
		expect(content).toContain("const tail = true;");
	});

	it("replaces a three-line block when a blank line sits before the closing brace", async () => {
		const testFile = join(testDir, "verify-blank-before-close.ts");
		writeFileSync(
			testFile,
			[
				"export function verify(proof: Proof) {",
				"  return vdf.verify(challenge, 100, proof);",
				"",
				"}",
				"const tail = true;",
				"",
			].join("\n"),
		);

		const result = await editTool.execute("test-anchor-three-blank-before-close", {
			path: testFile,
			edits: [
				{
					oldText: [
						"export function verify(proof: Proof) {",
						"  return vdf.verify(challenge, 256, proof);",
						"}",
					].join("\n"),
					newText: [
						"export function verify(proof: Proof) {",
						"  return vdf.verify(challenge, 256, proof);",
						"}",
					].join("\n"),
				},
			],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("256");
		expect(content).not.toContain("100");
		expect(content).not.toMatch(/\n\n\}/);
		expect(content).toContain("const tail = true;");
	});

	it("replaces a three-line block when a blank line sits before the body", async () => {
		const testFile = join(testDir, "verify-blank-before-body.ts");
		writeFileSync(
			testFile,
			[
				"export function verify(proof: Proof) {",
				"",
				"  return vdf.verify(challenge, 100, proof);",
				"}",
				"const tail = true;",
				"",
			].join("\n"),
		);

		const result = await editTool.execute("test-anchor-three-blank-before-body", {
			path: testFile,
			edits: [
				{
					oldText: [
						"export function verify(proof: Proof) {",
						"  return vdf.verify(challenge, 256, proof);",
						"}",
					].join("\n"),
					newText: [
						"export function verify(proof: Proof) {",
						"  return vdf.verify(challenge, 256, proof);",
						"}",
					].join("\n"),
				},
			],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("256");
		expect(content).not.toContain("100");
		expect(content).not.toMatch(/{\n\n {2}return/);
		expect(content).toContain("const tail = true;");
	});

	it("does not replace a three-line block when a non-blank line sits before the closing brace", async () => {
		const testFile = join(testDir, "verify-extra-before-close.ts");
		writeFileSync(
			testFile,
			[
				"export function verify(proof: Proof) {",
				"  return vdf.verify(challenge, 100, proof);",
				"  audit(proof);",
				"}",
				"const tail = true;",
				"",
			].join("\n"),
		);

		await expect(
			editTool.execute("test-anchor-three-extra-before-close", {
				path: testFile,
				edits: [
					{
						oldText: [
							"export function verify(proof: Proof) {",
							"  return vdf.verify(challenge, 256, proof);",
							"}",
						].join("\n"),
						newText: [
							"export function verify(proof: Proof) {",
							"  return vdf.verify(challenge, 256, proof);",
							"}",
						].join("\n"),
					},
				],
			}),
		).rejects.toThrow(/Could not find the exact text/);

		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("100");
		expect(content).toContain("audit(proof);");
		expect(content).not.toContain("256");
		expect(content).toContain("const tail = true;");
	});

	it("does not replace a longer block from a three-line oldText with misaligned closing", async () => {
		const testFile = join(testDir, "short-buttons.jsx");
		const lines = ["const buttonsConfig = ["];
		for (let i = 0; i < 16; i++) {
			lines.push(`  { label: '${i}', pos: [0, 0, 0] },`);
		}
		lines.push("];", "const tail = true;", "");
		writeFileSync(testFile, lines.join("\n"));

		await expect(
			editTool.execute("test-anchor-three-misaligned", {
				path: testFile,
				edits: [
					{
						oldText: ["const buttonsConfig = [", "  { label: '0', pos: [1, 1, 1] },", "];"].join("\n"),
						newText: "const buttonsConfig = [];",
					},
				],
			}),
		).rejects.toThrow(/Could not find the exact text/);

		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("label: '15'");
		expect(content).toContain("const tail = true;");
	});

	it("does not replace a three-line block when the first line is repeated", async () => {
		const testFile = join(testDir, "dup-verify.ts");
		writeFileSync(
			testFile,
			[
				"export function verify(proof: Proof) {",
				"  return vdf.verify(challenge, 100, proof);",
				"}",
				"export function verify(proof: Proof) {",
				"  return vdf.verify(challenge, 200, proof);",
				"}",
				"",
			].join("\n"),
		);

		await expect(
			editTool.execute("test-anchor-three-dupe", {
				path: testFile,
				edits: [
					{
						oldText: [
							"export function verify(proof: Proof) {",
							"  return vdf.verify(challenge, 256, proof);",
							"}",
						].join("\n"),
						newText: [
							"export function verify(proof: Proof) {",
							"  return vdf.verify(challenge, 999, proof);",
							"}",
						].join("\n"),
					},
				],
			}),
		).rejects.toThrow(/Could not find the exact text/);

		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("100");
		expect(content).toContain("200");
		expect(content).not.toContain("999");
	});

	it("does not replace a long block from a much shorter oldText", async () => {
		const testFile = join(testDir, "long-buttons.jsx");
		const lines = ["const buttonsConfig = ["];
		for (let i = 0; i < 16; i++) {
			lines.push(`  { label: '${i}', pos: [0, 0, 0] },`);
		}
		lines.push("];", "const tail = true;", "");
		writeFileSync(testFile, lines.join("\n"));

		await expect(
			editTool.execute("test-anchor-too-short", {
				path: testFile,
				edits: [
					{
						oldText:
							"const buttonsConfig = [\n  { label: '0', pos: [1, 1, 1] },\n  { label: '1', pos: [1, 1, 1] },\n];",
						newText: "const buttonsConfig = [];",
					},
				],
			}),
		).rejects.toThrow(/Could not find the exact text/);

		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("label: '15'");
		expect(content).toContain("const tail = true;");
	});

	it("matches oldText that includes copied line numbers", async () => {
		const testFile = join(testDir, "numbered.jsx");
		writeFileSync(testFile, "const buttonsConfig = [\n  { label: 'C' },\n];\nconst tail = true;\n");

		const result = await editTool.execute("test-copied-line-numbers", {
			path: testFile,
			edits: [
				{
					oldText: "156|const buttonsConfig = [\n157|  { label: 'C' },\n158|];",
					newText: "const buttonsConfig = [\n  { label: 'D' },\n];",
				},
			],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		const content = readFileSync(testFile, "utf-8");
		expect(content).toContain("label: 'D'");
		expect(content).toContain("const tail = true;");
		expect(content).not.toContain("156|");
	});

	it("matches single-quoted oldText against double-quoted file lines", async () => {
		const testFile = join(testDir, "quotes.ts");
		writeFileSync(testFile, 'const label = "C";\nconst tail = true;\n');

		const result = await editTool.execute("test-quote-flex", {
			path: testFile,
			edits: [{ oldText: "const label = 'C';", newText: "const label = 'D';" }],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		expect(readFileSync(testFile, "utf-8")).toBe("const label = 'D';\nconst tail = true;\n");
	});

	it("names the nearest line instead of dumping a token hit list", async () => {
		const testFile = join(testDir, "readme-miss.md");
		writeFileSync(
			testFile,
			[
				"vdf.verify(challenge, 100, proof);",
				"vdf.verify(challenge, 100, proof, DISCRIMINANT_256);",
				"",
				"## FAQ",
				"After the current section.",
				"",
			].join("\n"),
		);

		await expect(
			editTool.execute("test-compact-miss", {
				path: testFile,
				edits: [
					{
						oldText:
							'After the current section.\nvdf.verify(challenge, 100, proof);\nimport type { SolveOptions } from "crypto-vdf";',
						newText: "After the current section.\nSee issue 31.",
					},
				],
			}),
		).rejects.toThrow(/nearest L5[\s\S]*5\| After the current section/);

		try {
			await editTool.execute("test-compact-miss-2", {
				path: testFile,
				edits: [
					{
						oldText:
							'After the current section.\nvdf.verify(challenge, 100, proof);\nimport type { SolveOptions } from "crypto-vdf";',
						newText: "After the current section.\nSee issue 31.",
					},
				],
			});
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			expect(message).not.toContain("Lines still containing");
			expect(message).not.toContain("Current text from the first hit");
			expect(message.split("\n").length).toBeLessThanOrEqual(6);
		}
	});

	it("should match tab-indented file against space-indented oldText", async () => {
		const testFile = join(testDir, "tab-indent.py");
		writeFileSync(testFile, "def run():\n\tprint('a')\n\tprint('b')\n");

		const result = await editTool.execute("test-tab-indent", {
			path: testFile,
			edits: [{ oldText: "    print('a')\n    print('b')\n", newText: "    print('c')\n    print('d')\n" }],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
		expect(readFileSync(testFile, "utf-8")).toBe("def run():\n\tprint('c')\n\tprint('d')\n");
	});

	it("should detect duplicates after fuzzy normalization", async () => {
		const testFile = join(testDir, "fuzzy-dups.txt");
		// Two lines that are identical after trailing whitespace is stripped
		writeFileSync(testFile, "hello world   \nhello world\n");

		await expect(
			editTool.execute("test-fuzzy-8", {
				path: testFile,
				edits: [{ oldText: "hello world", newText: "replaced" }],
			}),
		).rejects.toThrow(/Found 2 occurrences/);
	});

	it("should support fuzzy matching in multi-edit mode", async () => {
		const testFile = join(testDir, "fuzzy-multi.txt");
		writeFileSync(testFile, "console.log(\u2018hello\u2019);\nhello\u00A0world\n");

		await editTool.execute("test-fuzzy-9", {
			path: testFile,
			edits: [
				{ oldText: "console.log('hello');\n", newText: "console.log('world');\n" },
				{ oldText: "hello world\n", newText: "hello universe\n" },
			],
		});

		expect(readFileSync(testFile, "utf-8")).toBe("console.log('world');\nhello universe\n");
	});
});

describe("edit tool CRLF handling", () => {
	let testDir: string;

	beforeEach(() => {
		testDir = join(tmpdir(), `coding-agent-crlf-test-${Date.now()}`);
		mkdirSync(testDir, { recursive: true });
	});

	afterEach(() => {
		rmSync(testDir, { recursive: true, force: true });
	});

	it("should match LF oldText against CRLF file content", async () => {
		const testFile = join(testDir, "crlf-test.txt");

		writeFileSync(testFile, "line one\r\nline two\r\nline three\r\n");

		const result = await editTool.execute("test-crlf-1", {
			path: testFile,
			edits: [{ oldText: "line two\n", newText: "replaced line\n" }],
		});

		expect(getTextOutput(result)).toContain("Successfully replaced");
	});

	it("should preserve CRLF line endings after edit", async () => {
		const testFile = join(testDir, "crlf-preserve.txt");
		writeFileSync(testFile, "first\r\nsecond\r\nthird\r\n");

		await editTool.execute("test-crlf-2", {
			path: testFile,
			edits: [{ oldText: "second\n", newText: "REPLACED\n" }],
		});

		const content = readFileSync(testFile, "utf-8");
		expect(content).toBe("first\r\nREPLACED\r\nthird\r\n");
	});

	it("should preserve LF line endings for LF files", async () => {
		const testFile = join(testDir, "lf-preserve.txt");
		writeFileSync(testFile, "first\nsecond\nthird\n");

		await editTool.execute("test-lf-1", {
			path: testFile,
			edits: [{ oldText: "second\n", newText: "REPLACED\n" }],
		});

		const content = readFileSync(testFile, "utf-8");
		expect(content).toBe("first\nREPLACED\nthird\n");
	});

	it("should detect duplicates across CRLF/LF variants", async () => {
		const testFile = join(testDir, "mixed-endings.txt");

		writeFileSync(testFile, "hello\r\nworld\r\n---\r\nhello\nworld\n");

		await expect(
			editTool.execute("test-crlf-dup", {
				path: testFile,
				edits: [{ oldText: "hello\nworld\n", newText: "replaced\n" }],
			}),
		).rejects.toThrow(/Found 2 occurrences/);
	});

	it("should preserve UTF-8 BOM after edit", async () => {
		const testFile = join(testDir, "bom-test.txt");
		writeFileSync(testFile, "\uFEFFfirst\r\nsecond\r\nthird\r\n");

		await editTool.execute("test-bom", {
			path: testFile,
			edits: [{ oldText: "second\n", newText: "REPLACED\n" }],
		});

		const content = readFileSync(testFile, "utf-8");
		expect(content).toBe("\uFEFFfirst\r\nREPLACED\r\nthird\r\n");
	});

	it("should preserve CRLF line endings and BOM in multi-edit mode", async () => {
		const testFile = join(testDir, "bom-crlf-multi.txt");
		writeFileSync(testFile, "\uFEFFfirst\r\nsecond\r\nthird\r\nfourth\r\n");

		await editTool.execute("test-crlf-multi", {
			path: testFile,
			edits: [
				{ oldText: "second\n", newText: "SECOND\n" },
				{ oldText: "fourth\n", newText: "FOURTH\n" },
			],
		});

		const content = readFileSync(testFile, "utf-8");
		expect(content).toBe("\uFEFFfirst\r\nSECOND\r\nthird\r\nFOURTH\r\n");
	});
});
