# Hierarchy (model ladder)

Trek can run one API chat model, or a local / hybrid **ladder** of roles. Each turn starts as low as possible and **escalates** when the current role fails or asks for help.

## Modes

| Mode | Behavior |
| --- | --- |
| `api` | Factory `single`: one session Frontier. `layering: auto` with bound Workhorse climbs remote SKUs. No llama.cpp. Decision is the catalog cheap chat (Grok Fast / Luna / Haiku), not local d1. |
| `local` | Decision → Workhorse → Planning. Tooling is a runner. No Frontier. |
| `hybrid` | Same as local, plus Frontier (API) at the top. |

Configure with `trek models set-mode …`, `~/.trek/models.yaml`, project `.trek/models.yaml`, or `/hierarchy` (0.16). Pre-0.18 files with `mode: local` or `hybrid` and no `layering` key load as `manual` so the suite ladder stays intact.

## Layering (0.18)

`hierarchy.layering` is independent of `mode`. Factory default is **single**: one chat model on Workhorse. Extra roles (Tooling, Planning, Frontier, verifier) stay unbound until you opt in.

| Value | Behavior |
| --- | --- |
| `single` | One Workhorse. `/hierarchy single` and `trek models set-layering single` clear extra roles. |
| `auto` | `/hierarchy auto --catalog <file>` maps chat slots from that catalog (tags, thinking, price — not SKU names). Decision is `kind: decision` or the cheapest chat (`thinking: off`). Verifier stays unbound. One chat model stays `single`. Without `--catalog`, only the flag is stored. |
| `manual` | Suite extras plus any `/hierarchy role` or `trek models set-role` write. `--clear` unbinds one role so the suite preset cannot fill it. |

Role `thinking` is `off`, `brief`, or `deep`. YAML `true`/`on` still means deep; `false`/`off` means off. `/thinking briefly|deep|off` pins that for the session. `LayerDecision.thinking: brief` wins over the pin and the role default. Brief is a compact **thinking briefly** card (1–2 lines); the #108 128-token floor stays on tool turns. `/thinking deep` restores the 0.17 thinking card and skips that floor. Frontier and verifier may use `source: local` or `lmstudio`. In `single`, local/hybrid resolve only Decision, Workhorse, embedding, and reranker — not Tooling, Planning, Frontier, or verifier. The climb is Workhorse ⇄ Planning ⇄ Frontier. Tooling is a delegate runner, not a rung.

`/hierarchy` and `trek models set-layering` write `~/.trek/models.yaml`. If the project has `.trek/models.yaml`, they also patch `hierarchy.layering` there so the project file cannot keep an older value after a successful command. Role bind, `--clear`, and `set-lmstudio` likewise patch the project file and set `layering: manual`.

`/hierarchy role <role> --clear` unbinds one extra role.

Frontier `source: local` starts llama-server like Planning. `source: lmstudio` uses the LM Studio endpoint. API Frontier stays hybrid/api only.

When Planning and Workhorse resolve to the same model id and the same provider (or the same `source` when provider is unset), Trek does not attach a planning brief. The extra call is skipped.

A one-shot shell request stays on Act. The prompt must be at most 280 characters and mention a directory, `mkdir`, `rmdir`, a sum, a printed number sequence, or trimming the last N characters. It must not mention an app, website, game, project, scaffold, refactor, server, library, or package. The word `create` in that request does not by itself select Planning. When `bash` is available, the system prompt says to run bash and to keep that command's stdout exact.

Per-role `source` wins over `hierarchy.mode`. An api session may still start llama-server for a locally bound Tooling (or other) role. A bound verifier must be a different `provider` than Workhorse when mix-vendor is on. Escalates write `trek:layer_route` (includes `source`) to the session JSONL. `trek models benchmark --layering` emits `trek-layering-benchmark.json` from fixture traces; CI does not run live keys.

Layered API sessions pin that bash can reach the network. Weather, URLs, and live facts auto-delegate to Tooling when that runner is bound (`→ workhorse ⇄ tooling`). Workhorse must not claim it has no internet. A capability follow-up (`do you have internet access?`) does not drop to Decision.

Prompts can move the session: `move to frontier`, `use planning`, `escalate to frontier`, `use workhorse`. Those are ladder navigation, not a new topic, and they bind that SKU. A true new task parks on the catalog Decision (Grok Fast / Luna / Haiku); leftover local d1 is never parked on an api stack.

A turn may run the domain Archon DAG and a `layer-*` DAG together. The cycle trace stores `workflow` (domain) and `layer_workflow`. Prompt nodes follow the current role unless the node sets `role: workhorse|planning|tooling`. `layering: single` leaves `layer_workflow` as `none`.

Domain lessons stay on that domain’s `lessons.yaml` when roles climb. Workhorse writes the lesson. Meta adds `misroute`, `over_escalate`, `over_think`, `runner_miss`, `verifier_reject`, and `budget_stop`. Recalled lessons are tagged with the role about to act. Promotion still needs a Yes.

