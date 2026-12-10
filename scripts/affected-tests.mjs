#!/usr/bin/env node

/**
 * Affected-test planner shared by the pre-commit hook and CI.
 *
 * Runs only workspaces whose source or reverse-deps changed. Docs-only changes
 * skip. Global files (lockfiles, toolchain, CI config, test runner, scripts,
 * shared root files) run the full suite. TREK_FULL_TESTS=1 (or the older
 * TREK_FULL_TEST=1) forces the full suite.
 *
 * Changed files come from, in order: CLI args, TREK_AFFECTED_FILES (newline
 * separated), `--base <rev>` / TREK_AFFECTED_BASE (diff from the merge base of
 * <rev> and HEAD; an unknown rev runs the full suite), or the staged set.
 *
 * TREK_TEST_SHARD=i/n splits whole-package vitest runs across CI jobs; the
 * small suites and explicit test-file runs only run on shard 1.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** Workspace dir under packages/ → npm -w name. Order is run order. */
export const WORKSPACES = [
	{ dir: "tui", name: "@trek/tui", runner: "node-test" },
	{ dir: "ai", name: "@trek/ai", runner: "vitest" },
	{ dir: "agent", name: "@trek/agent-core", runner: "vitest" },
	{ dir: "coding-agent", name: "@trek/coding-agent", runner: "vitest" },
];

/** If this package’s source changes, also retest these packages. */
export const DEPENDENTS = {
	tui: ["coding-agent"],
	ai: ["agent", "coding-agent"],
	agent: ["coding-agent"],
	"coding-agent": [],
};

const SKIP_RE = /\.(md|mdx)$/i;
const TEST_RE = /\.(?:test|spec)\.(?:ts|js|mjs|cjs)$/;
const WIDE_RE = /(?:^|\/)(?:package\.json|package-lock\.json|vitest(?:\.\w+)?\.config\.ts|tsconfig[^/]*\.json)$/;

function isSkipFile(file) {
	if (SKIP_RE.test(file)) {
		return true;
	}
	if (file === "LICENSE" || file.startsWith("LICENSE.")) {
		return true;
	}
	return false;
}

function isFullTrigger(file) {
	if (file === "package.json" || file === "package-lock.json" || file === "test.sh") {
		return true;
	}
	if (file.startsWith(".husky/") || file.startsWith(".github/")) {
		return true;
	}
	if (/(?:^|\/)(?:npm-shrinkwrap\.json|\.nvmrc|\.node-version|\.npmrc|\.tool-versions)$/.test(file)) {
		return true;
	}
	if (/^(?:biome\.jsonc?|tsconfig(?:\.\w+)?\.json)$/.test(file)) {
		return true;
	}
	if (file.startsWith("scripts/") && !file.startsWith("scripts/affected-tests")) {
		return true;
	}
	return false;
}

function isSelfTestFile(file) {
	return file === "scripts/affected-tests.mjs" || file === "scripts/affected-tests.test.mjs";
}

function workspaceOf(file) {
	const match = /^packages\/([^/]+)\//.exec(file);
	if (!match) {
		return undefined;
	}
	return WORKSPACES.find((item) => item.dir === match[1]);
}

function isTestFile(file) {
	return TEST_RE.test(file);
}

export function expandDependents(dirs) {
	const out = new Set(dirs);
	let grew = true;
	while (grew) {
		grew = false;
		for (const dir of [...out]) {
			for (const next of DEPENDENTS[dir] ?? []) {
				if (!out.has(next)) {
					out.add(next);
					grew = true;
				}
			}
		}
	}
	return WORKSPACES.map((item) => item.dir).filter((dir) => out.has(dir));
}

function relInPackage(file, dir) {
	return relative(`packages/${dir}`, file);
}

/**
 * @param {string[]} files
 * @returns {{
 *   kind: "skip" | "full" | "self" | "packages";
 *   reason: string;
 *   runs: Array<{ dir: string; name: string; mode: "all" | "files"; files: string[]; reason: string }>;
 * }}
 */
