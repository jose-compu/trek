![Trek Agent banner. The artwork is the 0.20 semantic-memory graphic.](./assets/banner-0.20.png)

# Trek Agent v1.0.0-rc.17

Trek is a **hard fork of the [Pi Coding Agent](https://pi.dev/)** — the minimal terminal coding agent with read, bash, edit, write, and `script_edit` tools, sessions, and a TypeScript extension ecosystem.

Pi optimizes for simplicity and adaptability: you extend it with plugins rather than inheriting a heavy built-in stack. Trek keeps that surface — CLI ergonomics, Pi packages, and extension APIs — and adds a **staged roadmap** toward a production-grade agent with explicit safety, determinism, memory, domain-specific workflows, and local model routing.

**What Trek adds (roadmap-driven):**

| Layer | Goal | Releases |
|---|---|---|
| **Safety** | Laws hierarchy, HALT, read-before-write, honesty protocol, dry-run, sandbox, undo. Operator modes, one clarifying question, and Telegram guest safe mode | **0.4.0 Guardrails** → **0.13.0 Guardrails+** |
| **Undo** | `.trek` file versions, `trek history` / `trek revert`, labeled git commits | **0.5.0 Undo** |
| **Determinism** | Full O→I→A→R traces, replay, seed logging, honest reproducibility limits | 0.6.0 Trace → **0.7.0 Audit** |
| **Memory** | Session / project / global layers with incremental indexing | **0.11.0 Memory** |
| **Domain workflows** | Predefined per-domain workflows in [Archon](https://github.com/coleam00/archon) YAML (`name`, `description`, `nodes`). The initial domains come from [self-improving-skills](https://github.com/jose-compu/self-improving-skills). A new domain can be added with its own workflow. Each task context detects the work domain and the Archon workflow it needs (Meta, AI, Security, and Engineering always candidates). A green `workflow` call shows the filled parameters. A prompt node is one model step. `trek workflows run` is an override | **0.12.0 Domains** |
| **Local model hierarchy** | API-first by default. Opt-in `local` / `hybrid` llama.cpp roles (Mistral suite). Frontier is the fourth layer. Per-component routing is later | **0.8.0 Runtime** → **0.9.0 Routing** |
| **Algebra** | Safe tools run together. Same-file writes stay ordered. The process tree is seeded and reversible | **0.10.0 Algebra** |
| **Learning** | A lesson after a failed turn, typed by domain, recalled only there, and a skill only after you confirm | **0.14.0** → **0.15.0 Domain Learning** |
| **Console** | Hierarchy ladder with escalate, `/hierarchy`, Terminal.app chords, bash recipes, benchmark | **0.16.0 Console** |
| **Performance** | Compact 1–4 line cards (`ctrl+o`), cold-start and write-path cuts, CI latency budgets | **0.17.0 Performance** |
| **Layering** | Optional stack (`single` / `auto` / `manual`). Climb is Workhorse ⇄ Planning ⇄ Frontier. Tooling is a runner. `/thinking briefly` | **0.18.0 Layering** |
| **CLI power tools** | `script_edit` (ex / `vim -Es` / ed / sed), Unix kit probe, recipes, Scripts route with no chat model | **0.19.0** |
| **Semantic memory** | Chunked index, one-hop neighbors, coding DAGs in the catalog | **0.20.0** |
| **1.0 release candidate** | Science LaTeX catalog, `trek bench`, Gemini 3.7/3.8 thinking levels, xAI ladder on models the key can call, OpenAI Responses request fixes, global Escape interrupt | **1.0.0-rc.17** |

Every user turn follows **Observe → Intend → Act → Reflect** (O→I→A→R). Safety checks wrap **Act**. During **Intend**, Trek detects the work domain from that task context and selects the workflow the context needs. The next turn detects again. Traces and audit metadata accumulate over time so behavior is inspectable, not opaque.

Pi compatibility is preserved: community packages from [pi.dev/packages](https://pi.dev/packages) install with `trek install npm:<package>`. See [Pi Coding Agent plugins](#pi-coding-agent-plugins) below.

**Version:** 1.0.0-rc.17 on `release-1-0-rc1` (newest prerelease binaries: `v1.0.0-rc.14`). Stable line: **0.20.8** on `release-0-20`. See [CHANGELOG.md](./CHANGELOG.md) and [ROADMAP.md](./ROADMAP.md). Upgrade from 0.20: [packages/coding-agent/docs/upgrade-1.0.md](packages/coding-agent/docs/upgrade-1.0.md).

## What 1.0.0 means

1.0.0 is the first major ship gate. The `1.0.0-rc.N` tags are release candidates, not the final `v1.0.0` tag. GitHub prereleases with binaries exist through `v1.0.0-rc.14`. Tags rc.15–rc.17 have no release assets (their binary build failed). They keep the 0.20 agent (tools, sessions, domains, memory, layering) and add the behavior in the upgrade guide. Multilingual embeddings stay **0.21**. The faux agentic-bench CI gate stays **1.1**. npm publish stays off.

`~/.trek/agent/` and project `.trek/` are unchanged. Replacing the binary does not rewrite settings, sessions, or lessons.

One-page session map: [assets/cheatsheet-1.0.png](./assets/cheatsheet-1.0.png) (source [assets/cheatsheet.html](./assets/cheatsheet.html)). En español: [assets/cheatsheet-1.0-es.png](./assets/cheatsheet-1.0-es.png) (fuente [assets/cheatsheet-es.html](./assets/cheatsheet-es.html)).

## Quick start

Download the archive for your machine from `https://github.com/jose-compu/trek/releases/tag/v1.0.0-rc.14`, the newest prerelease with binaries. For rc.15–rc.17 changes, build from this branch. `releases/latest` is the stable tag (**v0.20.8**), not this candidate. `@trek/coding-agent` is not on the npm registry.

| OS | Archive |
|---|---|
| macOS Apple silicon | `trek-darwin-arm64.tar.gz` |
| macOS Intel | `trek-darwin-x64.tar.gz` |
| Linux x64 | `trek-linux-x64.tar.gz` |
| Linux ARM64 | `trek-linux-arm64.tar.gz` |
| Windows x64 | `trek-windows-x64.zip` |
| Windows ARM64 | `trek-windows-arm64.zip` |

macOS / Linux (swap the archive name for your machine):

```bash
curl -fsSL -o trek.tar.gz https://github.com/jose-compu/trek/releases/download/v1.0.0-rc.14/trek-darwin-arm64.tar.gz
tar -xzf trek.tar.gz
export PATH="$PWD/trek:$PATH"
cd /path/to/your/project
trek
```

The archive unpacks to a `trek/` folder. The binary is `trek/trek`. Keep that folder together (themes, domains, and native helpers sit beside the binary). Config and sessions live under `~/.trek/agent/`.

Windows: unzip `trek-windows-x64.zip` and run `trek.exe` from that folder. `native/logosdb.node` must stay beside `trek.exe`. The compiled binary does not use the `bindings` package to find it.

From this repo:

```bash
cd trek
npm install
npm run build
npx trek --help
```

Fresh install on a clean Linux or macOS machine (needs only `curl`, `tar`, and `git`; downloads Node.js 22 into the prefix when none is on `PATH`; no sudo):

```bash
curl -fsSL https://raw.githubusercontent.com/jose-compu/trek/release-1-0-rc1/scripts/fresh-install.sh | bash
~/.local/bin/trek --version
```

It builds `release-1-0-rc1` from source into `~/.trek/install` and writes a `trek` launcher to `~/.local/bin`. `--binary v1.0.0-rc.14` installs the release archive instead. `--source .` installs a local checkout. See `scripts/fresh-install.sh --help`. CI runs it in a bare `debian:bookworm-slim` container (`.github/workflows/fresh-install.yml`).

## Status

**1.0.0-rc.17** is the current release candidate on `release-1-0-rc1`. The newest GitHub prerelease with binaries is `v1.0.0-rc.14`. Stable tag remains **0.20.8**. There is no published `@trek/*` package on npm. Factory `layering: single` (one Workhorse). `/hierarchy auto` maps Tooling / Workhorse / Planning / Frontier from a catalog. Climb is Workhorse ⇄ Planning ⇄ Frontier; Tooling is a runner, not a rung. `/thinking briefly`. A domain DAG and a `layer-*` DAG may run on the same turn. Lessons stay domain-typed. **0.17.0** compact cards (`ctrl+o`), faster startup and JSONL, CI budgets, several TUI sessions at once. **0.16.1** parks on Decision (d1) and may solve structured turns there (or invent a Decision pack via Tooling). Footer chords work in Terminal.app. Bash recipes and `trek models benchmark` ship. **0.15.1** stopped a fix/push/unblock prompt from starting the engineering review. **0.15.0** types a lesson by its domain and recalls it only there. `/patterns` edits the pattern. `/crystallize` writes a domain skill only after you confirm. A workflow node calls a tool only when that node allows it. **0.14.1** shows the honesty line, a stored lesson, and Working... as soon as there is something to report. Shortcut keys, the branch, and the model name use a quiet accent. **0.14.0** runs up to four branches at once. A failed turn stores a lesson. `/crystallize` writes a skill only after you confirm. **0.13.1** `/domains` turns a domain on or off for the next prompt. A workflow reply that skips a node, or adds a fact that is not in the turn, is marked on that turn. **0.13.0** added operator modes. `--operator-mode` chooses supervised, delegated, checkpoint, diagnostic, or ask. Ask answers and may read. It does not write. The laws stay in force. A selected Archon workflow is called one node at a time. An ambiguous prompt asks one question. On Telegram, a guest may talk and cannot run tools. **0.12.0** draws a green workflow call. Domain commands are in [Domains](#domains). **0.11.0** memory is documented in [Memory](#memory). **0.10.0** runs independent reads, and edits of different files, together. `trek processes` prints the seeded tree. `--effort loose` multiplies the effort stops by 10, and `--effort off` does not stop the turn for effort. **0.9.1** hides an edit that already matches the file. **0.9.0** routes each component, keeps same-file edits from colliding, and stops a prompt that repeats a failed command or a no-op edit. **0.8.1** updated production dependencies flagged by `npm audit`. **0.8.0** made remote API the default and kept llama.cpp opt-in. **0.7.0 Audit** shipped the session seed (default `42`), `default` / `strict_audit` modes, per-step `trek:audit_step` records, and honest warnings when a provider cannot honor seed. Bit-exact replay is not claimed on closed APIs or on GPU llama.cpp. Artifact files under `.trek/versions/` are local history (keep them out of git; labeled commits are the git undo layer).

## Memory

Local semantic memory on LogosDB. A later prompt in the same project can use a stored lesson or an indexed file without calling `recall`. The matching chunks are added to the system prompt. The model text stays plain. Full notes: [packages/coding-agent/docs/memory.md](packages/coding-agent/docs/memory.md).

Three stores. A row cannot cross a boundary.

| Layer | Default | What it holds |
|---|---|---|
| Session | on | Question and answer, one thinking excerpt, compaction handoff. Dropped by `/new`. |
| Project | on | Lessons and file chunks in `.trek/memory/`. Kept for the next session in that directory. |
| Global | on | Host CLI lessons and notes in `~/.trek/memory/`. Same fact is not also stored in project or session. |

```bash
/memory                         # layers, topK, chunk counts, include and exclude
/memory index                   # reindex the project
/memory add docs/catalog        # index a file or folder, even if gitignore skipped it
/memory remove notes            # delete those chunks and leave the path out
```

`remember` stores a lesson (project by default; host CLI facts go to global). `recall` searches the layers that are on. `forget` deletes the closest row in one layer. A recall card colors the layer, kind, tag, path, and line span.

`--memory off` skips indexing, the watcher, embeddings, injection, and the memory tools for that process. It does not write settings. The same happens when `memory.enabled` is false, or when session, project, and global are all false.

```json
{
  "memory": {
    "enabled": true,
    "session": true,
    "project": true,
    "global": true,
    "topK": 5
  }
}
```

Project `.trek/settings.json` overrides the global settings file. `topK` is an integer from 1 to 50. Each injected hit is cut at 400 characters. At most one thinking row is injected, and only when its score is at least the weakest file or lesson already chosen.

The indexer walks a project directory (a marker such as `.git` or `package.json`, not your home directory). It skips `.git`, `node_modules`, `dist`, `.trek`, lockfiles, binaries, and files over 200 KB. Gitignore applies unless you `/memory add` the path. Embeddings are MiniLM in `local` / `hybrid`. API mode does not load MiniLM unless `TREK_MEMORY_LOCAL=1`. A file over 200 KB has to be split. `/memory add` and `/memory remove` are stored in `.trek/memory/paths.json`. Several TUI sessions may run at once; `llama-server` probes a free port from 18080 (`TREK_LLAMA_PORT_START`).

## Domains

Twenty Archon workflows ship with the package. Meta, AI, Security, and Engineering stay on and cannot be disabled. The other sixteen start on and can be turned off. A domain added with `trek domains add` starts off.

Each turn scores the task against the enabled terms and injects one workflow. The session draws a green `workflow` call. The domain, the workflow name, and the filled parameters are colored inside that call. The YAML sent to the model stays plain. The next turn selects again.

```bash
trek domains list
trek domains disable finance
trek domains enable finance
trek domains add warehouse oxblood.yaml
trek workflows show finance
trek workflows run finance
```

`trek workflows run` is an override for that command. A `SKILL.md` file is not a workflow. Added workflows live in `.trek/domains/`.

## Models

The hierarchy is `api` (default), `local`, or `hybrid`. **Layering** is independent of mode. Factory default is `single`: one chat model on Workhorse. `/hierarchy auto` or `trek models set-layering auto --catalog <file>` maps Tooling, Workhorse, Planning, and Frontier from that catalog. `/hierarchy single` clears extra roles. Climb is Workhorse ⇄ Planning ⇄ Frontier. Decision routes Scripts or Workhorse. Tooling is a delegate runner (search, logs, fetch), not a rung. `/thinking briefly|deep|off` pins think length. Per-role `source` (`api` / `local` / `lmstudio`) wins over `hierarchy.mode`. Notes: [packages/coding-agent/docs/hierarchy.md](packages/coding-agent/docs/hierarchy.md).

`trek models` prints the saved mode and the effective mode. `~/.trek/models.yaml` is the registry. A project `.trek/models.yaml` overrides it. Launch `trek` from the project you want the agent to edit. `--provider` and `--model` choose the chat model in `api` mode, and for the Frontier role in `hybrid`. A local role completes on `llama-server` for that GGUF. The saved API model in settings is not called and is not overwritten. Component routing is dynamic unless `routing.components` pins a role: WorldModel uses Planning, a search or log step may delegate to Tooling, and a mechanical subtask uses Workhorse. Complexity above 0.7, a second retry, or a depth-0 Intend step escalates. A low remaining budget de-escalates to Workhorse. API mode records the session model as Frontier. The role stays Workhorse.

```bash
trek models
trek models set-mode api|local|hybrid
trek models set-layering single|auto
trek models set-layering auto --catalog path/to/catalog.json
trek models set-suite mistral|mistral-pro|qwen|lfm
trek models set-role workhorse --id <id> --thinking off
trek models benchmark
trek models benchmark --layering
```

| Suite | Tooling | Workhorse | Planning |
|---|---|---|---|
| `mistral` (default) | Qwen3.5-0.8B | Ministral-3-3B-Instruct-2512 | Ministral-3-8B-Reasoning-2512 |
| `mistral-pro` | Qwen3.5-0.8B | Devstral-Small-2507 | Ministral-3-8B-Reasoning-2512 |
| `qwen` | Qwen3.5-0.8B | Qwen3.5-4B | Qwen3.5-9B |
| `lfm` | LFM2.5-350M | LFM2.5-1.2B-Instruct | LFM2.5-8B-A1B |

A normal prompt selects Workhorse. A prompt that says plan, planning, or research selects Planning. `/frontier`, or a step above the complexity threshold, selects Frontier in `hybrid` and Planning in pure `local`. Embedding and reranker rows are registered and are not started. File embeddings use MiniLM in `local` / `hybrid`. Workhorse remains the name of that role. A later Decision model such as Jev can fill the same slot when a step only needs cheap structured JSON.

### Pure API

No `llama-server` process, no Hugging Face token, and no MiniLM/ONNX load. A second Terminal can run `trek` at the same time.

```bash
trek models set-mode api
cd /path/to/your/project
trek --provider xai --model grok-4.20-0309-reasoning
```

Omit `--provider` and `--model` to keep the saved session model. The suite name is stored and unused while the effective mode is `api`.

### Pure local

`local` stays local only when the process has none of `XAI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, or `GOOGLE_API_KEY`. The first of those that is set promotes `local` to `hybrid`. A key saved in `~/.trek/agent/auth.json` does not promote. Do not source `.env` in this shell if that file contains a Frontier key.

```bash
trek models set-mode local
trek models set-suite lfm
trek models
```

`effective: local` is the check. A normal reply then comes from the Workhorse GGUF. Grok and the other Frontier APIs are not called. The local suite is told to build in the current folder with the tools, not to paste a tutorial. A request to build, run, or open something requires a tool call until a file has been written and a command has been run. Each local completion stops after 120 seconds or 4,096 tokens. A Planning prompt uses the Planning GGUF and fails if that file is absent, instead of falling back to the API. Then install a llama.cpp build that can load the suite and the Q4_K_M weights that fit the budget:

```bash
./scripts/bootstrap-llama.sh lfm
set -a && source ~/.trek/llama-live.env && set +a
unset XAI_API_KEY OPENAI_API_KEY ANTHROPIC_API_KEY GEMINI_API_KEY GOOGLE_API_KEY TREK_NO_LOCAL_LLM PI_NO_LOCAL_LLM
cd /path/to/your/project
trek
```

`~/.trek/llama-live.env` sets `TREK_LLAMA_SERVER`, `TREK_MODELS_DIR`, and `TREK_LLAMA_CTX`. It contains no secrets. `llama-server` logs append to `~/.trek/logs/llama-server.log` (`TREK_LLAMA_LOG` overrides that path) and are not written on the prompt line. When the session ends, including `trek --print`, those servers are stopped so the process can exit. `HF_TOKEN` belongs in `.env` (see `.env.example`) and is used only by the bootstrap download. The default weight budget is 4 GiB (`TREK_LLAMA_MAX_BYTES`). Planning weights above that budget are not downloaded, so a Planning prompt will not start `llama-server` until that file is present. Pass one or more suite names to `bootstrap-llama.sh` (`mistral`, `mistral-pro`, `qwen`, `lfm`). With no arguments it prepares all four.

### Hybrid

Frontier is an optional consult for `/frontier` and for heavier steps, and that layer uses the session API model unless `source` says otherwise. Unbound Frontier aliases Planning with deep thinking. Local Tooling, Workhorse, and Planning complete on llama.cpp when their weights exist.

```bash
trek models set-mode hybrid
trek models set-suite mistral
export XAI_API_KEY='your-key'
set -a && source ~/.trek/llama-live.env && set +a
cd /path/to/your/project
trek --provider xai
```

`set-mode local` with one of the Frontier keys above already in the environment is the same effective mode. Frontier detection order is `XAI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, then `GEMINI_API_KEY` or `GOOGLE_API_KEY`. `trek models` should print `effective: hybrid`.

Product weight download in the CLI is 0.16.0. Optional probes are `./scripts/bootstrap-llama.sh` and `./scripts/test-llama-live.sh`. `./test.sh` clears API keys and skips llama.cpp. The variable is `TREK_NO_LOCAL_LLM=1`. The script still exports the legacy `PI_NO_LOCAL_LLM=1`.

## Trace CLI

Inspect the latest session JSONL (or pass `--session` / `--session-dir`):

```bash
trek trace list
trek trace show c-0001
trek trace diff c-0001
trek trace fork c-0001
trek trace replay c-0001 --observe "patched observation"
```

`--diagnostic` / `TREK_DIAGNOSTIC=1` records traces and blocks mutating tools (write/edit/bash).

## Reproducibility

Honest best-effort: the session seed is always logged. Closed APIs may still drift.

```bash
trek config reproducibility
trek config reproducibility --mode default|strict_audit
trek config reproducibility --seed 42
trek config reproducibility --seed random
```

- **default:** log seed, temperature, and `trek:audit_step` hashes; send seed when the provider accepts it.
- **strict_audit:** refuse a provider or local model that cannot honor seed. `faux` passes. A dense local GGUF passes only with `TREK_LLAMA_NGL=0` (CPU). The default GPU path does not.
- **`TREK_SEED`:** integer or `random`. **`TREK_REPRODUCIBILITY_MODE`:** `default` or `strict_audit`. **`TREK_LLAMA_NGL=0`:** pass `-ngl 0` so llama-server stays on CPU.
- Startup warns when the active provider or local model cannot honor determinism (suppressed by `quietStartup`; still written to the debug log). `trek config reproducibility` prints the provider table and the local model table.

Dense chat models (`Qwen3.5-0.8B`, `Ministral-3-3B-Instruct-2512`, `Ministral-3-8B-Reasoning-2512`, `Devstral-Small-2507`, `Qwen3.5-4B`, `Qwen3.5-9B`, `LFM2.5-350M`, `LFM2.5-1.2B-Instruct`) are best-effort on the GPU and seed-honored on CPU at temperature 0. `LFM2.5-8B-A1B` is a mixture of experts and stays best-effort on CPU as well. Embedding and reranker ids are encoders, not chat models, and are not eligible for `strict_audit`.

## Telegram

Long-poll Bot API and drive the same `AgentSession` as the TUI (a channel, not a second agent).

```bash
trek telegram
```

Config (`~/.trek/telegram.json`):

```json
{
  "token": "<bot-token>",
  "allowed_user_ids": [123456789],
  "allowed_chat_ids": [-1001234567890],
  "bot_username": "trekbot"
}
```

Token may also come from `TREK_TELEGRAM_BOT_TOKEN`. Startup refuses an empty allowlist.

- **DMs:** one isolated session per chat (`/start` `/help` `/new` `/status` `/stop` `/confirm`).
- **Groups:** reply only on `/command` or `@bot` mention; per-chat (and forum topic) session. Unlisted senders never run tools.
- **Safety:** `/stop` HALTs at the next tool boundary; gated/destructive ops need `/confirm` in that session. Full traces are omitted in groups (use a DM or `trek trace show`).
- **Media:** photos/documents stage under `cwd/.trek/telegram/inbox/` and attach as image/file context. Stickers and voice get a short unsupported ack. Long replies split or send as a file.

## Pi Coding Agent plugins

Trek keeps Pi’s extension ecosystem. Existing Pi plugins and packages work without rewrites.

- **npm/git packages** — install with Trek’s package manager (not plain `npm install`):

  ```bash
  trek install npm:pi-agent-extensions
  trek list
  trek remove npm:pi-agent-extensions
  ```

- **Single-file extensions** — `trek -e ./my-extension.ts` or drop files in `~/.trek/agent/extensions/`.
- **Pi manifests** — `package.json` `"pi": { "extensions": [...] }` is honored (same as `"trek"`).
- **Pi imports** — `@earendil-works/pi-*` and `@mariozechner/pi-*` resolve to Trek packages via virtual module aliases.

See [UPSTREAM.md](./UPSTREAM.md) and [packages/coding-agent/docs/packages.md](./packages/coding-agent/docs/packages.md) for details.

## Upstream

See [UPSTREAM.md](./UPSTREAM.md) for the pinned Pi commit and rename map.

## License

MIT — see [LICENSE](./LICENSE).
