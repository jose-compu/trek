/**
 * Chat model for a llama-server role. Used when the selected role source is local.
 * The saved API model in settings is left unchanged.
 */

import type { Model } from "@trek/ai";
import { DEFAULT_LMSTUDIO_BASE_URL } from "./types.ts";

export const LOCAL_LLAMA_PROVIDER = "local";
export const LMSTUDIO_PROVIDER = "lmstudio";

/**
 * Wall clock for one llama-server completion.
 * 4096 tokens at about 90 tok/s fits in a minute. This aborts a stream that keeps emitting.
 */
export const LOCAL_LLAMA_TIMEOUT_MS = 120_000;

/** LM Studio can run slowly on long “thinking” spans; do not use the llama-server budget. */
export const DEFAULT_LMSTUDIO_TIMEOUT_MS = 600_000;

export function lmStudioTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
	const raw = env.TREK_LMSTUDIO_TIMEOUT_MS?.trim();
	if (raw) {
		const n = Number.parseInt(raw, 10);
		if (Number.isFinite(n) && n > 0) {
			return n;
		}
	}
	return DEFAULT_LMSTUDIO_TIMEOUT_MS;
}

export function localProviderTimeoutMs(provider: string, env: NodeJS.ProcessEnv = process.env): number {
	return provider === LMSTUDIO_PROVIDER ? lmStudioTimeoutMs(env) : LOCAL_LLAMA_TIMEOUT_MS;
}

/** One or more models already loaded in LM Studio. No llama.cpp process. */
export function lmStudioChatModel(input: { modelId: string; endpoint?: string }): Model<"openai-completions"> {
	const endpoint = input.endpoint?.trim() || DEFAULT_LMSTUDIO_BASE_URL;
	return {
		id: input.modelId,
		name: input.modelId,
		api: "openai-completions",
		provider: LMSTUDIO_PROVIDER,
		baseUrl: endpoint,
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 8192,
		maxTokens: 4096,
		compat: {
			supportsStore: false,
			supportsDeveloperRole: false,
			supportsReasoningEffort: false,
			supportsUsageInStreaming: false,
			maxTokensField: "max_tokens",
			supportsStrictMode: false,
			requiresJinjaSafeToolReplay: true,
			requiresThinkingAsText: true,
		},
	};
}
