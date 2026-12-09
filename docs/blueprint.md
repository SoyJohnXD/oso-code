# oso-code — Blueprint

The design of the oso-code harness as it stands. [README.md](../README.md) is the authority for the runtime hosts, the install path per host and the runtime discipline; this file stays at the design level.

## What it is

oso-code is a Claude Code plugin and an OpenCode host integration in one monorepo. The TypeScript core under `core/src/` is bundled into the generated files that are committed to the tree, rebuilt with `npm run build` and proven against their sources by `npm run check`. Release `0.27.0` extracted Codex into the separate `oso-code-codex` fork, so this repository ships two runtime hosts: Claude Code and OpenCode.

## Plan state

Engram holds semantic recall: the frozen decision ledger, plan state and each change's `oso/index` row. Per-machine runtime state lives under `~/.local/state/oso-code`. No plan or state file is written inside a project repository.

## Enforcement

Native plan mode plus state gates. The commit gate, the edit gate and the production boundary read the recorded state and deny what the state does not allow. Hooks enforce mechanical discipline and never judge plan content. The mechanism is the Runtime discipline section of [README.md](../README.md); its source is `core/src/gates/` and `core/src/hosts/`.

## Modes

- **`/plan`** (`plugin/skills/plan/SKILL.md`) — substantial changes. Phases run inside native Plan Mode: a resume check, intent, surface mapping, decision rounds into a frozen ledger, and slicing. Surface mapping sizes its exploration to the terrain: no explorer only with a prior code map, one for a known area, two or three for several uncertain areas, locating on the light or default tier and judging absence or design on strong. On a front-surface change the mock follows the intent, is approved once with a CONTRACT or DIRECTION fidelity mark the conformance judge reads, and only approved elements enter the ledger; the operator's viewports live in preferences. Each slice declares its risk, every slice runs in an adaptive wave whose width the dependency graph and planned-file overlap set (see [Waves](#waves)), and the operator settles the NORMAL or AUTO disposition. A Repaso-headed approval document is the single gate; execution then delegates each slice to an apply → verify loop against a zero-warnings bar. The model tiers are light, default and strong (haiku, sonnet, opus on Claude Code): the applier is routed by its slice's risk, the verifier is never below it, judges stay strong, and every applier launch is registered so `oso-state report` shows first-fail and rounds per applier model within each risk band. The wave gate is the main judge: a low-risk slice closes on its recorded re-check of its own Verify commands, a high-risk slice keeps a fresh verifier on the strong tier, and the wave closes only after the scripted gate passes and an integration verifier, on the highest tier any applier of the wave used, reads every member's diff and may promote a slice to high risk (`verify_depth=slice` restores a verifier per slice). Verifications run in parallel only where a per-worktree isolation recipe is declared. The orchestrator writes or delegates by its own context, never by a fixed threshold. A fix round continues the same applier, and round 2 goes fresh one tier up; `oso-state` refuses a fifth fix launch unless the slice is escalated, and two `blocked` reports in a row escalate it. A finding the verifier tagged with a `recheck:` command is closed by the orchestrator running that command, and any other re-verification is a delta verifier carrying the previous findings. The wave gate is the orchestrator's scripted bar plus every slice's regression check, recorded with `oso-state gate`; a fresh verifier gate runs only for a wave holding a high-risk slice, and a front-surface wave adds a visual gate over states and viewports. `oso-state integrate` removes a wave's worktree members on a clean merge; orphan worktree cleanup is offered, never automatic. Close runs debt-sweep, the optional Impeccable design-audit loop on a front change, and an offered security pass before the operator's own push and PR — or, under AUTO, the run's own finish.
- **`/quick`** (`plugin/skills/quick/SKILL.md`) — fast iteration for small, easily verifiable changes: a one-exchange micro-intent, rapid inline iteration with visible results, and a closing quality pass.
- **`/debug`** (`plugin/skills/debug/SKILL.md`) — reproduce-first triage for something that broke: reproduce, localize and reduce, a frozen diagnosis naming its regression test, a delegated fix through the same apply → verify loop, then quality-pass at close.
- **`/roadmap`** (`plugin/skills/roadmap/SKILL.md`) — a queue of `/plan` changes decided once: the children and their order, a declared autonomy policy, one approval over the whole queue, then a chain that runs each child to CLOSED or SET ASIDE and returns to the operator only at its own presence phase.

