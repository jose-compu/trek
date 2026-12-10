/**
 * Structured layering ladder (#331): plan → execute, reflexive climb / drop, and
 * subtask contracts for lower-model runners.
 *
 * Pure helpers. The session keeps its existing climb / drop wiring; these functions give
 * one typed answer for "what does this LayerDecision mean on the current floor", one plan
 * shape the Planning floor hands to execution, and one deterministic join for subtasks.
 */

import { runToolSchedule, type ScheduledCall } from "../algebra/process-schedule.ts";
import {
	formatDelegateCard,
	formatDescalateCard,
	formatEscalateCard,
	type HierarchyRole,
	type LadderRole,
	resolveDescalateTarget,
	resolveEscalateTarget,
} from "./escalate.ts";
import { LAYER_JOIN, type LayerDecision, type LayerSubtaskResult, type LayerSubtaskStatus } from "./layer-decision.ts";
import type { ResolvedRuntime } from "./resolve.ts";

/** Which half of plan → execute owns the floor. Decision only routes. */
export type LadderPhase = "routing" | "planning" | "executing";

export type LadderPath = "planning-first" | "execution-first";

export type LadderMove = "stay" | "climb" | "drop" | "delegate" | "verify" | "ask_human" | "stop";

export interface LadderStep {
	move: LadderMove;
	from: HierarchyRole;
	to: HierarchyRole;
	phase: LadderPhase;
	confidence: LayerDecision["confidence"];
	reason: string;
	/** Climb, drop, and delegate carry a five-field handoff brief. */
	needsBrief: boolean;
}

export function phaseOfRole(role: HierarchyRole): LadderPhase {
	switch (role) {
		case "decision":
			return "routing";
		case "planning":
		case "frontier":
			return "planning";
		default:
			return "executing";
	}
}

function ladderFloor(role: HierarchyRole): LadderRole | undefined {
	return role === "workhorse" || role === "planning" || role === "frontier" ? role : undefined;
}

function stay(from: HierarchyRole, decision: LayerDecision, reason: string): LadderStep {
	return {
		move: "stay",
		from,
		to: from,
		phase: phaseOfRole(from),
		confidence: decision.confidence,
		reason,
		needsBrief: false,
	};
}

/**
 * The active role judged its own capability and returned a LayerDecision. Resolve it to one
 * ladder move against the roles that are actually bound. A move that cannot happen (top rung,
 * unbound target, escalate that names a lower floor) becomes `stay` with the reason, so a
 * weak model can never demote itself through `escalate` or climb into an unbound role.
 */
export function resolveLadderStep(
	current: HierarchyRole,
	decision: LayerDecision,
	resolved: ResolvedRuntime,
): LadderStep {
	const floor = ladderFloor(current);
	switch (decision.action) {
		case "escalate": {
			const base = floor ?? "workhorse";
			const requested = decision.target === "planning" || decision.target === "frontier" ? decision.target : "next";
			if (current === "decision") {
				return {
					move: "climb",
					from: current,
					to: "workhorse",
					phase: "executing",
					confidence: decision.confidence,
					reason: decision.reason,
					needsBrief: true,
				};
			}
			const target = resolveEscalateTarget(base, requested, resolved);
			if (!target || target === base) {
				return stay(current, decision, `no higher rung available (${decision.reason})`);
			}
			return {
				move: "climb",
				from: current,
				to: target,
				phase: phaseOfRole(target),
				confidence: decision.confidence,
				reason: decision.reason,
				needsBrief: true,
			};
		}
		case "descalate": {
			if (!floor) {
				return stay(current, decision, `already at the lowest floor (${decision.reason})`);
			}
			const requested =
				decision.target === "workhorse" || decision.target === "planning"
					? decision.target
					: decision.target === "script"
						? "decision"
						: "next";
			const target = resolveDescalateTarget(floor, requested, resolved);
			if (!target || target === floor) {
				return stay(current, decision, `no lower rung available (${decision.reason})`);
			}
			return {
				move: "drop",
				from: current,
				to: target,
				phase: phaseOfRole(target),
				confidence: decision.confidence,
				reason: decision.reason,
				needsBrief: true,
			};
		}
		case "delegate": {
			if (!resolved.roles.tooling) {
				return stay(current, decision, `tooling runner is not bound (${decision.reason})`);
			}
			return {
				move: "delegate",
				from: current,
				to: "tooling",
				phase: "executing",
				confidence: decision.confidence,
				reason: decision.reason,
				needsBrief: true,
			};
		}
		case "verify":
		case "ask_human":
		case "stop":
			return {
				move: decision.action,
				from: current,
				to: current,
				phase: phaseOfRole(current),
				confidence: decision.confidence,
				reason: decision.reason,
				needsBrief: false,
			};
		default:
			return stay(current, decision, decision.reason);
	}
}

