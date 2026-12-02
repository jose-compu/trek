// Ship-gate smoke: a Pi plugin sample installs with `trek install npm:<pkg>` and runs.
//
// Offline (always): examples/extensions/with-deps (registers `parse_duration`, depends on `ms`)
// and `ms` are `npm pack`ed and served by an in-process npm registry on 127.0.0.1, so the real
// `npm:` install path (npm install --prefix <agentDir>/npm, dependency resolution, settings
// update) runs without the network. A mocked OpenAI-compatible model server then calls the
// plugin tool.
//
// Public (TREK_PUBLIC_PLUGIN_SMOKE=1): installs the public `pi-agent-extensions` package from the
// real npm registry and calls its `todo` tool the same way.
//
// No provider APIs, no API keys.

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENV_AGENT_DIR } from "../src/config.ts";

const cliPath = resolve(__dirname, "../src/cli.ts");
const sampleDir = resolve(__dirname, "../examples/extensions/with-deps");
const msDir = resolve(__dirname, "../../../node_modules/ms");
const PUBLIC_PLUGIN = "pi-agent-extensions";
const PUBLIC_PLUGIN_VERSION = "0.5.6";
const PROVIDER = "mock-local";
const MODEL = "mock-model";

interface PackedPackage {
	name: string;
	version: string;
	manifest: Record<string, unknown>;
	tarball: string;
	shasum: string;
	integrity: string;
}

interface ChatRequest {
	messages?: Array<{ role: string; content?: unknown; tool_call_id?: string }>;
	tools?: Array<{ function?: { name?: string } }>;
}

interface ToolCallPlan {
	name: string;
	arguments: Record<string, unknown>;
}

interface Sandbox {
	root: string;
	agentDir: string;
	projectDir: string;
	homeDir: string;
	chatRequests: ChatRequest[];
	extraEnv: NodeJS.ProcessEnv;
}

const servers: Array<{ close: () => void }> = [];
const roots: string[] = [];

afterAll(() => {
	for (const server of servers.splice(0)) {
		server.close();
	}
	for (const root of roots.splice(0)) {
		rmSync(root, { recursive: true, force: true });
	}
});

