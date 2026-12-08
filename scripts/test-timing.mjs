#!/usr/bin/env node

// Summarize unit-suite timing from a `./test.sh` log.
// Usage: node scripts/test-timing.mjs <test-log> <wall-seconds> [--json <out.json>]
// Prints a Markdown table (for $GITHUB_STEP_SUMMARY) and optionally writes JSON.

import { readFileSync, writeFileSync } from "node:fs";

const [logPath, wallSecondsArg, ...rest] = process.argv.slice(2);
if (!logPath || wallSecondsArg === undefined) {
	console.error("Usage: node scripts/test-timing.mjs <test-log> <wall-seconds> [--json <out.json>]");
	process.exit(2);
}
const jsonIndex = rest.indexOf("--json");
const jsonPath = jsonIndex >= 0 ? rest[jsonIndex + 1] : undefined;

// Strip ANSI color codes so vitest output parses the same with or without a TTY.
const lines = readFileSync(logPath, "utf8")
	.replace(/\u001b\[[0-9;]*m/g, "")
	.split(/\r?\n/);

const workspaces = [];
let current;
for (const line of lines) {
	const header = /^> (@?[^@\s]+(?:\/[^@\s]+)?)@\S+ test$/.exec(line);
	if (header && header[1] !== "trek-monorepo") {
		current = { name: header[1], tests: undefined, seconds: undefined };
		workspaces.push(current);
		continue;
	}
	if (!current) continue;

	// vitest: "      Tests  347 passed | 776 skipped (1123)" and "   Duration  5.29s (...)"
	const vitestTests = /^\s+Tests\s+(.+)$/.exec(line);
	if (vitestTests) current.tests = vitestTests[1].trim();
	const vitestDuration = /^\s+Duration\s+([\d.]+)(ms|s)\b/.exec(line);
	if (vitestDuration) {
		const value = Number(vitestDuration[1]);
		current.seconds = vitestDuration[2] === "ms" ? value / 1000 : value;
	}

	// node:test TAP footer: "# tests 639" ... "# duration_ms 2198.23"
	const tapTests = /^# tests (\d+)$/.exec(line);
	if (tapTests) current.tests = `${tapTests[1]} run`;
	const tapDuration = /^# duration_ms ([\d.]+)$/.exec(line);
	if (tapDuration) current.seconds = Number(tapDuration[1]) / 1000;
}

const wallSeconds = Number(wallSecondsArg);
const summary = {
	wallSeconds,
	workspaces: workspaces.map((w) => ({ name: w.name, tests: w.tests ?? null, seconds: w.seconds ?? null })),
};

const formatSeconds = (s) => (typeof s === "number" ? `${s.toFixed(2)}s` : "n/a");
const rows = summary.workspaces.map(
	(w) => `| \`${w.name}\` | ${(w.tests ?? "n/a").replaceAll("|", "\\|")} | ${formatSeconds(w.seconds)} |`,
);
console.log(
	[
		"### Unit suite timing",
		"",
		"| Workspace | Tests | Duration |",
		"|---|---|---|",
		...rows,
		`| **Total (wall clock, ./test.sh)** | | **${formatSeconds(wallSeconds)}** |`,
		"",
	].join("\n"),
);

if (jsonPath) {
	writeFileSync(jsonPath, `${JSON.stringify(summary, undefined, "\t")}\n`);
}
