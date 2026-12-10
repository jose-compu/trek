/**
 * Structured layering ladder (#331): stay / climb / drop, plan → execute, subtask join.
 * Run: npx vitest run test/ladder.test.ts
 */

import { describe, expect, it } from "vitest";
import {
	chooseLadderPath,
	defaultRuntimeConfig,
	formatLadderStep,
	jsonSchemaHasLengthKeywords,
	LADDER_PLAN_JSON_SCHEMA,
	type LayerDecision,
	ladderJoinPrompt,
	parseLadderPlan,
	planWaves,
	resolveLadderStep,
	resolveRuntime,
	runSubtaskPlan,
	type SubtaskContract,
	tryParseLayerDecision,
	withHierarchy,
} from "../src/core/runtime/index.ts";

function localResolved() {
	return resolveRuntime(
		withHierarchy(defaultRuntimeConfig(), { mode: "local", layering: "manual", suite: "mistral" }),
		{ frontier: null },
	);
}

function hybridResolved() {
	return resolveRuntime(
		withHierarchy(defaultRuntimeConfig(), { mode: "hybrid", layering: "manual", suite: "mistral" }),
		{ frontier: { provider: "xai", modelId: "grok-4" } },
	);
}

function decision(partial: Partial<LayerDecision> & Pick<LayerDecision, "action">): LayerDecision {
	return { confidence: "medium", reason: "test", evidence: ["e1"], ...partial };
}

describe("resolveLadderStep", () => {
	it("stays on continue", () => {
		const step = resolveLadderStep(
			"workhorse",
			decision({ action: "continue", target: "workhorse" }),
			hybridResolved(),
		);
		expect(step.move).toBe("stay");
		expect(step.to).toBe("workhorse");
		expect(step.phase).toBe("executing");
		expect(formatLadderStep(step)).toBe("");
	});

	it("climbs one rung on escalate next and to a named rung", () => {
		const resolved = hybridResolved();
		const next = resolveLadderStep("workhorse", decision({ action: "escalate" }), resolved);
		expect(next).toMatchObject({
			move: "climb",
			from: "workhorse",
			to: "planning",
			phase: "planning",
			needsBrief: true,
		});
		expect(formatLadderStep(next)).toBe("planning ↑ workhorse → planning · test");
		const named = resolveLadderStep("workhorse", decision({ action: "escalate", target: "frontier" }), resolved);
		expect(named.to).toBe("frontier");
	});

	it("stays when there is no higher rung", () => {
		const step = resolveLadderStep("planning", decision({ action: "escalate" }), localResolved());
		expect(step.move).toBe("stay");
		expect(step.reason).toMatch(/no higher rung/);
	});

	it("never demotes through escalate", () => {
		const step = resolveLadderStep(
			"frontier",
			decision({ action: "escalate", target: "workhorse" }),
			hybridResolved(),
		);
		expect(step.move).not.toBe("drop");
		expect(step.to).toBe("frontier");
	});

	it("drops on descalate, one rung or to a named floor", () => {
		const resolved = hybridResolved();
		const next = resolveLadderStep("frontier", decision({ action: "descalate" }), resolved);
		expect(next).toMatchObject({ move: "drop", to: "planning", needsBrief: true });
		const named = resolveLadderStep("frontier", decision({ action: "descalate", target: "workhorse" }), resolved);
		expect(named).toMatchObject({ move: "drop", to: "workhorse", phase: "executing" });
		expect(formatLadderStep(named)).toBe("executing ↓ frontier → workhorse · test");
	});

	it("drops Workhorse to Decision and stays when already on Decision", () => {
		const resolved = hybridResolved();
		expect(resolveLadderStep("workhorse", decision({ action: "descalate" }), resolved).to).toBe("decision");
		expect(resolveLadderStep("decision", decision({ action: "descalate" }), resolved).move).toBe("stay");
	});

	it("routes an escalate from Decision to Workhorse first", () => {
		const step = resolveLadderStep("decision", decision({ action: "escalate" }), hybridResolved());
		expect(step).toMatchObject({ move: "climb", from: "decision", to: "workhorse" });
	});

	it("turns an escalate with empty evidence into ask_human", () => {
		const parsed = tryParseLayerDecision(
			JSON.stringify({ action: "escalate", confidence: "low", reason: "unsure", evidence: [] }),
		);
		expect(parsed).toBeDefined();
		const step = resolveLadderStep("workhorse", parsed as LayerDecision, hybridResolved());
		expect(step.move).toBe("ask_human");
		expect(step.to).toBe("workhorse");
	});
});