export function planAffectedTests(files) {
	const staged = [...new Set(files.map((file) => file.trim()).filter(Boolean))];
	const code = staged.filter((file) => !isSkipFile(file));
	if (code.length === 0) {
		return { kind: "skip", reason: "docs only", runs: [] };
	}
	if (code.every(isSelfTestFile) && code.some((file) => file.endsWith(".mjs"))) {
		return { kind: "self", reason: "affected-tests planner", runs: [] };
	}
	if (code.some(isFullTrigger)) {
		const hit = code.find(isFullTrigger) ?? "root";
		return { kind: "full", reason: hit, runs: [] };
	}

	/** @type {Map<string, { source: string[]; tests: string[]; wide: boolean }>} */
	const direct = new Map();
	const unknown = [];
	for (const file of code) {
		const workspace = workspaceOf(file);
		if (!workspace) {
			unknown.push(file);
			continue;
		}
		const bucket = direct.get(workspace.dir) ?? { source: [], tests: [], wide: false };
		if (WIDE_RE.test(file)) {
			bucket.wide = true;
		} else if (isTestFile(file)) {
			bucket.tests.push(relInPackage(file, workspace.dir));
		} else {
			bucket.source.push(relInPackage(file, workspace.dir));
		}
		direct.set(workspace.dir, bucket);
	}
	if (unknown.length > 0) {
		return { kind: "full", reason: unknown[0], runs: [] };
	}

	const affected = expandDependents([...direct.keys()]);
	const runs = [];
	for (const dir of affected) {
		const workspace = WORKSPACES.find((item) => item.dir === dir);
		if (!workspace) {
			continue;
		}
		const own = direct.get(dir);
		const forcedByDep = expandDependents([...direct.keys()].filter((item) => item !== dir)).includes(dir);
		if (!own || forcedByDep || own.wide || own.source.length > 0 || workspace.runner !== "vitest") {
			runs.push({
				dir,
				name: workspace.name,
				mode: "all",
				files: [],
				reason: !own ? "dependency" : forcedByDep ? "dependency" : own.wide ? "config" : "source",
			});
			continue;
		}
		runs.push({
			dir,
			name: workspace.name,
			mode: "files",
			files: own.tests,
			reason: "tests",
		});
	}
	if (runs.length === 0) {
		return { kind: "skip", reason: "docs only", runs: [] };
	}
	return { kind: "packages", reason: runs.map((run) => run.name).join(", "), runs };
}

function gitStagedFiles() {
	return execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMRD"], {
		encoding: "utf8",
		cwd: ROOT,
	})
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);
}

/**
 * Git exports these to hooks (GIT_DIR in worktrees, GIT_INDEX_FILE always).
 * Tests that create temporary repos must not inherit them, or they write into
 * the real repository.
 */
const GIT_HOOK_ENV = [
	"GIT_DIR",
	"GIT_WORK_TREE",
	"GIT_INDEX_FILE",
	"GIT_COMMON_DIR",
	"GIT_OBJECT_DIRECTORY",
	"GIT_ALTERNATE_OBJECT_DIRECTORIES",
	"GIT_PREFIX",
];

export function testEnv(env = process.env) {
	const out = { ...env };
	for (const key of GIT_HOOK_ENV) {
		delete out[key];
	}
	return out;
}

/** Parse "i/n" into { index, count }, or undefined when unset or invalid. */
export function parseShard(value) {
	const match = /^(\d+)\/(\d+)$/.exec(value ?? "");
	if (!match) {
		return undefined;
	}
	const index = Number(match[1]);
	const count = Number(match[2]);
	if (count < 1 || index < 1 || index > count) {
		return undefined;
	}
	return { index, count };
}

function run(command, args, cwd = ROOT) {
	console.log(`$ ${command} ${args.join(" ")}`);
	const result = spawnSync(command, args, { cwd, stdio: "inherit", env: testEnv() });
	if (result.status !== 0) {
		process.exit(result.status ?? 1);
	}
	return result;
}

/** Workspaces big enough to split across CI shards. */
const SHARDED = new Set(["coding-agent"]);

function runWorkspace(runSpec, shard) {
	const cwd = join(ROOT, "packages", runSpec.dir);
	const workspace = WORKSPACES.find((item) => item.dir === runSpec.dir);
	const split = shard && shard.count > 1 && runSpec.mode === "all" && SHARDED.has(runSpec.dir);
	if (shard && shard.count > 1 && !split && shard.index !== 1) {
		console.log(`Skipping ${runSpec.name} on shard ${shard.index}/${shard.count} (runs on shard 1).`);
		return;
	}
	if (runSpec.mode === "files") {
		// Deleted test files have nothing left to run.
		const files = runSpec.files.filter((file) => existsSync(join(cwd, file)));
		if (files.length === 0) {
			console.log(`No remaining ${runSpec.name} test files to run.`);
			return;
		}
		run("npx", ["vitest", "--run", "--reporter=verbose", ...files], cwd);
		return;
	}
	if (workspace?.runner === "vitest") {
		const extra = split ? [`--shard=${shard.index}/${shard.count}`] : [];
		run("npm", ["test", "-w", runSpec.name, "--if-present", "--", "--reporter=verbose", ...extra]);
		return;
	}
	run("npm", ["test", "-w", runSpec.name, "--if-present"]);
}

