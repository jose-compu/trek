#!/usr/bin/env node

// Pack the built workspaces, install the tarballs into an isolated directory
// outside the repo (as a user would install the CLI), and check `trek --version`.
//
// Run from the repo root after `npm run build`:
//   node scripts/install-smoke.mjs [--out <dir>]
//
// Needs the npm registry for third-party dependencies. No API keys. No publish.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const packages = [
	{ directory: "packages/ai", name: "@trek/ai" },
	{ directory: "packages/tui", name: "@trek/tui" },
	{ directory: "packages/agent", name: "@trek/agent-core" },
	{ directory: "packages/coding-agent", name: "@trek/coding-agent" },
];

function run(command, args, options = {}) {
	console.log(`$ ${[command, ...args].join(" ")}`);
	const result = spawnSync(command, args, {
		cwd: options.cwd,
		env: options.env ?? process.env,
		encoding: "utf8",
		shell: process.platform === "win32",
		stdio: options.capture ? ["ignore", "pipe", options.captureStderr ? "pipe" : "inherit"] : "inherit",
	});
	if (result.status !== 0) {
		throw new Error(`Command failed (${result.status}): ${[command, ...args].join(" ")}`);
	}
	return `${result.stdout ?? ""}${options.captureStderr ? (result.stderr ?? "") : ""}`;
}

const repoRoot = process.cwd();
const rootPackage = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
if (rootPackage.name !== "trek-monorepo") {
	throw new Error("Run this script from the repository root");
}
const expectedVersion = JSON.parse(readFileSync(join(repoRoot, "packages/coding-agent/package.json"), "utf8")).version;

const outIndex = process.argv.indexOf("--out");
const outDir = outIndex >= 0 ? resolve(process.argv[outIndex + 1]) : mkdtempSync(join(tmpdir(), "trek-install-smoke-"));
rmSync(outDir, { force: true, recursive: true });
const tarballDir = join(outDir, "tarballs");
const installDir = join(outDir, "install");
const homeDir = join(outDir, "home");
mkdirSync(tarballDir, { recursive: true });
mkdirSync(installDir, { recursive: true });
mkdirSync(homeDir, { recursive: true });

const started = Date.now();
const dependencies = {};
for (const pkg of packages) {
	const output = run("npm", ["pack", "--json", "--pack-destination", tarballDir], { cwd: pkg.directory, capture: true });
	const packed = JSON.parse(output)[0];
	if (packed.name !== pkg.name) {
		throw new Error(`${pkg.directory} packed as ${packed.name}, expected ${pkg.name}`);
	}
	dependencies[pkg.name] = `file:${join(tarballDir, packed.filename)}`;
}

// `overrides` makes inter-package @trek/* deps resolve to the local tarballs instead of the registry.
writeFileSync(
	join(installDir, "package.json"),
	`${JSON.stringify({ private: true, dependencies, overrides: dependencies }, undefined, "\t")}\n`,
);
run("npm", ["install", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: installDir });
const installSeconds = (Date.now() - started) / 1000;

// Run outside the repo with an empty HOME so no local config or auth is picked up.
const trekBin = join(installDir, "node_modules", ".bin", process.platform === "win32" ? "trek.cmd" : "trek");
const env = { ...process.env, HOME: homeDir, USERPROFILE: homeDir };
// With a non-TTY stdin, trek runs non-interactive and routes all CLI output (including
// --version) to stderr to keep stdout protocol-clean, so read both streams.
const version = run(trekBin, ["--version"], { cwd: outDir, env, capture: true, captureStderr: true }).trim();
console.log(`trek --version: ${version}`);
console.log(`pack + install: ${installSeconds.toFixed(1)}s`);

if (version !== expectedVersion) {
	console.error(`Expected ${expectedVersion}, got ${version}`);
	process.exit(1);
}
console.log(`OK: installed trek ${version} from local tarballs in ${installDir}`);