describe("plan → execute", () => {
	const planJson = JSON.stringify({
		goal: "add a health check",
		steps: [
			{ id: "find", goal: "find the router", runner: "tooling", success: ["router file"] },
			{ id: "tests", goal: "list test command", runner: "tooling", success: ["test command"] },
			{
				id: "impl",
				goal: "add /health",
				runner: "workhorse",
				inputs: ["router path from find"],
				success: ["route added"],
				dependsOn: ["find", "tests"],
				maxAttempts: 9,
			},
		],
	});

	it("parses a valid plan and clamps attempts", () => {
		const plan = parseLadderPlan(`Plan:\n\`\`\`json\n${planJson}\n\`\`\``);
		expect(plan?.steps.map((step) => step.id)).toEqual(["find", "tests", "impl"]);
		expect(plan?.steps[2].maxAttempts).toBe(3);
		expect(plan?.steps[0].maxAttempts).toBe(1);
		expect(planWaves(plan!).map((wave) => wave.map((step) => step.id))).toEqual([["find", "tests"], ["impl"]]);
	});

	it("rejects plans that cannot execute", () => {
		const base = { goal: "g", steps: [{ id: "a", goal: "x", runner: "tooling", success: ["done"] }] };
		expect(parseLadderPlan(JSON.stringify(base))).toBeDefined();
		const forward = {
			goal: "g",
			steps: [{ id: "a", goal: "x", runner: "tooling", success: ["d"], dependsOn: ["b"] }],
		};
		expect(parseLadderPlan(JSON.stringify(forward))).toBeUndefined();
		const dup = { goal: "g", steps: [base.steps[0], base.steps[0]] };
		expect(parseLadderPlan(JSON.stringify(dup))).toBeUndefined();
		const frontier = { goal: "g", steps: [{ id: "a", goal: "x", runner: "frontier", success: ["d"] }] };
		expect(parseLadderPlan(JSON.stringify(frontier))).toBeUndefined();
		const noCriteria = { goal: "g", steps: [{ id: "a", goal: "x", runner: "tooling", success: [] }] };
		expect(parseLadderPlan(JSON.stringify(noCriteria))).toBeUndefined();
		expect(parseLadderPlan("no plan here")).toBeUndefined();
	});

	it("keeps the plan schema vendor-safe", () => {
		expect(jsonSchemaHasLengthKeywords(LADDER_PLAN_JSON_SCHEMA)).toBe(false);
	});

	it("chooses planning-first only when the turn starts high or the router asks", () => {
		expect(chooseLadderPath("workhorse")).toBe("execution-first");
		expect(chooseLadderPath("planning")).toBe("planning-first");
		expect(chooseLadderPath("decision", decision({ action: "escalate" }))).toBe("planning-first");
		expect(chooseLadderPath("decision", decision({ action: "continue", target: "workhorse" }))).toBe(
			"execution-first",
		);
	});

	it("runs plan → tooling subtasks → workhorse join deterministically with a visible retry", async () => {
		const plan = parseLadderPlan(planJson)!;
		const calls: string[] = [];
		const run = async (step: SubtaskContract, prompt: string, attempt: number) => {
			calls.push(`${step.id}#${attempt}`);
			if (step.id === "find") {
				// Finish after the sibling to prove the join ignores completion order.
				await new Promise((resolve) => setTimeout(resolve, 15));
				return { output: "router file is src/router.ts" };
			}
			if (step.id === "tests") {
				return attempt === 1
					? { status: "fail" as const, output: "timeout" }
					: { output: "test command: npm test" };
			}
			expect(prompt).toContain("Result of find (ok):");
			expect(prompt).toContain("router file is src/router.ts");
			return { output: "route added in src/router.ts" };
		};
		const plannedTests = plan.steps.find((step) => step.id === "tests")!;
		plannedTests.maxAttempts = 2;

		const first = await runSubtaskPlan({ plan, seed: 7, run });
		const second = await runSubtaskPlan({ plan, seed: 7, run });
		expect(first.result).toEqual(second.result);
		expect(first.result.status).toBe("ok");
		expect(first.records.map((record) => [record.id, record.status, record.attempts])).toEqual([
			["find", "ok", 1],
			["tests", "ok", 2],
			["impl", "ok", 1],
		]);
		expect(first.result.evidence).toContain("tests ok after 2 attempts");
		expect(first.result.output.split("\n")[0]).toMatch(/^\[find · tooling · ok\]/);
		expect(calls.filter((call) => call.startsWith("impl"))).toEqual(["impl#1", "impl#1"]);

		const joinPrompt = ladderJoinPrompt(plan, first);
		expect(joinPrompt).toContain("Plan goal: add a health check");
		expect(joinPrompt).toContain("- tests [tooling, ok, 2 attempts]: test command: npm test");
		expect(joinPrompt).toContain("All subtasks met their criteria");
	});

	it("reports partial failure and skips dependents instead of hiding them", async () => {
		const plan = parseLadderPlan(planJson)!;
		const join = await runSubtaskPlan({
			plan,
			seed: 1,
			serialize: true,
			run: async (step) => {
				if (step.id === "tests") throw new Error("runner crashed");
				return { output: step.id === "find" ? "router file found" : "route added" };
			},
		});
		expect(join.result.status).toBe("partial");
		expect(join.records.map((record) => record.status)).toEqual(["ok", "fail", "skipped"]);
		expect(join.result.evidence).toContain("tests fail (runner crashed)");
		expect(join.result.evidence).toContain("impl skipped (blocked by tests)");
		expect(ladderJoinPrompt(plan, join)).toContain("Fix or redo only those");
	});

	it("fails a reply that does not name its success criteria", async () => {
		const plan = parseLadderPlan(
			JSON.stringify({ goal: "g", steps: [{ id: "a", goal: "x", runner: "tooling", success: ["exit 0"] }] }),
		)!;
		const join = await runSubtaskPlan({ plan, seed: 1, run: async () => ({ output: "did something" }) });
		expect(join.result.status).toBe("fail");
		expect(join.records[0].missing).toEqual(["exit 0"]);
	});
});