Judge skills — `debt-sweep`, `quality-pass`, `security-pass`, `doubt-pass`, `triage` — are invoked by the four modes above rather than by the operator directly; each has its own `plugin/skills/<skill>/SKILL.md`.

## Waves

Every `/plan` slice runs in a wave, even a slice that stands alone. A wave is a set of slices with no dependency edge between any two, cut from the dependency graph and planned-file overlap; it starts once the wave before it has integrated, and two waves are never in flight at once.

- **Placement.** A member runs in the shared main checkout by default, beside its siblings, writing only its planned files. It gets a worktree only when its planned files overlap another member's real source files, when it touches `package.json` or a lockfile, or when the bar needs exclusive resources the isolation recipe cannot give side by side. Generated outputs never count as overlap. Each worktree takes its own dependency install, which is why the shared checkout is the default.
- **Who writes.** The orchestrator writes the highest-risk slice itself, from WAVE START in the main checkout, and launches every other applier without ending its turn. It waits only with no work of its own and no unread report, and each report is read and recorded before anything moves.
- **Recording.** `oso-state wave start` records each member's risk, place and planned files, and refuses two main members that share a planned source file or a main member that plans `package.json` or a lockfile. `oso-state wave files` widens a main member's planned files when no other member collides with the file; otherwise the member moves to a worktree. Every applier launch is registered with `oso-state applier-launch <slice> <model> <effort> <risk> <route> [<child>]`, where the route is `inline`, `fresh` or `continued`, and each report read is recorded with `oso-state applier-done <slice> <child> <done|blocked|empty>`. `oso-state report` lists launches by route and the pending ones.
- **Fix rounds.** Round 1 continues the same applier: on Claude Code through `SendMessage` to its agent id, on OpenCode through the `session` of `oso_wave`. A continuation that fails to start goes fresh with the reason. Round 2 goes fresh one tier up.
- **Commits.** The commit gates bind by membership. A worktree member commits from its own branch; a main member stages only its planned files and never a generated output. One green window is open at a time, and it admits only the slice it opened for.
- **Integrate.** `oso-state integrate <change> <wave>` runs at every wave close, even with zero worktree members. It merges each worktree member's branch in turn, removes that member's worktree and branch on a clean merge, and, given the wave's `--generated`, `--regenerate` and `--check` together, regenerates the declared generated outputs and commits them. Exit 0 means the wave is in. Exit 2 is a merge conflict that the orchestrator resolves in the main checkout before it re-runs the verb. Exit 3 is a failed hook, overwrite or index lock, retried once. Exit 1 means the wave record does not match git, and the orchestrator reconciles from git before it re-runs.
- **Integration gate.** The orchestrator runs the project's full bar and every slice's regression check by script and records the result with `oso-state gate`; the next wave cannot start without that wave's `gate <wave> pass`. Under `verify_depth=wave` an integration verifier then judges every member's diff and failing check before the wave can close. A red integration returns the whole wave as a unit, and its fix enters as a new slice rather than a continuation.
- **Narrowing.** A wave narrows only for a recorded cause: two waves in a row with a merge conflict, an integration gate red twice, or a dependency chain (`wave start --narrowed <conflict-twice|gate-red-twice|chain>`). A clean integration restores the width.
- **Knobs.** The model profile's `concurrency_cap` (default 4), `inline_high`, `continue_fixes` and `verify_depth` (default `wave`) roll back the wave width, inline high-risk work, continued fix rounds and the wave judge. `oso-state` refuses a wave or launch that breaks one, and the wave record carries the knobs, so an eval drop can be attributed by switching each one off.
- **Escalation.** Routine worktree blockers are the orchestrator's to handle without forcing: a failed install is retried once and then the member moves to the main checkout when its files allow it, a stale branch or worktree of the same name is removed only when it holds no unintegrated work, and an orphan `index.lock` or prunable worktree is cleaned. The operator is asked only when a resolution must pick between two ledger decisions, when a gate stays red, or when a member cannot be placed on either side of a planned-file collision.

