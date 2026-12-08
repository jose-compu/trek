// End-to-end smoke: spawn the real CLI against a mocked local OpenAI-compatible server.
// The server is an in-process HTTP listener on 127.0.0.1 that streams scripted
// chat-completions SSE. No live provider APIs, no API keys, no paid tokens.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ENV_AGENT_DIR } from "../src/config.ts";

const cliPath = resolve(__dirname, "../src/cli.ts");
const PROVIDER = "mock-local";
const MODEL = "mock-model";
const MOCK_API_KEY = "mock-local-key";

interface ChatMessage {
	role: string;
	content?: unknown;
	tool_call_id?: string;
}

interface RecordedRequest {
	method: string | undefined;
	url: string | undefined;
	headers: IncomingHttpHeaders;
	body: {
		model?: string;
		stream?: boolean;
		messages?: ChatMessage[];
		tools?: Array<{ function?: { name?: string } }>;
	};
}

type Delta = Record<string, unknown>;
type Reply = { deltas: Delta[]; finishReason: "stop" | "tool_calls" };
type Script = (request: RecordedRequest) => Reply;

const cleanups: Array<() => void> = [];

afterEach(() => {
	for (const cleanup of cleanups.splice(0).reverse()) {
		cleanup();
	}
});

function writeSse(res: ServerResponse, reply: Reply): void {
	const chunk = (delta: Delta, finishReason: string | null) => ({
		id: "chatcmpl-mock",
		object: "chat.completion.chunk",
		created: 0,
		model: MODEL,
		choices: [{ index: 0, delta, finish_reason: finishReason }],
	});
	res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
	for (const delta of reply.deltas) {
		res.write(`data: ${JSON.stringify(chunk(delta, null))}\n\n`);
	}
	res.write(`data: ${JSON.stringify(chunk({}, reply.finishReason))}\n\n`);
	res.write(
		`data: ${JSON.stringify({ ...chunk({}, null), choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`,
	);
	res.write("data: [DONE]\n\n");
	res.end();
}

async function startMockServer(script: Script): Promise<{ baseUrl: string; requests: RecordedRequest[] }> {
	const requests: RecordedRequest[] = [];
	const server: Server = createServer((req, res) => {
		let raw = "";
		req.setEncoding("utf8");
		req.on("data", (part: string) => {
			raw += part;
		});
		req.on("end", () => {
			const request: RecordedRequest = {
				method: req.method,
				url: req.url,
				headers: req.headers,
				body: raw ? JSON.parse(raw) : {},
			};
			requests.push(request);
			if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
				res.writeHead(404, { "content-type": "application/json" });
				res.end(JSON.stringify({ error: { message: `mock: no route ${req.method} ${req.url}` } }));
				return;
			}
			writeSse(res, script(request));
		});
	});
	await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
	cleanups.push(() => server.close());
	const { port } = server.address() as AddressInfo;
	return { baseUrl: `http://127.0.0.1:${port}/v1`, requests };
}

function createWorkspace(baseUrl: string): { agentDir: string; projectDir: string; homeDir: string } {
	const root = mkdtempSync(join(tmpdir(), "trek-e2e-mock-"));
	cleanups.push(() => rmSync(root, { recursive: true, force: true }));
	const agentDir = join(root, "agent");
	const projectDir = join(root, "project");
	const homeDir = join(root, "home");
	for (const dir of [agentDir, projectDir, homeDir]) {
		mkdirSync(dir, { recursive: true });
	}
	writeFileSync(
		join(agentDir, "models.json"),
		JSON.stringify(
			{
				providers: {
					[PROVIDER]: {
						baseUrl,
						api: "openai-completions",
						apiKey: MOCK_API_KEY,
						compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
						models: [{ id: MODEL, reasoning: false }],
					},
				},
			},
			null,
			2,
		),
	);
	return { agentDir, projectDir, homeDir };
}

// Drop anything that looks like a credential so the run cannot reach a real provider.
function isolatedEnv(agentDir: string, homeDir: string): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (/API_KEY|TOKEN|SECRET|PASSWORD|^AWS_|^GOOGLE_|^GCLOUD_|^AZURE_|^CLOUDFLARE_/i.test(key)) continue;
		env[key] = value;
	}
	return {
		...env,
		HOME: homeDir,
		USERPROFILE: homeDir,
		[ENV_AGENT_DIR]: agentDir,
		TREK_SKIP_VERSION_CHECK: "1",
		PI_NO_LOCAL_LLM: "1",
	};
}

