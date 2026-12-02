import { describe, expect, it } from "vitest";
import { convertMessages } from "../src/providers/openai-completions.ts";
import type {
	AssistantMessage,
	Context,
	Model,
	OpenAICompletionsCompat,
	ToolResultMessage,
	Usage,
} from "../src/types.ts";

const emptyUsage: Usage = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

const jinjaCompat = {
	supportsStore: false,
	supportsDeveloperRole: false,
	supportsReasoningEffort: false,
	supportsUsageInStreaming: false,
	maxTokensField: "max_tokens",
	requiresToolResultName: false,
	requiresAssistantAfterToolResult: false,
	requiresThinkingAsText: true,
	requiresReasoningContentOnAssistantMessages: false,
	requiresJinjaSafeToolReplay: true,
	thinkingFormat: "openai",
	openRouterRouting: {},
	vercelGatewayRouting: {},
	zaiToolStream: false,
	supportsStrictMode: false,
	cacheControlFormat: undefined,
	sendSessionAffinityHeaders: false,
	supportsLongCacheRetention: false,
} satisfies Required<Omit<OpenAICompletionsCompat, "cacheControlFormat">> & {
	cacheControlFormat?: OpenAICompletionsCompat["cacheControlFormat"];
};

function lmStudioModel(): Model<"openai-completions"> {
	return {
		id: "lfm3-1.7b-mlx",
		name: "LFM",
		api: "openai-completions",
		provider: "lmstudio",
		baseUrl: "http://127.0.0.1:1234/v1",
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 32768,
		maxTokens: 4096,
		compat: jinjaCompat,
	};
}

describe("openai-completions jinja-safe replay (LM Studio)", () => {
	it("flattens assistant thinking+text to a single string", () => {
		const assistant: AssistantMessage = {
			role: "assistant",
			content: [
				{ type: "thinking", thinking: "plan the edit" },
				{ type: "text", text: "I'll patch index.html" },
				{
					type: "toolCall",
					id: "call_1",
					name: "edit",
					arguments: {
						path: "index.html",
						edits: [{ oldText: "a", newText: "b" }],
						offset: 0,
						limit: 80,
					},
				},
			],
			api: "openai-completions",
			provider: "lmstudio",
			model: "lfm3-1.7b-mlx",
			usage: emptyUsage,
			stopReason: "toolUse",
			timestamp: 2,
		};
		const context: Context = {
			messages: [
				{ role: "user", content: "fix calculator", timestamp: 1 },
				assistant,
			],
		};

		const messages = convertMessages(lmStudioModel(), context, jinjaCompat);
		const replay = messages[1] as { role: string; content?: unknown; tool_calls?: unknown[] };
		expect(replay.role).toBe("assistant");
		expect(typeof replay.content).toBe("string");
		expect(replay.content).toContain("plan the edit");
		expect(replay.content).toContain("patch index.html");

		const toolCall = (replay.tool_calls ?? [])[0] as {
			function: { arguments: string };
		};
		const args = JSON.parse(toolCall.function.arguments) as Record<string, unknown>;
		expect(typeof args.edits).toBe("string");
		expect(args.offset).toBe("0");
		expect(args.limit).toBe("80");
	});

	it("prefixes tool result text for Jinja format_argument", () => {
		const toolResult: ToolResultMessage = {
			role: "toolResult",
			toolCallId: "call_1",
			toolName: "read",
			content: [{ type: "text", text: "<body>...</body>" }],
			isError: false,
			timestamp: 3,
		};
		const assistant: AssistantMessage = {
			role: "assistant",
			content: [
				{
					type: "toolCall",
					id: "call_1",
					name: "read",
					arguments: { path: "index.html" },
				},
			],
			api: "openai-completions",
			provider: "lmstudio",
			model: "lfm3-1.7b-mlx",
			usage: emptyUsage,
			stopReason: "toolUse",
			timestamp: 2,
		};
		const context: Context = {
			messages: [
				{ role: "user", content: "read file", timestamp: 1 },
				assistant,
				toolResult,
			],
		};

		const messages = convertMessages(lmStudioModel(), context, jinjaCompat);
		const toolMsg = messages[2] as { role: string; content: string };
		expect(toolMsg.role).toBe("tool");
		expect(toolMsg.content.startsWith("Trek tool output:\n")).toBe(true);
		expect(toolMsg.content).toContain("<body>");
	});
});