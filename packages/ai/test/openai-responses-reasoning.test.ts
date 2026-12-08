import { afterEach, describe, expect, it, vi } from "vitest";
import { getModel } from "../src/models.ts";
import { streamOpenAIResponses } from "../src/providers/openai-responses.ts";
import { mapOpenAIResponsesReasoningEffort } from "../src/providers/openai-responses-reasoning.ts";

describe("OpenAI Responses reasoning effort", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});
	it("maps Trek minimal to low for GPT-5.4 mini", () => {
		const model = getModel("openai", "gpt-5.4-mini");
		expect(mapOpenAIResponsesReasoningEffort(model.thinkingLevelMap, "minimal")).toBe("low");
		expect(mapOpenAIResponsesReasoningEffort(model.thinkingLevelMap, "high")).toBe("high");
		expect(mapOpenAIResponsesReasoningEffort(model.thinkingLevelMap, "off")).toBe("none");
	});

	it("omits temperature for GPT-5.4 mini reasoning models", async () => {
		const model = getModel("openai", "gpt-5.4-mini");
		let capturedPayload: Record<string, unknown> | undefined;

		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response("data: [DONE]\n\n", {
				status: 200,
				headers: { "content-type": "text/event-stream" },
			}),
		);

		const stream = streamOpenAIResponses(
			model,
			{
				systemPrompt: "sys",
				messages: [{ role: "user", content: "hi", timestamp: Date.now() }],
			},
			{
				apiKey: "test-key",
				temperature: 0,
				topP: 1,
				reasoningEffort: "medium",
				onPayload: (payload) => {
					capturedPayload = payload as Record<string, unknown>;
				},
			},
		);

		for await (const event of stream) {
			if (event.type === "done" || event.type === "error") break;
		}

		expect(capturedPayload).not.toHaveProperty("temperature");
		expect(capturedPayload).not.toHaveProperty("top_p");
	});

	it("sends low in the request payload when Trek minimal is requested", async () => {
		const model = getModel("openai", "gpt-5.4-mini");
		let capturedPayload: Record<string, unknown> | undefined;

		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response("data: [DONE]\n\n", {
				status: 200,
				headers: { "content-type": "text/event-stream" },
			}),
		);

		const stream = streamOpenAIResponses(
			model,
			{
				systemPrompt: "sys",
				messages: [{ role: "user", content: "hi", timestamp: Date.now() }],
			},
			{
				apiKey: "test-key",
				reasoningEffort: "minimal",
				onPayload: (payload) => {
					capturedPayload = payload as Record<string, unknown>;
				},
			},
		);

		for await (const event of stream) {
			if (event.type === "done" || event.type === "error") break;
		}

		expect(capturedPayload?.reasoning).toEqual(
			expect.objectContaining({
				effort: "low",
			}),
		);
	});
});