## Ladder

```
Decision  →  Workhorse  ⇄  Planning  ⇄  Frontier
 (d1)         (act)         (think)       (consult)
                ↓
             Tooling (runner)
```

1. **Decision** — Local Liquid / LFM: **d1** (one forward pass, zero generated tokens). API stacks: cheapest catalog chat with thinking off (xAI `grok-4.20-0309-non-reasoning`, OpenAI Luna, Anthropic Haiku). Idle park and new-topic floor only on api; the d1 Index stays Liquid-local.
2. **Workhorse** — Default Act model. Read-before-write enforced. Starts the climb after Decision.
3. **Planning** — Thinking / plan brief; may act after elevation. Read-before-write enforced.
4. **Frontier** — Deep debug, research, hard architecture. Unbound Frontier aliases Planning with deep thinking. Default is API (hybrid). `source: local` or `lmstudio` is allowed.
5. **Tooling** — Optional runner for search / logs / fetch / summarize. Workhorse or Planning **delegate** here. Decision never routes a user turn to Tooling.

**Policy:** new sessions park on **Decision** (footer shows d1 on Liquid; Grok Fast / Luna / Haiku on api). Generative work routes Decision → Workhorse. After a climb, the floor **sticks** for the same topic until a new topic, an escalate, or a descalate.

Climb on:

- Decision outcome `escalate` (or equivalent choice),
- explicit `{"escalate":"next"|"planning"|"frontier","why":"…"}`,
- soft “I am stuck…” phrases,
- **malformed tool arguments** (schema validation, e.g. `write` missing `path`) — climb on the first failure,
- repeated tool failures (two errors in a row),
- **first-prompt context overflow** only (tier too small for system+tools+task). Later prompts that fill the window compact instead of climbing.

Drop on:

- explicit `{"descalate":"next"|"workhorse"|"planning"|"decision","why":"…"}` (e.g. Planning handing a typo to Workhorse),
- soft “this is simple / hand off to workhorse” from the model,
- user `descalate`, `use workhorse`, `simpler model`, or `go back to decision`,
- **new topic** → Decision (then route to Workhorse for the new generative turn).

The console shows a discreet dim line: `↑ workhorse → planning · reason` or `↓ planning → workhorse · reason`. Context-size errors stay quiet (no provider dump).

**New topic / task reset → Decision (lowest):** before each bind, Trek runs `detectTopicReset` against the previous user task. A reset fires on:

- first prompt of a session,
- explicit cues (`new task`, `/new-topic`, `forget that`, `switching topics`, …),
- `{"new_topic":true}` from user or model (current tier can request the drop),
- `{"descalate":"decision"}`,
- done→new (prior turn closed with thanks/done, next is a new imperative),
- live API Decision intent `new-topic` on an ambiguous follow-up.

Named pins (`use planning`, `descalate to tooling`, including `swith`) are a closed control grammar and never count as a new topic. Lexical Jaccard overlap does not drop the floor. Soft intent (`planning | tooling | workhorse | same-topic | new-topic`) uses the Decision SKU when that role is an API chat model; the heuristic fallback stays sticky and never auto-climbs to Planning. Workhorse remains the actor until a named climb, a failure, or a live Decision `planning` reply.

Then: `↓ … → decision · <label>`, footer shows d1, then `↑ decision → tooling · route` for the generative turn. Same-topic follow-ups keep the climbed floor.

## Structured ladder (1.0.0-rc.22)

The ladder has two phases. **Planning** (Planning, Frontier) explores, forms hypotheses, and breaks the task down. **Executing** (Workhorse, Tooling) implements and verifies. Decision only routes.

**Paths.** A turn is *execution-first* by default: Workhorse acts and climbs only when it judges it must. A turn is *planning-first* when it starts on Planning or Frontier, or when the router's LayerDecision is `escalate` or targets `planning` / `frontier` (`chooseLadderPath`).

**Reflexive climb / drop.** The active role returns a LayerDecision (`action`, `target`, `confidence`, `reason`, `evidence`). `resolveLadderStep` turns it into one move against the roles that are bound:

| Decision | Move |
| --- | --- |
| `continue` | `stay` |
| `escalate` | `climb` one rung, or to the named higher rung. Top rung, unbound target, or a named lower rung ⇒ `stay` (escalate never demotes). From Decision ⇒ Workhorse. Empty evidence ⇒ `ask_human`. |
| `descalate` | `drop` one rung, or to the named lower rung; Workhorse drops to Decision. Already on Decision ⇒ `stay`. |
| `delegate` | `delegate` to Tooling when bound (the floor does not move), else `stay`. |
| `verify`, `ask_human`, `stop` | Same name, floor unchanged. |

Climb, drop, and delegate carry the five-field handoff brief. Each resolved step is written to the debug trace as one line, e.g. `planning ↑ workhorse → planning · reason`.

