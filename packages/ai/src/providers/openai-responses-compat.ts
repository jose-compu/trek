import type { Model, OpenAIResponsesCompat } from "../types.ts";

export function getOpenAIResponsesCompat(
	model: Pick<Model<"openai-responses">, "compat" | "reasoning">,
): Required<OpenAIResponsesCompat> {
	return {
		sendSessionIdHeader: model.compat?.sendSessionIdHeader ?? true,
		supportsLongCacheRetention: model.compat?.supportsLongCacheRetention ?? true,
		supportsSeed: model.compat?.supportsSeed ?? false,
		supportsTemperature: model.compat?.supportsTemperature ?? !model.reasoning,
	};
}
