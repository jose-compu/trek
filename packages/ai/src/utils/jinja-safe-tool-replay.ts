/**
 * LM Studio's Jinja engine lacks `is sequence`. Tool replay with numeric JSON,
 * JSON arrays in tool arguments, or multipart chat `content` triggers
 * "Unknown test: sequence".
 * @see https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2233
 */

const TOOL_RESULT_PREFIX = "Trek tool output:\n";

/** Recursively sanitize tool-call JSON for replay through Jinja chat templates. */
export function jinjaSafeJsonValue(value: unknown): unknown {
	if (typeof value === "number" && Number.isFinite(value)) {
		return String(value);
	}
	if (typeof value === "bigint") {
		return value.toString();
	}
	if (Array.isArray(value)) {
		const items = value.map((entry) => jinjaSafeJsonValue(entry));
		return JSON.stringify(items);
	}
	if (value && typeof value === "object") {
		const out: Record<string, unknown> = {};
		for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
			out[key] = jinjaSafeJsonValue(entry);
		}
		return out;
	}
	return value;
}

export function jinjaSafeToolCallArgumentsString(args: unknown): string {
	try {
		return JSON.stringify(jinjaSafeJsonValue(args ?? {}));
	} catch {
		return "{}";
	}
}

/** Prefix tool text so LM Studio does not parse the body as JSON for Jinja format_argument. */
export function jinjaSafeToolResultContent(text: string): string {
	if (!text) {
		return TOOL_RESULT_PREFIX;
	}
	if (text.startsWith(TOOL_RESULT_PREFIX)) {
		return text;
	}
	return `${TOOL_RESULT_PREFIX}${text}`;
}