## Tool policy

| Tool / convention | When | Never |
|---|---|---|
| fallow | Debt-sweep only, loaded by the debt-sweep subagent | Planning, slice verify, main context |
| context7 | The `oso-applier` (never guess a signature) and the `/plan` decision rounds and `/quick` iterate steps verify library-dependent decisions against current docs | Restating docs the code already makes obvious |
| engram | Frozen decision ledger (one save), plan state (one upserted topic key), the `oso/index` recall row per change (`status: executing` then `status: done`), a roadmap's own `oso/{roadmap}/ledger` topic and its `oso/index` row at `status: roadmap`, session summary and discovered conventions, all under rich titles (`{topic key} — {human description}`) | Explorations, intermediate phase artifacts, verbose progress |
| oso/preferences | One record per project at engram's default scope: the first plan asks its two behavior fields in `/plan` step 0, the first AUTO or roadmap arming asks its three ceiling fields (staging route, production route, PR base branch) and mirrors the production answer into `deploy-deny/<digest>.patterns` for the production-boundary gate; every read after that is silent and natural-language changes update it via `mem_update` | Claiming per-machine reach for it, asking it in `/quick`, re-asking once the record exists |
| impeccable | Front surfaces only (trigger in `plugin/skills/_shared/front-surface.md`): design docs as applier conventions, the pinned design detector in the verify bar, Impeccable's optional `audit` at close on `/plan` and `/quick`, with findings routed through `oso-applier` | Non-front changes, `/debug` init/document/audit, skipping the design bar silently when the plugin is absent, ending the loop without naming the residual it leaves |

## Context budget

What a session loads before the first prompt is three buckets, and behavior lives in on-demand skills:

| Bucket | Source | Budget (tokens) | Now |
|---|---|---|---|
| Global guidance | `bootstrap/claude-global.md`, `bootstrap/opencode-global.md` | 2000 per host | 615 Claude, 732 OpenCode |
| Output style | `plugin/output-styles/oso.md` (Claude) | 1600 | 1431 |
| Skill and agent descriptions | `name` and `description` frontmatter of `plugin/skills/*`, `plugin/agents/*` (Claude) and `opencode/skills/*`, `opencode/agents/*` (OpenCode) | 1200 Claude, 1300 OpenCode | 1114 Claude, 1238 OpenCode |

Tokens are an estimate, bytes divided by 4 and rounded up. SessionStart hook output is conditional, so it is excluded. Every skill description is counted, including those marked `disable-model-invocation`, so the descriptions row is an upper bound. `npm test` enforces the budgets through `core/test/structure/always-loaded-budget.test.ts`; raising one needs the reason written in the commit message.

## Bootstrap responsibilities

1. Prerequisites per OS (Linux, macOS, Windows). On Windows Git Bash is a permanent runtime dependency, not only an install vehicle: git runs the `pre-commit` hook through a shell. `install.ps1` runs a fail-closed preflight over the whole set before it delegates.
2. MCP wiring verified for engram, context7 and fallow, each against the artifact that actually starts it. The Impeccable plugin installs by default; `--no-impeccable` opts out.
3. Legacy cleanup: remove gentle-ai configs, hooks, skills and CLAUDE.md blocks.

## Skill authoring

A skill's flow is authored once, in `plugin/skills/<skill>/SKILL.md`, and rendered into the OpenCode wrappers from there by `npm run build`.

Whether the `/plan` flow still works is measured by the task evals; see [evals/README.md](../evals/README.md).

## Changing this design

A change to this design is a decision in the change's own plan ledger (engram) and an edit to this file in the same change. History lives in git.