/** Every workspace, plus the planner's own tests (shard 1 only). */
function runFull(shard) {
	for (const workspace of WORKSPACES) {
		runWorkspace({ dir: workspace.dir, name: workspace.name, mode: "all", files: [], reason: "full" }, shard);
	}
	if (!shard || shard.index === 1) {
		run("node", ["--test", "scripts/affected-tests.test.mjs"]);
	}
}

/** Files changed between the merge base of `base` and HEAD, or undefined if `base` is unknown. */
export function changedSince(base, cwd = ROOT) {
	const git = (args) => execFileSync("git", args, { encoding: "utf8", cwd, env: testEnv(), stdio: ["ignore", "pipe", "ignore"] });
	try {
		if (!base || /^0+$/.test(base)) {
			return undefined;
		}
		git(["cat-file", "-e", `${base}^{commit}`]);
		const mergeBase = git(["merge-base", base, "HEAD"]).trim();
		return git(["diff", "--name-only", mergeBase, "HEAD"])
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean);
	} catch {
		return undefined;
	}
}

function printPlan(plan) {
	if (plan.kind === "skip") {
		console.log(`Affected tests: skip (${plan.reason}).`);
		return;
	}
	if (plan.kind === "full") {
		console.log(`Affected tests: full suite (${plan.reason}).`);
		return;
	}
	if (plan.kind === "self") {
		console.log(`Affected tests: ${plan.reason}.`);
		return;
	}
	const parts = plan.runs.map((item) => {
		if (item.mode === "all") {
			return `${item.name} [${item.reason}]`;
		}
		return `${item.name} tests ${item.files.join(" ")}`;
	});
	console.log(`Affected tests: ${parts.join("; ")}`);
}

function isTruthy(value) {
	return value === "1" || value === "true";
}

/** Resolve the plan from argv and env without running anything. */
export function resolvePlan(argv, env = process.env) {
	if (argv.includes("--full") || isTruthy(env.TREK_FULL_TESTS) || isTruthy(env.TREK_FULL_TEST)) {
		return { kind: "full", reason: "forced full run", runs: [] };
	}
	const baseIndex = argv.indexOf("--base");
	const base = baseIndex >= 0 ? argv[baseIndex + 1] : env.TREK_AFFECTED_BASE;
	const rest = argv.filter((arg, index) => !arg.startsWith("--") && (baseIndex < 0 || index !== baseIndex + 1));
	let files;
	if (rest.length > 0) {
		files = rest;
	} else if (env.TREK_AFFECTED_FILES) {
		files = env.TREK_AFFECTED_FILES.split("\n");
	} else if (base) {
		files = changedSince(base);
		if (!files) {
			return { kind: "full", reason: `base ${base} not reachable`, runs: [] };
		}
	} else {
		files = gitStagedFiles();
	}
	return planAffectedTests(files);
}

function main() {
	const argv = process.argv.slice(2);
	const printOnly = argv.includes("--print");
	const plan = resolvePlan(argv);
	printPlan(plan);
	const outIndex = argv.indexOf("--github-output");
	if (outIndex >= 0 && process.env.GITHUB_OUTPUT) {
		appendFileSync(process.env.GITHUB_OUTPUT, `kind=${plan.kind}\nreason=${plan.reason.replace(/\n/g, " ")}\n`);
	}
	if (printOnly) {
		console.log(JSON.stringify(plan, null, "\t"));
		return;
	}
	const shard = parseShard(process.env.TREK_TEST_SHARD);
	if (plan.kind === "skip") {
		return;
	}
	if (plan.kind === "full") {
		runFull(shard);
		return;
	}
	if (plan.kind === "self") {
		if (!shard || shard.index === 1) {
			run("node", ["--test", "scripts/affected-tests.test.mjs"]);
		}
		return;
	}
	for (const item of plan.runs) {
		runWorkspace(item, shard);
	}
}

const invoked = process.argv[1] ? fileURLToPath(pathToFileURL(resolve(process.argv[1]))) : "";
if (invoked && fileURLToPath(import.meta.url) === invoked) {
	main();
}