/** One trace line for a resolved step; empty for `stay`. Reuses the console card glyphs. */
export function formatLadderStep(step: LadderStep): string {
	switch (step.move) {
		case "climb":
			return `${step.phase} ${formatEscalateCard(step.from, step.to, step.reason)}`;
		case "drop":
			return `${step.phase} ${formatDescalateCard(step.from, step.to, step.reason)}`;
		case "delegate":
			return `${step.phase} ${formatDelegateCard(step.from, step.reason)}`;
		case "stay":
			return "";
		default:
			return `${step.phase} · ${step.move} on ${step.from}${step.reason ? ` · ${step.reason.slice(0, 48)}` : ""}`;
	}
}

// ---------------------------------------------------------------------------
// Plan → execute
// ---------------------------------------------------------------------------

export const LADDER_STEP_RUNNERS = ["workhorse", "tooling"] as const;
export type LadderStepRunner = (typeof LADDER_STEP_RUNNERS)[number];

/** A subtask contract: what a lower floor gets, and how its result is judged. */
export interface SubtaskContract {
	id: string;
	goal: string;
	runner: LadderStepRunner;
	inputs: string[];
	/** Each criterion must be named in the result evidence or output for `ok`. */
	success: string[];
	dependsOn: string[];
	/** Total attempts including the first. Clamped to 1..3. */
	maxAttempts: number;
}

export interface LadderPlan {
	goal: string;
	steps: SubtaskContract[];
}

/** Vendor-safe JSON Schema (no length keywords, like the other layering schemas). */
export const LADDER_PLAN_JSON_SCHEMA = {
	type: "object",
	additionalProperties: false,
	required: ["goal", "steps"],
	properties: {
		goal: { type: "string" },
		steps: {
			type: "array",
			items: {
				type: "object",
				additionalProperties: false,
				required: ["id", "goal", "runner", "success"],
				properties: {
					id: { type: "string" },
					goal: { type: "string" },
					runner: { type: "string", enum: [...LADDER_STEP_RUNNERS] },
					inputs: { type: "array", items: { type: "string" } },
					success: { type: "array", items: { type: "string" } },
					dependsOn: { type: "array", items: { type: "string" } },
					maxAttempts: { type: "integer" },
				},
			},
		},
	},
} as const;

const PLAN_STEP_MAX = 12;
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}$/i;

function trimmedString(value: unknown): string | undefined {
	return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function stringArray(value: unknown): string[] | undefined {
	if (value === undefined) return [];
	if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) return undefined;
	return value.map((item: string) => item.trim()).filter(Boolean);
}

function extractObject(text: string): unknown {
	const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
	const body = (fence?.[1] ?? text).trim();
	const start = body.indexOf("{");
	const end = body.lastIndexOf("}");
	if (start < 0 || end <= start) return undefined;
	try {
		return JSON.parse(body.slice(start, end + 1));
	} catch {
		return undefined;
	}
}

/**
 * Parse the Planning floor's handoff plan. Undefined when the plan is not executable:
 * bad ids, duplicate ids, unknown or forward-cycle dependencies, no success criteria.
 */
export function parseLadderPlan(text: string): LadderPlan | undefined {
	const raw = extractObject(text);
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const record = raw as Record<string, unknown>;
	const goal = trimmedString(record.goal);
	if (!goal || !Array.isArray(record.steps) || record.steps.length === 0 || record.steps.length > PLAN_STEP_MAX) {
		return undefined;
	}
	const steps: SubtaskContract[] = [];
	const seen = new Set<string>();
	for (const item of record.steps) {
		if (!item || typeof item !== "object" || Array.isArray(item)) return undefined;
		const step = item as Record<string, unknown>;
		const id = trimmedString(step.id);
		const stepGoal = trimmedString(step.goal);
		const runner = step.runner;
		const inputs = stringArray(step.inputs);
		const success = stringArray(step.success);
		const dependsOn = stringArray(step.dependsOn);
		if (!id || !ID_PATTERN.test(id) || seen.has(id) || !stepGoal) return undefined;
		if (runner !== "workhorse" && runner !== "tooling") return undefined;
		if (!inputs || !success || success.length === 0 || !dependsOn) return undefined;
		// Dependencies must point at earlier steps, which also rules out cycles.
		if (dependsOn.some((dep) => !seen.has(dep))) return undefined;
		const attempts = typeof step.maxAttempts === "number" && Number.isFinite(step.maxAttempts) ? step.maxAttempts : 1;
		steps.push({
			id,
			goal: stepGoal,
			runner,
			inputs,
			success,
			dependsOn,
			maxAttempts: Math.min(3, Math.max(1, Math.floor(attempts))),
		});
		seen.add(id);
	}
	return { goal, steps };
}