async function runCli(
	args: string[],
	cwd: string,
	env: NodeJS.ProcessEnv,
): Promise<{ stdout: string; stderr: string; code: number | null }> {
	return await new Promise((resolveRun, reject) => {
		const child = spawn(process.execPath, [cliPath, "--provider", PROVIDER, "--model", MODEL, ...args], {
			cwd,
			env,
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

const lastMessage = (request: RecordedRequest): ChatMessage | undefined => request.body.messages?.at(-1);

describe("E2E smoke against a mocked local model server", () => {
	it("runs a write tool round-trip in print mode and prints the final reply", { timeout: 60_000 }, async () => {
		let toolCallSent = false;
		const { baseUrl, requests } = await startMockServer((request) => {
			if (lastMessage(request)?.role === "tool") {
				return { deltas: [{ role: "assistant", content: "Wrote hello.txt." }], finishReason: "stop" };
			}
			const offersWrite = request.body.tools?.some((tool) => tool.function?.name === "write");
			if (offersWrite && !toolCallSent) {
				toolCallSent = true;
				return {
					deltas: [
						{
							role: "assistant",
							tool_calls: [
								{
									index: 0,
									id: "call_mock_1",
									type: "function",
									function: {
										name: "write",
										arguments: JSON.stringify({ path: "hello.txt", content: "hello from mock\n" }),
									},
								},
							],
						},
					],
					finishReason: "tool_calls",
				};
			}
			return { deltas: [{ role: "assistant", content: "unexpected request" }], finishReason: "stop" };
		});
		const { agentDir, projectDir, homeDir } = createWorkspace(baseUrl);

		const result = await runCli(
			["-p", "Create hello.txt containing: hello from mock"],
			projectDir,
			isolatedEnv(agentDir, homeDir),
		);

		expect(result.code, result.stderr).toBe(0);
		expect(result.stdout.trim()).toBe("Wrote hello.txt.");
		expect(existsSync(join(projectDir, "hello.txt"))).toBe(true);
		expect(readFileSync(join(projectDir, "hello.txt"), "utf8")).toBe("hello from mock\n");

		const chatRequests = requests.filter((request) => request.url === "/v1/chat/completions");
		expect(chatRequests).toHaveLength(2);
		expect(requests).toHaveLength(chatRequests.length);
		for (const request of chatRequests) {
			expect(request.headers.authorization).toBe(`Bearer ${MOCK_API_KEY}`);
			expect(request.body.model).toBe(MODEL);
			expect(request.body.stream).toBe(true);
		}
		expect(JSON.stringify(lastMessage(chatRequests[0])?.content)).toContain("Create hello.txt");
		const toolResult = lastMessage(chatRequests[1]);
		expect(toolResult?.role).toBe("tool");
		expect(toolResult?.tool_call_id).toBe("call_mock_1");
	});

	it("streams a plain reply as JSON events in --mode json", { timeout: 60_000 }, async () => {
		const { baseUrl, requests } = await startMockServer(() => ({
			deltas: [{ role: "assistant", content: "mock " }, { content: "reply" }],
			finishReason: "stop",
		}));
		const { agentDir, projectDir, homeDir } = createWorkspace(baseUrl);

		const result = await runCli(["--mode", "json", "Say hi"], projectDir, isolatedEnv(agentDir, homeDir));

		expect(result.code, result.stderr).toBe(0);
		const events = result.stdout
			.split("\n")
			.filter((line) => line.trim().length > 0)
			.map((line) => JSON.parse(line) as { type: string; messages?: Array<{ role: string; content?: unknown }> });
		const agentEnd = events.find((event) => event.type === "agent_end");
		expect(agentEnd).toBeDefined();
		const assistant = agentEnd?.messages?.filter((message) => message.role === "assistant").at(-1);
		expect(JSON.stringify(assistant?.content)).toContain("mock reply");
		expect(requests).toHaveLength(1);
	});
});
