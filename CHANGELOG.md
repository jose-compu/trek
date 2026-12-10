# Trek Changelog

Monorepo release notes for **Trek Agent** (`trek-monorepo` @ `1.0.0-rc.23`).

User-facing CLI details also live in [`packages/coding-agent/CHANGELOG.md`](packages/coding-agent/CHANGELOG.md) (shown at startup via `/changelog`). Package-specific histories: `packages/{ai,agent,tui}/CHANGELOG.md` (Pi upstream; Trek renames only where noted).

## [Unreleased]

## [1.0.0-rc.23] - 2026-12-10

### Changed

- CI is faster ([#348](https://github.com/jose-compu/trek/issues/348)). Pull requests, the merge queue and pushes to `release-1-0-rc1`/`main` run only the workspaces affected by the diff, using the same planner as the pre-commit hook (`scripts/affected-tests.mjs`). Lockfiles, shrinkwrap, toolchain files, `.github/`, `.husky/`, `test.sh`, `scripts/` and other shared root files force the full suite, and docs-only diffs skip build and tests. The coding-agent suite runs in two parallel shards, build/check runs in its own job, and the LogosDB native build is cached.
- A daily workflow (`daily-full.yml`) runs the full suite on `release-1-0-rc1` only when the branch moved since its last green daily run; `workflow_dispatch` on CI gives a manual full run.
- `ci-ok` is the single gate job for CI. Every action in the workflows is pinned to a full commit SHA.
- The pre-commit hook strips git hook variables (`GIT_DIR`, `GIT_INDEX_FILE`, ...) before tests run, and `TREK_FULL_TESTS=1` forces the full suite (`TREK_FULL_TEST=1` still works).
- README and ROADMAP synced to rc.23.

### Removed

- PR Gate workflow and the pull request trigger of OpenClaw Gate. GitHub now blocks `pull_request_target` on public repositories by default, so both ended in `startup_failure` on every PR without running.

## [1.0.0-rc.22] - 2026-12-10

### Fixed

- `edit` no longer falls into the read, fail, read, retry loop as often ([#264](https://github.com/jose-compu/trek/issues/264)): it keeps the file's indentation when oldText used other indentation (spaces vs tabs, or a dropped enclosing indent), applies an oldText that skips unchanged lines with one `...` line when newText keeps that line, refuses (instead of anchoring across) an elided oldText whose newText would delete the skipped lines, treats a retried edit whose replacement is already in the file as no change, and names the first differing line on a near miss.

### Added

- Structured layering ladder ([#331](https://github.com/jose-compu/trek/issues/331)): `resolveLadderStep` turns a LayerDecision into stay / climb / drop / delegate on the bound roles, `chooseLadderPath` picks planning-first or execution-first, and `parseLadderPlan` + `runSubtaskPlan` run subtask contracts on lower floors with retries and a deterministic, plan-ordered join. Ladder steps are written to the debug trace. Documented in `packages/coding-agent/docs/hierarchy.md`.

### Changed

- README and ROADMAP synced to rc.22.

## [1.0.0-rc.21] - 2026-12-08

### Added

- CI on the release branch times each `./test.sh` workspace (job summary plus a `unit-suite-timing` artifact) and runs an install smoke: it packs the workspaces, installs them outside the repo and checks `trek --version` (`scripts/install-smoke.mjs`).
- E2E smoke test that runs the CLI against a mocked OpenAI-compatible model server on 127.0.0.1, with no API keys (`packages/coding-agent/test/e2e-mock-local-server.test.ts`).
- `scripts/fresh-install.sh` installs Trek on a clean machine from source or from a release archive; a CI job runs it in a bare `debian:bookworm-slim` container.
- Pi plugin sample test: `trek install npm:` installs a sample extension and a mocked-model run calls its tool; a CI job also installs the public `pi-agent-extensions` package.

### Fixed

- Pi extensions that import `@earendil-works/pi-ai/compat` or `@earendil-works/pi-tui/terminal-image` (and the `@mariozechner` names) load again instead of failing with `Cannot find module '.../dist/index.js/terminal-image'`.

### Changed

- README and ROADMAP synced to rc.21 and the current list of prereleases with binaries.

## [1.0.0-rc.20] - 2026-12-02

### Fixed

- LM Studio / localhost OpenAI chat: **Jinja-safe tool replay** — flatten multipart assistant/user content to strings, stringify numeric tool args, encode JSON arrays (e.g. `edit` `edits`) for templates that lack `is sequence` (fixes `Unknown test: sequence` after read → edit loops).

## [1.0.0-rc.19] - 2026-12-02

### Changed

- Sealed global Prologue Constitution: **Be brief, be concise, do not overthink** (`## Voice`); bundled `.trek/prologue.md` style section aligned.

### Fixed

- LM Studio / localhost OpenAI completions: longer default timeout (10m, `TREK_LMSTUDIO_TIMEOUT_MS`), no short-trace cap on local providers, skip stream repetition guard on localhost — avoids mid-thinking **Operation aborted** on small MLX models.
- Lift `function`/fence pseudo tool calls from LM Studio chat text into real Trek tools.

## [1.0.0-rc.18] - 2026-12-02

### Fixed

- Standalone binaries (Windows, macOS, Linux) no longer crash with `Cannot find module 'highlight.js/lib/index.js'` the first time code is syntax-highlighted. highlight.js is now embedded by `bun build --compile` while the Node CLI still loads it lazily.
- `npm ci` and the CI build on `release-1-0-rc1` work again (root `package.json` restored, model-catalog test drift fixed; #336).

## [1.0.0-rc.17] - 2026-11-30

### Fixed

- Global **Escape** listener while the agent is running (not only when the input editor has focus).

## [1.0.0-rc.16] - 2026-11-30

### Fixed

- OpenAI GPT-5 reasoning Responses models no longer receive `temperature` / `top_p` (HTTP 400).

## [1.0.0-rc.15] - 2026-11-30

### Fixed

- OpenAI GPT-5.x Responses: Trek `minimal` / brief thinking maps to API `low` (fixes 400 on `gpt-5.4-mini`).

## [1.0.0-rc.14] - 2026-11-30

### Fixed

- OpenAI Responses requests no longer send unsupported `seed` (HTTP 400 on gpt-4.1 / gpt-5.x ladder configs).

## [1.0.0-rc.13] - 2026-11-30

### Changed

- xAI auto catalog uses models this key can call: decision and tooling `grok-4.20-0309-non-reasoning`, workhorse `grok-4.5`, planning `grok-4.6`, frontier `grok-4.7`. `grok-4.1-fast` is gone, and the multi-agent ids are not chat completions.

## [1.0.0-rc.12] - 2026-11-26

### Fixed

- Google `gemini-3.7-flash` and `gemini-3.8-flash` thinking levels: no unsupported `MINIMAL` in API requests; catalog and provider aligned.

## [1.0.0-rc.11] - 2026-11-26

### Fixed

- Compiled Trek no longer stops in `bindings` on `B:/~BUN/root/trek.exe`. `--help` does not load LogosDB. The executable opens `native/logosdb.node` beside itself. The Windows x64, Linux x64, and macOS arm64 archives include that file. Windows ARM64, macOS Intel, and Linux ARM64 do not, yet. `--help` still runs. Memory on those three reports the missing file.

## [1.0.0-rc.10] - 2026-11-25

### Added

- Free-tier Gemini notes: AI Studio key, and `gemini-3.5-flash-lite` as the id that answered on 2026-11-25.

### Fixed

- A CLI `--model` pin is kept when `~/.trek/models.yaml` names another provider. Includes logosdb 1.6.0 already on this branch.

## [1.0.0-rc.9] - 2026-11-25

### Fixed

- Upgrade guide, usage docs, and roadmap state that blank-line `edit` anchor behavior matches `v0.20.8` from **rc.6** onward ([#311](https://github.com/jose-compu/trek/issues/311)).

## [1.0.0-rc.8] - 2026-11-21

### Changed

- Prologue/Constitution optimization: a sealed constitution is injected into every coding-agent session prologue to keep the tool loop leaner ([#309](https://github.com/jose-compu/trek/issues/309)).

## [1.0.0-rc.7] - 2026-11-21

### Fixed

- `/debug` redacts provider-shaped secrets and secret object keys before writing `trek-render-debug.log`, using the same redactor as `trek-debug.log`.

## [1.0.0-rc.6] - 2026-11-19

### Fixed

Included from 0.20.x:

- (0.20.8) An explicit `write` or `edit` of a named file stays on the tool loop. A “write result.txt” turn that only mentioned a p-value was held as science `method-check` and never called a tool.
- (0.20.7) A three-line `edit` applies when one blank line sits between a unique first line and the matching third line. A non-blank extra line still blocks that shorter snippet.
- (0.20.6) A three-line `edit` applies when the first and third lines bound a unique block and the middle line has drifted.

### Changed

- CHANGELOG sections for the 1.0 line are contiguous again after merging `release-0-20`.
- GitHub release workflow marks tags with a `-` prerelease suffix as `--prerelease` and not `latest`.
- CI runs the full build/check/test workflow on `release-1-0-rc1` and `release-0-20` pushes and PRs.

## [1.0.0-rc.5] - 2026-11-18

### Fixed

- A three-line `edit` applies when the first and third lines bound a unique block and the middle line has drifted.

## [1.0.0-rc.4] - 2026-11-16

### Added

- `trek bench run [--live]` agentic score. Live Grok comparison: layering `auto` did not beat `single` on the same model.

### Fixed

- Named-file write/edit turns stay on the tool loop instead of a fact-gated workflow.
- No extra planning brief when Planning and Workhorse are the same model.
- One-shot shell requests, including a short InterCode NL2Bash slice, stay on Act and run bash with exact stdout.

## [1.0.0-rc.3] - 2026-11-10

### Added

- Science domain LaTeX / peer-review / slides / poster workflows (multi-workflow catalog).

## [1.0.0-rc.2] - 2026-11-10

### Fixed

- Debug log redacts `--api-key` argv values and provider-shaped secrets before writing `trek-debug.log`.

## [1.0.0-rc.1] - 2026-11-10

### Changed

- Major line prep: roadmap Release stage is **1.0.0** (was 0.21 / GitHub v0.22). Multilingual embeddings stay **0.21**.
- Packages lockstep at `1.0.0-rc.1`. GitHub prerelease only when tagged; **no npm**.

### Note

RC checklist and ship gate: [ROADMAP.md §1.0.0](./ROADMAP.md).

## [0.20.8] - 2026-11-17

### Fixed

- An explicit `write` or `edit` of a named file stays on the tool loop. A “write result.txt” turn that only mentioned a p-value was held as science `method-check` and never called a tool.

## [0.20.7] - 2026-11-16

### Fixed

- A three-line `edit` applies when one blank line sits between a unique first line and the matching third line. A non-blank extra line still blocks that shorter snippet.

## [0.20.6] - 2026-11-15

### Fixed

- A three-line `edit` applies when the first and third lines bound a unique block and the middle line has drifted.

## [0.20.5] - 2026-11-15

### Fixed

- Debug log redacts `--api-key` argv values and provider-shaped secrets before writing `trek-debug.log`.

## [0.20.4] - 2026-11-10

### Changed

- Coding workflows execute host/git steps with tools; `/domains add` and `/workflows add` create catalog entries; OpenRouter defaults to `openrouter/free`.

### Fixed

- CLI `--provider` / `--model` pins the session so Decision park cannot override it with global hierarchy roles.

## [0.20.3] - 2026-11-09

### Changed

- Domain help surfaces, specialized `lessons.yaml`, and coding `publish-release` workflow. See `packages/coding-agent/CHANGELOG.md`.

### Fixed

- Fact gate limited to `defect-fix`; lesson draft fallbacks; Decision footer sticky cleared on model switch.

## [0.20.2] - 2026-11-09

### Fixed

- Semantic memory stays on by default. MiniLM is preferred in API and local modes; bag-of-words is the fallback when ONNX is off or missing. A failed `gh milestone` stores the canned global host-CLI lesson without a draft call.

## [0.20.1] - 2026-11-09

### Fixed

- A new prompt that only matches the coding domain, such as publishing a GitHub release, runs the model. It no longer falls through to `defect-fix` and stops to ask for lint and type.
- An empty `oldText` that names one unique property, such as `"version"`, replaces that line.

## [0.20.0] - 2026-11-09

### Changed

- Recall of an indexed file also returns one-hop import, test, and doc neighbors via LogosDB get-by-id (`logosdb` 1.2.0, `logosdb-mcp-server` 1.4.0). Index writes use `putBatch` and yield between files.
- `open-pr` and `address-review` include `commit-on-branch`. Split-epic and split-release DAGs fan out through `open-issue`.
- Archon include/with/inputs/returns for workflow composition ([#270](https://github.com/jose-compu/trek/issues/270))
- Structure-aware chunking for semantic memory ([#271](https://github.com/jose-compu/trek/issues/271))
- Hierarchical chunks with parent-child relationships ([#277](https://github.com/jose-compu/trek/issues/277))
- Async memory indexing to avoid blocking agent turns ([#273](https://github.com/jose-compu/trek/issues/273))
- Write/edit tools enqueue dirty paths for async indexing ([#279](https://github.com/jose-compu/trek/issues/279))
- Quality filters for semantic memory indexing ([#274](https://github.com/jose-compu/trek/issues/274))
- Multi-workflow catalog with issue/PR/release DAGs ([#275](https://github.com/jose-compu/trek/issues/275))
- GitHub/GitLab/Gitea host adapters with graceful degradation ([#278](https://github.com/jose-compu/trek/issues/278))
- Archon fan_out and loop_group for parallel workflows ([#272](https://github.com/jose-compu/trek/issues/272))
- Archon wait/cancel/on_timeout/retry/denied_tools/if_skipped ([#276](https://github.com/jose-compu/trek/issues/276))
- Belay PR review pass integration ([#282](https://github.com/jose-compu/trek/issues/282))
- Index-time intent captions for semantic memory ([#280](https://github.com/jose-compu/trek/issues/280))
- Stable content-hash chunk IDs for semantic memory ([#281](https://github.com/jose-compu/trek/issues/281))
- Cross-file links for semantic memory ([#283](https://github.com/jose-compu/trek/issues/283))
- Semantic split and merge for chunking ([#284](https://github.com/jose-compu/trek/issues/284))

### Note

Retrieval (0.20-B) and injection routing (0.20-C) are not in this release. Composed coding DAGs are catalog includes and fan-out. The Archon runner does not execute them yet.

## [0.20.0-rc.1] - 2026-11-09

### Changed

- Archon include/with/inputs/returns for workflow composition ([#270](https://github.com/jose-compu/trek/issues/270))
- Structure-aware chunking for semantic memory ([#271](https://github.com/jose-compu/trek/issues/271))
- Hierarchical chunks with parent-child relationships ([#277](https://github.com/jose-compu/trek/issues/277))
- Async memory indexing to avoid blocking agent turns ([#273](https://github.com/jose-compu/trek/issues/273))
- Write/edit tools enqueue dirty paths for async indexing ([#279](https://github.com/jose-compu/trek/issues/279))
- Quality filters for semantic memory indexing ([#274](https://github.com/jose-compu/trek/issues/274))
- Multi-workflow catalog with issue/PR/release DAGs ([#275](https://github.com/jose-compu/trek/issues/275))
- GitHub/GitLab/Gitea host adapters with graceful degradation ([#278](https://github.com/jose-compu/trek/issues/278))
- Archon fan_out and loop_group for parallel workflows ([#272](https://github.com/jose-compu/trek/issues/272))
- Archon wait/cancel/on_timeout/retry/denied_tools/if_skipped ([#276](https://github.com/jose-compu/trek/issues/276))
- Belay PR review pass integration ([#282](https://github.com/jose-compu/trek/issues/282))
- Index-time intent captions for semantic memory ([#280](https://github.com/jose-compu/trek/issues/280))
- Stable content-hash chunk IDs for semantic memory ([#281](https://github.com/jose-compu/trek/issues/281))
- Cross-file links for semantic memory ([#283](https://github.com/jose-compu/trek/issues/283))
- Semantic split and merge for chunking ([#284](https://github.com/jose-compu/trek/issues/284))

### Note

Retrieval improvements (0.20-B), injection refinements (0.20-C), and remaining chunking work (0.20-A) are still to come.

## [0.19.9] - 2026-11-09

### Changed

- Session, project, and global memory are on by default. Host CLI lessons are stored once globally and are not copied into project or session.

## [0.19.8] - 2026-11-09

### Fixed

- Long-task continues keep remaining subtasks after a short "Task done." Working... stays until no further continue. Idle wrap-up loops stop.

## [0.19.7] - 2026-11-09

### Changed

- Pre-commit runs `./test.sh --affected`: only workspaces whose source or reverse-deps are staged. Staged test files only, when that package’s source did not change. Docs-only skips tests. Daily CI still runs the full suite. `TREK_FULL_TEST=1` forces it locally.

## [0.19.6] - 2026-11-09

### Changed

- GitHub CI and Lacan Scan run once daily at 05:00 UTC (06:00 CET), and only if `main` moved in the last 24 hours. Husky pre-commit runs check + tests; pre-push runs the build. Daily CI uses `./test.sh` like the local gate.

## [0.19.5] - 2026-11-09

### Fixed

- Grok no longer dies mid-edit with `Internal error during token parsing`. Thinking is not replayed with tool calls. A retry of that error drops thinking from the next request.

## [0.19.4] - 2026-11-09

### Fixed

- Layering control JSON (`{"action":"delegate",…}`, escalate/descalate) is not shown when the model `echo`s it via bash. The dim climb/delegate card stays.

## [0.19.3] - 2026-11-09

### Fixed

- Wait/poll bash (`sleep`, `gh pr checks --watch`, `gh run watch`) waits for exit up to 300s instead of detaching after 8s. An explicit `timeout` on other non-server commands also waits. Servers still detach.

## [0.19.2] - 2026-11-09

### Fixed

- Long-task continue slices no longer paint a grey internal prompt or teach escalate/descalate JSON. A later `continue` keeps the original goal. Control-JSON echo loops stop. Honesty stays off those noise slices so the TUI does not hop.

## [0.19.1] - 2026-11-09

### Fixed

- EffortRegulator spent-budget no longer stops the main turn. The 48-call cap applies to `spawn_branches` / `spawn_subtask` and nested branch work. Loop, repeat, and same-error stops stay.

## [0.19.0] - 2026-11-09

### Added

- Unix kit PATH probe (`/tools unix`). Missing optional tools skip; nothing is downloaded.
- `script_edit` (ex / `vim -Es` / ed / sed). No TTY. Snapshot before mutate. Compact 1–4 line card.
- Recipe packs (`trek recipes`, `/recipes`). Optional sg/mlr skip when missing.
- Decision/Scripts route: `replace X with Y in F` with no chat model. Dry-run, diagnostic, operator gates, and Law 1 still apply.

## [0.18.2] - 2026-11-08

### Fixed

- Long tasks stay on Workhorse. Keep-going prompts (`continue`, `start building`, `until you complete`) skip the Decision park and resume until the task is done or blocked. Live Decision `new-topic` no longer resets the ladder. Escalate, descalate, and Tooling delegate still switch models. Archon consult restores the prior floor.
- After a Decision park on API stacks, bind emits `↑ decision → workhorse · route` so the footer matches the actor.

## [0.18.1] - 2026-11-08

### Changed

- `/hierarchy` prints an aligned layering card (climb, runner, role table) instead of a flat dump.
- Layered API sessions pin network via bash and auto-delegate live facts (weather, URLs) to Tooling.
- Server-like bash (`python -m http.server`) no longer stalls Working... when the model passes `timeout: 8000`.
- Ladder control JSON is hidden in the console; the dim climb/delegate line remains.
- Checked-in Grok replies cover the complex layering prompts; explicit user climbs bind Planning/Frontier.
- Ladder-nav prompts bind the named tier; API stacks park on the catalog Decision (Grok Fast / Luna / Haiku), not local d1.
- `/hierarchy auto --catalog` binds Decision from `kind: decision` or the cheapest chat SKU. Liquid catalogs keep d1. Verifier stays unbound.
- Static Grok packs cover descalate, new-topic haiku, Decision yes/no, and ladder-nav.
- Tooling skips mute Archon `layer-tool-runners` so live fetch/grep can use bash.
- Archon node cards are one dim line. `layer-escalate` continues on Planning with tools after the handoff nodes.
- Layer-* handoff pins a role per node and rebinds that model. Handoff briefs parse from labeled prose. Consult restores the prior floor.
- Archon workflows use `when:`, `trigger_rule`, `loop`, `output_format`, and `allowed_tools` on layer-* and all domain DAGs.
- Independent Archon waves use cpa-agents in parallel. The shared session agent stays sequential. `layer-hypotheses` fans out three theories.
- Static Archon × subtask fixtures cover hypotheses fan-out, escalate handoff, parallel runners, and consult/descalate/finance compose.
- Delegate/descalate to Tooling keeps `tooling · <sku>` in the lower-right footer for that turn.
- Named climbs stay on that SKU. Soft intent uses Decision; Jaccard no longer drops the floor. Workhorse stays the actor until a named climb, a failure, or live Decision `planning`.

## [0.18.0] - 2026-11-07

### Added

- Domain lessons on layered roles: Workhorse writes, meta layering triggers, recall into the acting role ([#189](https://github.com/jose-compu/trek/issues/189)).
- Domain workflows compose with `layer-*`. Trace `workflow` + `layer_workflow`; optional node `role:` ([#188](https://github.com/jose-compu/trek/issues/188)).
- Mix-source / mix-vendor verifier, layer-route JSONL telemetry, remaining D26 packs, `trek models benchmark --layering` ([#198](https://github.com/jose-compu/trek/issues/198)).
- `/thinking briefly|deep|off` and a compact thinking briefly card. #108 128-token floor remains unless deep is pinned ([#197](https://github.com/jose-compu/trek/issues/197)).
- Layer-* workflows execute via cpa-agents; join is `layer_join` ([#195](https://github.com/jose-compu/trek/issues/195), [#196](https://github.com/jose-compu/trek/issues/196)).
- `/hierarchy auto --catalog` maps Tooling/Workhorse/Planning/Frontier from a provider catalog fixture. One-model catalogs stay single. Verifier and Decision stay unbound. Layered `api` climbs the mapped SKUs ([#194](https://github.com/jose-compu/trek/issues/194)).
- Climb is Workhorse ⇄ Planning ⇄ Frontier; Tooling is a runner, not a rung ([#193](https://github.com/jose-compu/trek/issues/193)).
- Typed `LayerDecision` + faux layering harness ([#191](https://github.com/jose-compu/trek/issues/191)).
- Fourteen bundled `layer-*` Archon workflows; `/workflows` lists them ([#192](https://github.com/jose-compu/trek/issues/192)).
- Layering config: `single` / `auto` / `manual`, `/hierarchy auto|single`, `trek models set-layering` ([#190](https://github.com/jose-compu/trek/issues/190)).

## [0.17.0] - 2026-11-07

### Added

- Compact console cards (1–4 lines, `ctrl+o` expands), compact startup chrome, live footer tokens ([#169](https://github.com/jose-compu/trek/issues/169), [#177](https://github.com/jose-compu/trek/issues/177), [#178](https://github.com/jose-compu/trek/issues/178)).
- Performance profiles: `npm run profile:tui` / `profile:rpc` `--json`, `npm run profile:e2e`, CI budgets in `test/performance-budgets.json` ([#112](https://github.com/jose-compu/trek/issues/112), [#113](https://github.com/jose-compu/trek/issues/113)).

### Changed

- Cold-start, reflective-loop, and session JSONL write-path cuts ([#109](https://github.com/jose-compu/trek/issues/109)–[#111](https://github.com/jose-compu/trek/issues/111)).
- Bash detaches a still-running command after 8s (or a listen/bind line). `block_until_ms: 0` waits. Lesson notices carry a brief title. Jailbreak-from-tool-output is narrow by default ([#170](https://github.com/jose-compu/trek/issues/170), [#171](https://github.com/jose-compu/trek/issues/171)).
- Several TUI sessions can run at once. API mode does not load MiniLM. `llama-server` probes a free port ([#175](https://github.com/jose-compu/trek/issues/175)). `TREK_MEMORY_LOCAL`, `TREK_MEMORY_DOWNLOAD`, and `TREK_LLAMA_PORT_START` are documented.

## [0.16.1] - 2026-10-31

### Added

- Decision Index: solve at d1 when possible; creative JSON packs; Tooling invents a pack when none fits ([#166](https://github.com/jose-compu/trek/issues/166), [#167](https://github.com/jose-compu/trek/issues/167)).
- Bidirectional ladder, topic reset → Decision, malformed tool-arg escalate ([#163](https://github.com/jose-compu/trek/issues/163)–[#165](https://github.com/jose-compu/trek/issues/165)).

## [0.16.0] - 2026-10-31

### Added

- Console: `/hierarchy`, Terminal.app-safe chords, bash recipes, model benchmark report.
- Local / hybrid ladder Tooling → Workhorse → Planning → Frontier with escalate and a dim elevation line. Decision (LFM d1) is documented; the Index loader follows.
- The README banner is the 0.16 Console image with the 🏔️ mark.

## [0.15.1] - 2026-10-31

### Fixed

- A request to fix, push, or unblock does not start the engineering review. That review quoted a rule and then refused tools, so a failed check was never read. A review that does not ask for a fix still runs, and it does not invent a rule or a debt.

## [0.15.0] - 2026-10-31

### Added

- A lesson belongs to one domain. Each of the twenty domains ships a pattern: categories, areas, severity, fields, promotion targets, a threshold, and what is never stored. `.trek/domains/<id>/lessons.yaml` replaces the bundled pattern. `/patterns` lists and edits that file. The first edit can be restored.
- The lesson is checked locally. A secret is not stored. A repeat raises the count and is not written again. One repair call runs only when the typed record is not usable.
- Recall uses a lesson only in its domain. Meta, AI, Security, and Engineering stay available. A lesson with no domain is unchanged.
- At the threshold the session offers a domain skill. `/crystallize` still waits for Yes. Yes writes `.trek/domains/<id>/skills/<target>.md` and loads it on the next session in that domain. Below the threshold the lesson stays a lesson. A 0.14 lesson with no category still writes `.trek/skills/lessons/<name>/SKILL.md`.
- `/lessons <domain>` lists that domain.

### Changed

- A workflow node calls a tool only when that node allows it. The earlier node reply is in the prompt. If there is none, the prompt says so.
- The prompt stays on screen when Working... appears.
- An Archon node card keeps the grey background. Rules are dim, labels use the accent, and values are lighter.
- The README banner is the 0.15 Domain Learning image.

## [0.14.1] - 2026-10-30

### Changed

- The honesty line is a short status row. High is a green check, medium a yellow mark, low a red mark. A zero count stays dim. An assumption or an unverified claim is on its own line.
- A stored lesson prints one dim line under the answer.
- Working... appears when the prompt is accepted, before the lesson write and the promotion call.
- Shortcut keys, the git branch, and the model name use the theme accent. The rest of the footer stays gray. Context still turns yellow above 70% and red above 90%.

## [0.14.0] - 2026-10-29

### Added

- `spawn_branches` runs up to four independent subtasks in parallel. Each branch gets its summary only and the same tools, laws, and operator mode. A file written by one branch is claimed for that spawn. Bash calls and confirm dialogs run one at a time. HALT stops every branch. `gather` merges branch summaries in the order given.
- Lessons. After a turn with a tool error, a law block, or an effort stop, or after a correction, the session model writes one lesson into project memory. Each prompt, the Frontier model (Planning when Frontier is not assigned) picks up to five of the 20 nearest lessons for the prompt. An invented id is dropped. `TREK_LESSONS=0` and `TREK_LESSON_PROMOTION=0` turn the two steps off.
- `/crystallize <id>` asks that same model whether the lesson should become a skill. A no stops. A yes waits for you. Yes writes `.trek/skills/lessons/<id>/SKILL.md`, loaded on the next session. Print mode cannot approve, and a grant does not skip the Yes. `/lessons` lists them. `/crystallize remove <id>` keeps the file under `history/`. Compaction keeps the intent, the lesson ids, and the errors.

## [0.13.1] - 2026-10-29

### Added

- `/domains` and `/workflows` in a session. The list shows each domain, whether it is on, and the workflow name. Enable and disable use the same store as the CLI. Meta, AI, Security, and Engineering stay on. The command does not run a workflow.
- A workflow reply is checked against its nodes. A skipped node, or a fact that is not in the turn, is marked on that turn. The check does not post, edit, or run a tool.
- A prompt can create a domain workflow, edit one, or restore the previous version. The previous YAML is kept under `.trek/domains/<id>/history/`.
- Supervised mode asks before a gated tool. Yes runs that call. `/confirm bash` allows the next call.
- `--operator-mode ask` answers and may read files or the web. It does not write, edit, or run bash. Act stays open.

## [0.13.0] - 2026-10-28

### Added

- Operator modes for 0.13. `supervised` waits on a gated tool. `delegated` runs a gated tool named in `--operator-grant`. `checkpoint` keeps the act phase closed until it is opened. `diagnostic` remains trace-only. The laws are unchanged.
- A selected Archon workflow is called node by node. A prompt node is one model step. `$USER_MESSAGE` and `$id.output` are substituted once. A `loop` node is an object with `prompt`, `until`, and `max_iterations`. `command`, `script`, and `loop` still do not run.
- An ambiguous or destructive prompt asks one question and does not call the model. `--tone plain` changes wording and leaves law text unchanged. Repeating the same tool call three times is flagged as a loop.
- Telegram safe mode. An owner runs the agent. A guest may talk and gets no tools, no confirmations, and no model call when the text asks for a secret, a tool, or a rule change. A stranger is still ignored.

## [0.12.0] - 2026-10-28

### Added

- Domain workflows. Twenty Archon workflows ship with the package. Meta, AI, Security, and Engineering stay on. `trek domains` and `trek workflows` list, enable, disable, add, show, and run them.
- A detected workflow draws a green `workflow` call. Filled parameters are colored inside the call. The YAML sent to the model stays plain.

## [0.11.0] - 2026-10-28

### Added

- Memory release. Local memory on LogosDB. `remember`, `recall`, and `forget` use three stores: session, project (`.trek/memory/`), and global (off unless enabled). A project lesson is recalled by a later session in that repo. File chunks and thinking traces are embedded with a situating header. `/memory` shows the layers and the live chunk count in each store. `memory.enabled: false` or `--memory off` skips indexing, the watcher, and embeddings.
- `/memory add <path>` indexes a file or folder, including one that gitignore skipped. `/memory remove <path>` drops those chunks and leaves them out of later reindexes. `/memory` lists the included and excluded paths.

### Changed

- A recall card colors the layer, kind, tag, and file span. The passage stays in the tool-output color. The text sent to the model stays plain.

## [0.10.3] - 2026-10-28

### Added

- `/memory add <path>` indexes a file or folder, including one that gitignore skipped. `/memory remove <path>` drops those chunks and leaves them out of later reindexes. `/memory` lists the included and excluded paths.

## [0.10.2] - 2026-10-28

### Changed

- A recall card colors the layer, kind, tag, and file span. The passage stays in the tool-output color. The text sent to the model stays plain.

## [0.10.1] - 2026-10-28

### Added

- Local memory on LogosDB. `remember`, `recall`, and `forget` use three stores: session, project (`.trek/memory/`), and global (off unless enabled). A project lesson is recalled by a later session in that repo. File chunks and thinking traces are embedded with a situating header. `/memory` shows the layers and the live chunk count in each store. `memory.enabled: false` or `--memory off` skips indexing, the watcher, and embeddings.

## [0.10.0] - 2026-10-28

### Added

- `--effort off|normal|loose` and the `effort` setting. `loose` multiplies every effort stop by 10. `off` does not stop the turn for effort. Safety checks stay on.
- Independent reads, and edits of different files, run together. Edits of the same file stay in order. `trek processes` and `/processes` print parallel, sequence, guarded choice, and inversion, with the session seed, including a prompt that uses one tool at a time. A revert applies the inverse, then `.trek` history, then git.

## [0.9.1] - 2026-10-28

### Fixed

- An edit that already matches the file is not shown in the terminal.

## [0.9.0] - 2026-10-28

### Fixed

- Large `edit` tool calls that arrive with `edits` as one JSON string are recovered. A truncated payload keeps the complete replacements instead of failing as `edits.0: must be object`.
- An `edit` that misses because the middle of a block drifted still applies when the first and last lines bound that block. A miss includes the current lines instead of only a token.
- An `edit` that matches text already equal to the replacement reports that no change is needed instead of failing.
- Parallel edits apply to different files. A second edit of the same file in one turn is not dropped as a duplicate.
- An edit that restores text already replaced in the same prompt is refused, including inside a larger block, and the latest command errors are repeated there.
- An edit that already matches the file is reported once. The same notice does not repeat.
- A failed command leads with the located compiler errors. The same errors stop the turn, and so does the fourth failure of that command.
- xAI may accept an over-window prompt and return stop. Overflow is still detected when the reported input exceeds the window.

### Added

- `spawn_subtask` runs a child depth-first with a summary-only handoff. Depth 6 aborts with the depth limit. An intention with no next action is repaired and the turn still makes a tool call.
- The live tool loop stops when the same action is used 4 times, the same error repeats 8 times, or the prompt uses its 48 tool calls. A new error, such as a failed build log, is progress. The tool result names the EffortRegulator reason.
- Component routing. A tool step names the Tooling model. Retry 2 uses the next tier. `trek:audit_step` stores `routeReason`. The role stays Workhorse. A later Decision model such as Jev can fill that slot.
- Short thinking traces (#108). A tool-using turn asks for `reasoning` `minimal` and a 128-token thinking budget. Local models get the same cap in the prompt.

### Security

- Project trust gate from Pi 0.79.0 (GHSA-mqxh-6gq7-558m / CVE-2026-54325). See `UPSTREAM.md`. Pi 0.78.1 fixes for the extension temp path, HTML export URLs, and `auth.json` mode were already in this tree. Dependency pins stay at the 0.8.1 versions.

## [0.8.1] - 2026-10-01

### Fixed

- Production dependencies: `brace-expansion` 5.0.12, `protobufjs` 7.6.6, `shell-quote` 1.11.0, `undici` 8.11.2, and Gondolin's `undici` 6.29.0.

## [0.8.0] - 2026-09-30

### Added

- 0.8.0 Runtime registry: `trek models` (`list`, `set-mode`, `set-suite`, `set-role`, `benchmark`). Default mode is remote API. Local llama.cpp is opt-in. Each `trek:audit_step` records `role` and `source`.

### Changed

- A local or hybrid local role completes on `llama-server`. The saved API model is not called and is not overwritten. A missing GGUF fails the turn instead of falling back to the API.
- In pure local mode, a request to build, run, or open something keeps requiring a tool until a file tool and `bash` have both run.
- The honesty footer is one line: `honesty confidence=<level> assumptions=<n> unverified=<n>`. Trailing status chatter is omitted from the answer.
- `llama-server` logs go to `~/.trek/logs/llama-server.log`. The session stops those processes on exit, including `trek --print`. A local completion stops after 120 seconds or 4,096 tokens.

## [0.7.5] - 2026-09-08

### Fixed

- Do not treat a missed oldText as already applied just because newText exists elsewhere. If DBODY is still in the file, retry edit.
- Re-run a cached edit when oldText is still on disk. Set replaceAll to change every occurrence instead of rewriting the file.

## [0.7.4] - 2026-09-08

### Fixed

- Failed edits are not cached, so a retry can run. Duplicate success says the change is already applied and must not be rewritten.
- If oldText misses but newText is already uniquely in the file, edit reports that and does not rewrite.

## [0.7.3] - 2026-09-08

### Fixed

- Edit matches when only indentation or tabs/spaces differ, and failed edits tell the model to retry instead of rewriting the file.
- Strip leftover `[idempotent]` prefixes from old tool results before they reach the model ([#96](https://github.com/jose-compu/trek/issues/96)).
- Do not cache bash in the same prompt. Re-running the same command after an edit must execute again.

## [0.7.2] - 2026-09-07

### Fixed

- Drop the `[idempotent]` prefix from duplicate write/edit/bash tool results so models see plain language, not a wrapper tag ([#96](https://github.com/jose-compu/trek/issues/96)).

## [0.7.1] - 2026-09-07

### Fixed

- Stop Grok 4.6 reasoning loops: honor thinking level via `reasoning_effort`, abort repeated thinking, and do not auto-retry that error ([#95](https://github.com/jose-compu/trek/issues/95)).

## [0.7.0] - 2026-09-01

**Audit** — honest best-effort determinism (ROADMAP 0.7.0).

### Added

- **Reproducibility policy** (`default` / `strict_audit`), session seed (default `42`, D5), and `trek:reproducibility` session JSONL record ([#70](https://github.com/jose-compu/trek/issues/70), [#75](https://github.com/jose-compu/trek/issues/75)).
- **Seed propagation** to OpenAI, Gemini, Vertex, Azure, and llama.cpp-compatible completions; Anthropic omits seed. OpenAI completions copy `system_fingerprint` when present ([#71](https://github.com/jose-compu/trek/issues/71)).
- **Startup determinism warning** when the active provider cannot honor seed ([#72](https://github.com/jose-compu/trek/issues/72)).
- **`trek config reproducibility`**: show/set mode and seed ([#74](https://github.com/jose-compu/trek/issues/74)).
- **Per-step audit record** `trek:audit_step` on session JSONL (model, seed, hashes, `system_fingerprint`) ([#73](https://github.com/jose-compu/trek/issues/73)).
- **0.7.0 Audit acceptance gate** (same seed → same tool intent, fingerprint, warnings, schema) ([#76](https://github.com/jose-compu/trek/issues/76)).

### Changed

- README/CLI help document reproducibility modes, seed honesty, and `TREK_SEED`; lockstep package versions are 0.7.0 ([#77](https://github.com/jose-compu/trek/issues/77)).

## [0.6.0] - 2026-08-27

**Trace + Telegram** — O→I→A→R traces and a remote Telegram channel (ROADMAP 0.6.0).

### Added

- **Trace schema v1** on `trek:reflective_cycle`: `schemaVersion`, `cycleId`, timestamps (cycle + per phase), `toolNames`, `lawsVerdict.pre` / `lawsVerdict.post` ([#45](https://github.com/jose-compu/trek/issues/45)).
- **`trek trace list|show|diff`**: inspect session cycle traces and intention vs outcome ([#46](https://github.com/jose-compu/trek/issues/46), [#48](https://github.com/jose-compu/trek/issues/48)).
- **`trek trace fork`** and cycle-boundary checkpoints (`trek:cycle_checkpoint`) ([#46](https://github.com/jose-compu/trek/issues/46), [#47](https://github.com/jose-compu/trek/issues/47)).
- **Diagnostic mode** (`--diagnostic` / `TREK_DIAGNOSTIC=1` / settings `diagnostic`) blocks mutating tools ([#49](https://github.com/jose-compu/trek/issues/49)).
- **`trek trace replay`** counterfactual stub: fork a cycle and inject a patched observe payload ([#50](https://github.com/jose-compu/trek/issues/50)).
- **Trace test gate** (faux LLM): fork from cycle 5, laws pre/post, intention vs outcome, counterfactual observe ([#51](https://github.com/jose-compu/trek/issues/51)).
- **`trek telegram`**: long-poll Bot API, token/allowlists, isolated DM sessions and `/start|/new|/status|/stop|/help` ([#52](https://github.com/jose-compu/trek/issues/52), [#53](https://github.com/jose-compu/trek/issues/53)).
- **Telegram Groups** (mention/command, per-chat session) and remote `/confirm` + HALT isolation ([#54](https://github.com/jose-compu/trek/issues/54), [#55](https://github.com/jose-compu/trek/issues/55)).
- **Telegram media**: inbound photos/documents staged under `.trek/telegram/inbox/`; long replies split or sent as a file; group traces omitted; stickers/voice ack unsupported ([#56](https://github.com/jose-compu/trek/issues/56)).

### Changed

- README/ROADMAP current version is 0.6.0; CLI help documents `trek trace` and `trek telegram` allowlists and group safety ([#58](https://github.com/jose-compu/trek/issues/58)).
- Milestone product work is complete on `main` ([#43](https://github.com/jose-compu/trek/issues/43), [#44](https://github.com/jose-compu/trek/issues/44)); remaining release chore is the `v0.6.0` git tag.

## [0.5.1] - 2026-08-23

### Changed

- GitHub release binaries renamed from `pi-*` to `trek-*`.

### Added

- Pi plugin compatibility regression tests ([#41](https://github.com/jose-compu/trek/issues/41)).

### Fixed

- `@trek/ai`: refreshed models.dev catalog metadata.

## [0.5.0] - 2026-08-22

**Undo** — durable `.trek` file history (ROADMAP 0.5.0).

### Added

- **`.trek/manifest.json` + version artifacts:** diffs for edits; full snapshots on create/delete/rename.
- **Session JSONL checkpoints:** `trek:edit_batch_checkpoint` so in-session undo survives restart.
- **CLI:** `trek history`, `trek revert --prompt N`, `trek revert --step ID`.
- **Parsed bash undo:** simple `rm` / `mv` (no pipes) snapshot before mutation.
- **Optional labeled git commits:** `--git-commit` / `TREK_GIT_COMMIT=1` (no stash, no history rewrite).
- **Idempotency keys** on write/edit/bash for the current prompt.
- **Dry-run** no longer records undo batches.

### Tests

- ROADMAP gate (3-prompt revert, delete snapshot, gated block) plus scripted mock operator shortcuts.

## [0.4.0] - 2026-07-02

**Guardrails** — safety harness minimum (SPECS_SAFETY_HARNESS MVP).

### Added

- **SafetyChecker + Laws hierarchy:** pre-flight and post-flight checks on mutating tools (Law 0 harmful intent, Law 1 destructive shell / read-before-write).
- **HALT / Off switch** at tool boundaries; new user prompt clears HALT (explicit resume).
- **Reversibility tiers** on built-in tools: `free | cheap | gated | forbidden`.
- **Undo engine:** multi-level undo (`undoLastBatches`, `undoToPrompt`), Keep All, undo selector UI in TUI.
- **Dry-run** for write/edit/bash (TUI toggle, `--dry-run` CLI flag).
- **Sandbox** for bash via macOS `sandbox-exec` (`/sandbox`, `--sandbox` CLI flag).
- **Honesty protocol:** confidence + `assumption_ledger[]` in final output; verified vs `from_training_unverified` claims.
- **Reflective loop integration:** O→I→A→R trace fields and `lawsVerdict` on cycle traces.
- **Typed tool output validation** with `[schema-mismatch]` reflection notes.
- **TUI polish:** shortcut bar (`shift+ctrl+/`), ASCII banner above input; print mode `--verbose`.
- **Acceptance test gate:** `guardrails-checklist.test.ts` (14 tests) + live CLI smoke script.
- **Pi Coding Agent plugins:** community packages from [pi.dev/packages](https://pi.dev/packages) install via `trek install npm:<package>`; Pi import aliases and `"pi"` manifests supported (see README).

## [0.3.0] - 2026-06-14

**Loop** — reflective agent skeleton (O→I→A→R).

### Added

- **Reflective loop:** Observe → Intend → Act → Reflect per prompt; Act delegates to existing agent loop.
- **Eight component stubs** + PolicyConstraints / EffortRegulator gates.
- **Meta-tools** `observe()` and `reflect(scope)`; session JSONL `trek:reflective_cycle` traces.
- Opt out: `TREK_REFLECTIVE_LOOP=0`.

## [0.2.1] - 2026-06-14

### Added

- **Prompt labels in TUI:** `#1`, `#2`, … on user messages and in the input editor (next prompt id).

### Fixed

- **Post-compaction resume:** auto-retry no longer fails with “Cannot continue from message role: assistant”.
- **Startup changelog:** Trek entries only (Pi `0.10.x` no longer treated as newer than Trek `0.2.0`).

### Changed

- **`TREK_*` env vars:** primary prefix (`TREK_DEBUG`, `TREK_OFFLINE`, `TREK_ALLOW_LOCKFILE_CHANGE`, …); legacy `PI_*` still accepted.
- **Branding:** user-facing strings use Trek instead of Pi where applicable.

## [0.2.0] - 2026-06-04

**Prologue** — constitution, batch CLI, prompt numbering, debug mode.

### Added

- **Prologue / constitution:** load `~/.trek/prologue.md` or project `.trek/prologue.md`; bundled `.trek/prologue.md` in this repo.
- **Prompt numbering:** monotonic `#1`, `#2`, … in session JSONL (`prompt_meta` entries).
- **Batch CLI:** `trek --batch prompts.txt`, stdin pipe, `--output jsonl`.
- **Debug mode:** `trek --debug` or `TREK_DEBUG=1`.

## [0.1.0] - 2026-06-04

**Genesis** — hard fork from Pi Coding Agent.

### Added

- Trek CLI, `@trek/*` workspace packages, `~/.trek` config layout.
- Pi plugin compatibility shims and baseline build/test pipeline.
- [`UPSTREAM.md`](UPSTREAM.md) pinning Pi baseline.
