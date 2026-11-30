import type { ModelThinkingLevel } from "../types.ts";

/** Values accepted by OpenAI Responses `reasoning.effort` (GPT-5.x rejects `minimal`). */
export const OPENAI_RESPONSES_REASONING_EFFORTS = new Set([
	"none",
	"low",
	"medium",
	"high",
	"xhigh",
]);

/**
 * Map Trek thinking levels to an OpenAI Responses reasoning effort string.
 */
export function mapOpenAIResponsesReasoningEffort(
	thinkingLevelMap: Record<string, string | null> | undefined,
	trekLevel: ModelThinkingLevel,
): string {
	if (trekLevel === "off") {
		const off = thinkingLevelMap?.off;
		if (off !== undefined && off !== null) {
			return off;
		}
		return "none";
	}
	const mapped = thinkingLevelMap?.[trekLevel];
	if (mapped !== undefined && mapped !== null) {
		return mapped;
	}
	let effort = trekLevel;
	if (effort === "minimal") {
		effort = "low";
	}
	if (!OPENAI_RESPONSES_REASONING_EFFORTS.has(effort)) {
		return "low";
	}
	return effort;
}