/**
 * Planning-first when the turn starts above Workhorse or the router asked for a plan;
 * otherwise execution-first (Workhorse acts and climbs only when it judges it must).
 */
export function chooseLadderPath(start: HierarchyRole, decision?: LayerDecision): LadderPath {
	if (start === "planning" || start === "frontier") return "planning-first";
	if (decision?.action === "escalate") return "planning-first";
	if (decision?.target === "planning" || decision?.target === "frontier") return "planning-first";
	return "execution-first";
}

/** Dependency waves, in plan order inside each wave. */
export function planWaves(plan: LadderPlan): SubtaskContract[][] {
	const done = new Set<string>();
	const waves: SubtaskContract[][] = [];
	let remaining = [...plan.steps];
	while (remaining.length > 0) {
		const wave = remaining.filter((step) => step.dependsOn.every((dep) => done.has(dep)));
		if (wave.length === 0) break;
		waves.push(wave);
		for (const step of wave) done.add(step.id);
		remaining = remaining.filter((step) => !done.has(step.id));
	}
	return waves;
}

/** The prompt a lower floor receives for one subtask. */
export function subtaskPrompt(step: SubtaskContract, upstream: SubtaskRecord[] = []): string {
	const lines = [`Subtask ${step.id}: ${step.goal}`];
	if (step.inputs.length > 0) lines.push("", "Inputs:", ...step.inputs.map((input) => `- ${input}`));
	for (const record of upstream) {
		lines.push("", `Result of ${record.id} (${record.status}):`, record.output);
	}
	lines.push("", "Done when:", ...step.success.map((criterion) => `- ${criterion}`));
	lines.push("", "Use tools. Report what you did and the evidence for each criterion. Do not redo other subtasks.");
	return lines.join("\n");
}

export interface SubtaskReply {
	status?: "ok" | "fail";
	output: string;
	evidence?: string[];
}

export interface SubtaskRecord {
	id: string;
	runner: LadderStepRunner;
	status: "ok" | "fail" | "skipped";
	attempts: number;
	output: string;
	evidence: string[];
	missing: string[];
	error?: string;
}

export interface SubtaskJoin {
	result: LayerSubtaskResult;
	records: SubtaskRecord[];
}

function unmetCriteria(step: SubtaskContract, reply: SubtaskReply): string[] {
	const haystack = `${reply.output}\n${(reply.evidence ?? []).join("\n")}`.toLowerCase();
	return step.success.filter((criterion) => !haystack.includes(criterion.toLowerCase()));
}

async function runOne(
	step: SubtaskContract,
	upstream: SubtaskRecord[],
	run: (step: SubtaskContract, prompt: string, attempt: number) => Promise<SubtaskReply>,
): Promise<SubtaskRecord> {
	const blocked = upstream.filter((record) => record.status !== "ok");
	if (blocked.length > 0) {
		return {
			id: step.id,
			runner: step.runner,
			status: "skipped",
			attempts: 0,
			output: "",
			evidence: [],
			missing: [...step.success],
			error: `blocked by ${blocked.map((record) => record.id).join(", ")}`,
		};
	}
	const prompt = subtaskPrompt(step, upstream);
	let last: SubtaskRecord | undefined;
	for (let attempt = 1; attempt <= step.maxAttempts; attempt++) {
		try {
			const reply = await run(step, prompt, attempt);
			const missing = reply.status === "fail" ? [...step.success] : unmetCriteria(step, reply);
			last = {
				id: step.id,
				runner: step.runner,
				status: reply.status !== "fail" && missing.length === 0 ? "ok" : "fail",
				attempts: attempt,
				output: reply.output.trim(),
				evidence: (reply.evidence ?? []).map((item) => item.trim()).filter(Boolean),
				missing,
			};
		} catch (error) {
			last = {
				id: step.id,
				runner: step.runner,
				status: "fail",
				attempts: attempt,
				output: "",
				evidence: [],
				missing: [...step.success],
				error: error instanceof Error ? error.message : String(error),
			};
		}
		if (last.status === "ok") break;
	}
	return last as SubtaskRecord;
}