function pack(directory: string, destination: string): PackedPackage {
	const result = spawnSync("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", destination], {
		cwd: directory,
		encoding: "utf8",
		shell: process.platform === "win32",
	});
	if (result.status !== 0) {
		throw new Error(`npm pack failed in ${directory}: ${result.stderr}`);
	}
	const packed = JSON.parse(result.stdout)[0] as { name: string; version: string; filename: string };
	const tarball = join(destination, basename(packed.filename));
	const bytes = readFileSync(tarball);
	return {
		name: packed.name,
		version: packed.version,
		manifest: JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as Record<string, unknown>,
		tarball,
		shasum: createHash("sha1").update(bytes).digest("hex"),
		integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}`,
	};
}

async function listen(handler: (req: IncomingMessage, res: ServerResponse, body: string) => void): Promise<string> {
	const server = createServer((req, res) => {
		let body = "";
		req.setEncoding("utf8");
		req.on("data", (part: string) => {
			body += part;
		});
		req.on("end", () => handler(req, res, body));
	});
	await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
	servers.push(server);
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

// Minimal npm registry: packument at /<name>, tarball at /-/<file>. Old publish times so a
// min-release-age npm setting cannot reject the packages.
async function startRegistry(packages: PackedPackage[], requests: string[]): Promise<string> {
	const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
	const byFile = new Map(packages.map((pkg) => [basename(pkg.tarball), pkg]));
	let baseUrl = "";
	baseUrl = await listen((req, res) => {
		const path = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
		requests.push(`${req.method} ${path}`);
		const file = path.startsWith("/-/") ? byFile.get(path.slice(3)) : undefined;
		if (file) {
			res.writeHead(200, { "content-type": "application/octet-stream" });
			res.end(readFileSync(file.tarball));
			return;
		}
		const pkg = byName.get(path.slice(1));
		if (req.method !== "GET" || !pkg) {
			res.writeHead(404, { "content-type": "application/json" });
			res.end(JSON.stringify({ error: "not found" }));
			return;
		}
		const publishedAt = "2020-01-01T00:00:00.000Z";
		res.writeHead(200, { "content-type": "application/json" });
		res.end(
			JSON.stringify({
				name: pkg.name,
				"dist-tags": { latest: pkg.version },
				versions: {
					[pkg.version]: {
						...pkg.manifest,
						_id: `${pkg.name}@${pkg.version}`,
						dist: {
							tarball: `${baseUrl}/-/${basename(pkg.tarball)}`,
							shasum: pkg.shasum,
							integrity: pkg.integrity,
						},
					},
				},
				time: { created: publishedAt, modified: publishedAt, [pkg.version]: publishedAt },
			}),
		);
	});
	return baseUrl;
}

function sse(res: ServerResponse, delta: Record<string, unknown>, finishReason: "stop" | "tool_calls"): void {
	const chunk = (d: Record<string, unknown>, finish: string | null) =>
		`data: ${JSON.stringify({ id: "mock", object: "chat.completion.chunk", created: 0, model: MODEL, choices: [{ index: 0, delta: d, finish_reason: finish }] })}\n\n`;
	res.writeHead(200, { "content-type": "text/event-stream" });
	res.end(`${chunk(delta, null)}${chunk({}, finishReason)}data: [DONE]\n\n`);
}

// Calls `plan.name` once if the run offers it, then echoes the tool result as the final reply.
async function startModelServer(plan: ToolCallPlan, requests: ChatRequest[]): Promise<string> {
	const baseUrl = await listen((req, res, body) => {
		if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
			res.writeHead(404);
			res.end();
			return;
		}
		const request = JSON.parse(body) as ChatRequest;
		requests.push(request);
		const last = request.messages?.at(-1);
		if (last?.role === "tool") {
			sse(res, { role: "assistant", content: `Tool said: ${JSON.stringify(last.content)}` }, "stop");
			return;
		}
		if (request.tools?.some((tool) => tool.function?.name === plan.name)) {
			sse(
				res,
				{
					role: "assistant",
					tool_calls: [
						{
							index: 0,
							id: "call_plugin",
							type: "function",
							function: { name: plan.name, arguments: JSON.stringify(plan.arguments) },
						},
					],
				},
				"tool_calls",
			);
			return;
		}
		sse(res, { role: "assistant", content: "plugin tool missing" }, "stop");
	});
	return `${baseUrl}/v1`;
}

async function createSandbox(plan: ToolCallPlan, extraEnv: NodeJS.ProcessEnv = {}): Promise<Sandbox> {
	const root = mkdtempSync(join(tmpdir(), "trek-pi-plugin-"));
	roots.push(root);
	const sandbox: Sandbox = {
		root,
		agentDir: join(root, "agent"),
		projectDir: join(root, "project"),
		homeDir: join(root, "home"),
		chatRequests: [],
		extraEnv,
	};
	for (const dir of [sandbox.agentDir, sandbox.projectDir, sandbox.homeDir]) {
		mkdirSync(dir, { recursive: true });
	}
	writeFileSync(join(root, "npmrc"), "");
	const modelBaseUrl = await startModelServer(plan, sandbox.chatRequests);
	writeFileSync(
		join(sandbox.agentDir, "models.json"),
		JSON.stringify({
			providers: {
				[PROVIDER]: {
					baseUrl: modelBaseUrl,
					api: "openai-completions",
					apiKey: "mock-local-key",
					compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
					models: [{ id: MODEL, reasoning: false }],
				},
			},
		}),
	);
	return sandbox;
}

// Strip credentials and inherited npm config; HOME and the agent dir are the sandbox.
function cliEnv(sandbox: Sandbox): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (/API_KEY|TOKEN|SECRET|PASSWORD|^AWS_|^GOOGLE_|^GCLOUD_|^AZURE_|^CLOUDFLARE_|^npm_config_/i.test(key))
			continue;
		env[key] = value;
	}
	return {
		...env,
		HOME: sandbox.homeDir,
		USERPROFILE: sandbox.homeDir,
		[ENV_AGENT_DIR]: sandbox.agentDir,
		TREK_SKIP_VERSION_CHECK: "1",
		PI_NO_LOCAL_LLM: "1",
		npm_config_cache: join(sandbox.root, "npm-cache"),
		npm_config_userconfig: join(sandbox.root, "npmrc"),
		npm_config_audit: "false",
		npm_config_fund: "false",
		npm_config_update_notifier: "false",
		...sandbox.extraEnv,
	};
}

async function runCli(
	sandbox: Sandbox,
	args: string[],
): Promise<{ stdout: string; stderr: string; code: number | null }> {
	return await new Promise((resolveRun, reject) => {
		const child = spawn(process.execPath, [cliPath, ...args], {
			cwd: sandbox.projectDir,
			env: cliEnv(sandbox),
			stdio: ["ignore", "pipe", "pipe"],
		});
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (part) => {
			stdout += part.toString();
		});
		child.stderr.on("data", (part) => {
			stderr += part.toString();
		});
		child.on("error", reject);
		child.on("close", (code) => resolveRun({ stdout, stderr, code }));
	});
}

async function expectInstalled(sandbox: Sandbox, name: string, version: string): Promise<void> {
	const spec = `npm:${name}@${version}`;
	const install = await runCli(sandbox, ["install", spec]);
	expect(install.code, `${install.stdout}\n${install.stderr}`).toBe(0);
	expect(existsSync(join(sandbox.agentDir, "npm", "node_modules", name, "package.json"))).toBe(true);

	const settings = JSON.parse(readFileSync(join(sandbox.agentDir, "settings.json"), "utf8")) as {
		packages?: unknown[];
	};
	expect(JSON.stringify(settings.packages)).toContain(spec);

	const list = await runCli(sandbox, ["list"]);
	expect(list.code, list.stderr).toBe(0);
	expect(`${list.stdout}${list.stderr}`).toContain(name);
}

async function expectToolRuns(sandbox: Sandbox, plan: ToolCallPlan, prompt: string): Promise<string> {
	const run = await runCli(sandbox, ["--provider", PROVIDER, "--model", MODEL, "-p", prompt]);
	expect(run.code, run.stderr).toBe(0);
	// A broken extension is reported on stderr but does not change the exit code.
	expect(run.stderr).not.toContain("Failed to load extension");
	expect(sandbox.chatRequests).toHaveLength(2);
	expect(sandbox.chatRequests[0]?.tools?.map((tool) => tool.function?.name)).toContain(plan.name);
	const toolResult = sandbox.chatRequests[1]?.messages?.at(-1);
	expect(toolResult?.role).toBe("tool");
	expect(toolResult?.tool_call_id).toBe("call_plugin");
	return `${JSON.stringify(toolResult?.content)}\n${run.stdout}`;
}

describe("Pi plugin sample via trek install npm: (offline registry)", () => {
	const plan: ToolCallPlan = { name: "parse_duration", arguments: { duration: "2 days" } };
	const registryRequests: string[] = [];
	let sandbox: Sandbox;
	let sample: PackedPackage;

	beforeAll(async () => {
		const tarballs = mkdtempSync(join(tmpdir(), "trek-pi-plugin-tarballs-"));
		roots.push(tarballs);
		sample = pack(sampleDir, tarballs);
		const registryUrl = await startRegistry([sample, pack(msDir, tarballs)], registryRequests);
		sandbox = await createSandbox(plan, { npm_config_registry: `${registryUrl}/` });
	}, 60_000);

	it("installs examples/extensions/with-deps and its ms dependency", { timeout: 120_000 }, async () => {
		await expectInstalled(sandbox, sample.name, sample.version);
		expect(existsSync(join(sandbox.agentDir, "npm", "node_modules", "ms", "package.json"))).toBe(true);
		expect(registryRequests).toEqual(expect.arrayContaining([`GET /${sample.name}`, "GET /ms"]));
	});

	it("runs the installed parse_duration tool in a session", { timeout: 120_000 }, async () => {
		const output = await expectToolRuns(sandbox, plan, "How many ms is 2 days?");
		expect(output).toContain("2 days = 172800000 milliseconds");
	});
});

describe.skipIf(!process.env.TREK_PUBLIC_PLUGIN_SMOKE)(
	`Public Pi plugin ${PUBLIC_PLUGIN}@${PUBLIC_PLUGIN_VERSION} via trek install npm:`,
	() => {
		const plan: ToolCallPlan = { name: "todo", arguments: { action: "list" } };
		let sandbox: Sandbox;

		beforeAll(async () => {
			sandbox = await createSandbox(plan);
		});

		it("installs from the public npm registry", { timeout: 300_000 }, async () => {
			await expectInstalled(sandbox, PUBLIC_PLUGIN, PUBLIC_PLUGIN_VERSION);
		});

		it("runs its todo tool in a session", { timeout: 120_000 }, async () => {
			const output = await expectToolRuns(sandbox, plan, "List my todos.");
			expect(output).not.toContain("plugin tool missing");
		});
	},
);