**Subtask contracts.** Planning hands execution a plan (`LADDER_PLAN_JSON_SCHEMA`, parsed by `parseLadderPlan`): a goal plus up to 12 steps, each with `id`, `goal`, `runner` (`workhorse` or `tooling`), `inputs`, `success` criteria, `dependsOn` (earlier steps only), and `maxAttempts` (1–3). `runSubtaskPlan` runs dependency waves; steps in one wave may run in parallel on the seeded CPA schedule, or one at a time for a shared session. A step is `ok` only when its reply names every success criterion; failures are retried up to `maxAttempts`, and dependents of a failed step are `skipped`. The join is in plan order, never completion order, and its status is `ok`, `partial`, or `fail` with every retry, failure, and skip in the evidence. `ladderJoinPrompt` gives Workhorse the joined results to finish the task.

This release adds the typed contract and the trace. The session's existing climb / drop wiring is unchanged.

## Decision Models (LFM d1)

Purpose-built for classification, routing, and scoring ([Liquid Decision Models](https://docs.liquid.ai/lfm/models/decision-models)). One API / local call returns probabilities over a fixed set of outcomes.

| Model | Access | Trek use |
| --- | --- | --- |
| **d1-omni-600M** | Open weights ([HF](https://huggingface.co/LiquidAI/d1-omni-600M)) | **Default local Decision** (edge, text + optional image/audio) |
| **d1-3B** / **d1-2B** | Open weights | Stronger local Decision when the laptop allows |
| **d1-omni-2B** | Open weights | Local when audio routing matters |
| **d1.1** / **d1-ultra** | Liquid API | Hosted Decision when `hierarchy.mode` is api/hybrid and keys exist |

**Contract (0.16):** before Tooling is bound, the Decision Index runs (`runDecisionIndex`):

- Hosted path: Liquid API `d1.1` / `d1-ultra` when `LIQUID_API_KEY` is set (`choice` route + sentiment).
- Local heuristic path: solve clear **sentiment / yes-no** turns at Decision.
- **Invent path:** if no canned pack fits, Tooling drafts a creative Decision JSON template; Trek validates and applies it (Liquid or lexical fill). Card: `· decision · invent · …` then `· decision · solve · …`.

`solve` returns structured JSON **without** staying on the Tooling chat floor. Files, shell, and open generative work still **escalate** (`↑ decision → tooling · …`).

## Suite defaults (chat + Decision)

See the [Roadmap model suite table](../../../ROADMAP.md#5-model-suite-reference). Chat GGUFs stay suite-specific (Mistral / Qwen / LFM). **Decision is always LFM `d1-omni-600M`**: Mistral, mistral-pro, and Qwen have no suite-native Decision model, so they reuse the same Liquid d1 weights as the LFM suite (overrideable in `models.yaml`).

| Role | mistral | mistral-pro | qwen | lfm |
| --- | --- | --- | --- | --- |
| **Decision** | LiquidAI/d1-omni-600M (shared LFM) | same | same | LiquidAI/d1-omni-600M |
| Tooling | Qwen3.5-0.8B | Qwen3.5-0.8B | Qwen3.5-0.8B | LFM2.5-350M |
| Workhorse | Ministral-3-3B-Instruct | Devstral-Small-2507 | Qwen3.5-4B | LFM2.5-1.2B-Instruct |
| Planning | Ministral-3-8B-Reasoning | Ministral-3-8B-Reasoning | Qwen3.5-9B | LFM2.5-8B-A1B |

```yaml
hierarchy:
  mode: hybrid
  suite: mistral   # or qwen / lfm / mistral-pro — Decision stays d1
  layering: single
roles:
  decision:
    source: local
    id: LiquidAI/d1-omni-600M
    thinking: off
  tooling:
    source: local
    id: Qwen3.5-0.8B
    thinking: off
```

## Related commands

- `trek models list|set-mode|set-suite|set-layering|set-role|set-lmstudio|benchmark`
- `/hierarchy` — in-session layering / mode / suite / role picker (0.16, layering in 0.18). Status is a labeled card: climb, runner, then Role / Source / Provider / Model / Think.
- `/thinking briefly|deep|off` — pin short-think or restore deep thinking (0.18)

## Related tests

- Unit: `test/escalation-ladder.test.ts`, `test/ladder.test.ts` (stay / climb / drop, plan → subtasks → join)
- Optional live GGUF matrix: `test/escalation-live.test.ts`
  - Batteries per suite/role: `escalate:next`, named planning/frontier, ambiguous
  - No-escalate battery: typo, arithmetic, yes/no, clear choice, one-liner code, path echo — model answers in-tier with no escalate JSON
  - Cross-role chain: Tooling → Workhorse on the same hard task
  - Filters: `TREK_ESCALATE_SUITE`, `TREK_ESCALATE_ROLE`, `TREK_LLAMA_MAX_BYTES`
  - Enable: `set -a && source ~/.trek/llama-live.env && set +a && unset PI_NO_LOCAL_LLM && export TREK_LLAMA_LIVE=1`
- Decision live (0.16): classify fixture prompts with `d1-omni-600M` when weights are present