/**
 * Run a plan's subtasks wave by wave. Steps in one wave may run in parallel (seeded CPA
 * schedule); the join is ordered by the plan, never by completion order. A failed step is
 * retried up to its maxAttempts; dependents of a failed step are skipped, and every failure,
 * retry, and skip stays visible in the records and the join evidence.
 */
export async function runSubtaskPlan(input: {
	plan: LadderPlan;
	seed: number;
	run: (step: SubtaskContract, prompt: string, attempt: number) => Promise<SubtaskReply>;
	/** One shared chat session must not prompt twice at once. */
	serialize?: boolean;
}): Promise<SubtaskJoin> {
	const byId = new Map<string, SubtaskRecord>();
	for (const wave of planWaves(input.plan)) {
		const upstreamOf = (step: SubtaskContract): SubtaskRecord[] =>
			step.dependsOn.map((dep) => byId.get(dep)).filter((record): record is SubtaskRecord => record !== undefined);
		if (input.serialize || wave.length === 1) {
			for (const step of wave) {
				byId.set(step.id, await runOne(step, upstreamOf(step), input.run));
			}
			continue;
		}
		const calls: ScheduledCall[] = wave.map((step) => ({ id: step.id, name: step.id, args: {} }));
		const steps = new Map(wave.map((step) => [step.id, step]));
		const batch = await runToolSchedule({
			seed: input.seed,
			calls,
			run: async (call) => {
				const step = steps.get(call.id) as SubtaskContract;
				return runOne(step, upstreamOf(step), input.run);
			},
		});
		for (const record of batch.values) {
			byId.set(record.id, record);
		}
	}
	const records = input.plan.steps.map(
		(step) =>
			byId.get(step.id) ?? {
				id: step.id,
				runner: step.runner,
				status: "skipped" as const,
				attempts: 0,
				output: "",
				evidence: [],
				missing: [...step.success],
				error: "unreachable dependency",
			},
	);
	return { result: joinSubtasks(input.plan, records, input.seed), records };
}

/** Deterministic join in plan order. */
export function joinSubtasks(plan: LadderPlan, records: SubtaskRecord[], seed: number): LayerSubtaskResult {
	const order = new Map(plan.steps.map((step, index) => [step.id, index]));
	const sorted = [...records].sort((left, right) => (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0));
	const ok = sorted.filter((record) => record.status === "ok").length;
	const status: LayerSubtaskStatus = ok === sorted.length ? "ok" : ok === 0 ? "fail" : "partial";
	const evidence = [`seed ${seed}`];
	for (const record of sorted) {
		const retry = record.attempts > 1 ? ` after ${record.attempts} attempts` : "";
		const why = record.error ?? (record.missing.length > 0 ? `missing: ${record.missing.join("; ")}` : "");
		evidence.push(`${record.id} ${record.status}${retry}${why ? ` (${why})` : ""}`);
	}
	const output = sorted
		.map((record) =>
			`[${record.id} · ${record.runner} · ${record.status}] ${record.output || record.error || ""}`.trim(),
		)
		.join("\n");
	return {
		join: LAYER_JOIN,
		status,
		workflow: "ladder-plan",
		output,
		evidence: evidence.slice(0, 8),
	};
}

/** Workhorse join prompt: finish the plan with the subtask results in plan order. */
export function ladderJoinPrompt(plan: LadderPlan, join: SubtaskJoin): string {
	const lines = [`Plan goal: ${plan.goal}`, "", `Subtasks (${join.result.status}):`];
	for (const record of join.records) {
		const retry = record.attempts > 1 ? `, ${record.attempts} attempts` : "";
		lines.push(`- ${record.id} [${record.runner}, ${record.status}${retry}]: ${record.output || record.error || ""}`);
		if (record.missing.length > 0 && record.status !== "ok") {
			lines.push(`  not met: ${record.missing.join("; ")}`);
		}
	}
	lines.push(
		"",
		join.result.status === "ok"
			? "All subtasks met their criteria. Join the results, verify, and finish the task. Use tools."
			: "Some subtasks did not meet their criteria. Fix or redo only those, then finish the task. Use tools.",
	);
	return lines.join("\n");
}
