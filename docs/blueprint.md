# oso-code — Blueprint

The design of the oso-code harness as it stands. [README.md](../README.md) is the authority for the runtime hosts, the install path per host and the runtime discipline; this file stays at the design level.

## What it is

oso-code is a Claude Code plugin and an OpenCode host integration in one monorepo. The TypeScript core under `core/src/` is bundled into the generated files that are committed to the tree, rebuilt with `npm run build` and proven against their sources by `npm run check`. Release `0.27.0` extracted Codex into the separate `oso-code-codex` fork, so this repository ships two runtime hosts: Claude Code and OpenCode.

## Plan state

Engram holds semantic recall: the frozen decision ledger, plan state and each change's `oso/index` row. Per-machine runtime state lives under `~/.local/state/oso-code`. No plan or state file is written inside a project repository.

## Enforcement

Native plan mode plus state gates. The commit gate, the edit gate and the production boundary read the recorded state and deny what the state does not allow. Hooks enforce mechanical discipline and never judge plan content. The mechanism is the Runtime discipline section of [README.md](../README.md); its source is `core/src/gates/` and `core/src/hosts/`.

## Modes

- **`/plan`** (`plugin/skills/plan/SKILL.md`) — substantial changes. It resumes a held plan (checking the approved digest against the published file), settles intent and size, analyses the impact from cited repository evidence, and runs decision rounds where only what the operator owns is asked: an answer counts as the repository's only when a cited line states it, and what the operator leaves unanswered is listed apart as decided without their answer, with its consequence. Diagrams follow for a non-trivial design, then vertical slices with `Goal`, `Files`, `Verify` (with a failing check), `Depends-on`, `Risk` and, for a change across repositories, `Repo`. Before the plan is presented `oso-state ready` proves each touched repository is clean and wired to oso's git hook. A Repaso-headed approval document is the single gate. Execution is thin: the orchestrator builds each slice itself in `Depends-on` order, delegating only separable parts, and `oso-state verify` runs the slice's approved Verify commands and records a receipt bound to the files; the commit gate admits a plain `git commit` (or `git -C <repository> commit`) only under that receipt, and a file outside the plan is warned and reported, never blocked. A front-surface slice carries its visual review in its own Verify. Close runs the full bar per repository, then a fresh debt-sweep judge per repository whose conformance axis reads the other repositories read-only; under AUTO an open blocker, structural finding or conformance gap parks the run and no PR opens. Parallel work is the host model's own, on request; oso has no waves.
- **`/roadmap`** (`plugin/skills/roadmap/SKILL.md`) — a queue of `/plan` changes decided once: the children and their order, a declared autonomy policy, one approval over the whole queue, then a chain that runs each child to CLOSED or SET ASIDE and returns to the operator only at its own presence phase.

The **`fix`** skill (`plugin/skills/fix/SKILL.md`) is no mode: it arms no state. It handles a small change or a bug outside `/plan`: it restates the goal, reproduces a bug and writes a regression check that fails before the fix, runs the project's checks at zero warnings, and offers the debt-sweep review before a commit (against no base) or a push (against the upstream's merge base), one review per repository, judged again only when the operator asks. The installed global rules make the same offer for any change made without `/plan`; the operator decides.

Judge skills — `debt-sweep`, `security-pass`, `doubt-pass` — are invoked by the modes and the fix skill rather than by the operator directly; each has its own `plugin/skills/<skill>/SKILL.md`.

## Thin execution

- **One state per worktree.** State is keyed by each worktree's own git directory, so the linked worktrees of one repository run separate plans in parallel; the production deny patterns and the model profile stay the repository's, keyed by its git common directory. A state written before this keying and still unclaimed keeps governing the linked worktree that names it. A plan across repositories is published, with one digest, into every repository it touches, each recording the planning root its slices' `Repo` resolves against; verify, commit and the scope warning hold a slice to its own repository. The edit gate judges every file an edit or a patch touches by its own repository's state, and the commit gate judges every git call in a command line by its own destination (`-C`, `--git-dir`, `--work-tree`, and a `cd`, `pushd` or `env -C` earlier in the line, followed like `-C`, and judged in every repository it may land in when that change may not run, when a shell started by `env -C` runs the commit, or when the change goes through a `CDPATH` lookup); a destination that is no git repository is refused under thin execution. Session end parks every state the session armed out of every other session's sight, and the same session, resumed under its id, gets them back at its start; a live unattended run keeps them all in place so it resumes across its repositories. `oso-state restore-plan <digest>` restores a granted approval, amendments included, in a new session.
- **A parent folder.** A session opened in a folder that holds several repositories and is no repository itself is never armed: every `oso-state` call names its repository with `--repo <path>`, the folder refuses arming writes and the plan verbs, and every slice names its `Repo`, a relative path inside the folder. The gates read every state the session holds across the folder's repositories and judge by the strictest. `plugin/skills/_shared/parent-folder.md` is the rule the skills read.
- **One identity per session, on both hosts.** On Claude Code it is the host's session id. On OpenCode, `OSO_AGENT` is derived from the calling session's directory, for the gates, the approval tool and every shell that session launches, whatever directory the shell runs in. On OpenCode one `oso_plan_approve` grant publishes the plan into every repository a slice names.
- **Receipts.** `oso-state verify` reads the operational plan, so a slice amended through the amendment lane verifies against its newest text, and refuses when that plan no longer hashes to the digest its last approval or amendment recorded. A receipt binds the slice to the files as they are; an edit after it needs a fresh verify before the commit. The commit is a plain `git commit` with no option before the verb but `-C`, never `--no-verify`, and oso's pre-commit hook re-checks the receipt in git itself.
- **Progress that survives a session.** `oso-state close-slice` records `S<n>@<commit>` in `closed_slices`, and arming records `started_slices`; arming refuses a closed slice or a closed commit that left HEAD's history, and a started slice's text changes only after `oso-state reopen-slice`, which invalidates its receipts. Receipts carry the plan revision they were taken under. Engram holds the plan and the ledger, never each slice.
- **Taking a plan over.** `oso-state adopt` takes a plan its session ended, with `--owner-gone` one whose session the operator confirms is gone; the displaced session may no longer write, edit or commit, and nothing recommends `clear`. `resume` of a live run needs `--owner-gone` unless its owner ended, and `clear` of another session's state needs `--force`. On OpenCode a plan records the approving `host_session`, and only it and its child sessions act on that plan. No inactivity threshold decides any of it.
- **Checkpoint and hold.** At the end of each turn the owning session records the working tree and the index. A resume, an adoption or a taken-over run whose code differs sets `resume_hold`: verify, commit and close-slice refuse until `oso-state accept-changes`, and AUTO parks. `verify` also refuses a staged index and prints every path changed against HEAD for review before the commit. Edits during an ordinary pause of a live session are caught only by that review.
- **Amendments as a delta.** `oso-state plan-delta <file>` prints the difference against the approved plan and holds that file's digest as the single candidate; only that exact document publishes, until `oso-state cancel-delta`. The native approval control is never replaced, and Claude Code's `ExitPlanMode` is not bound to a hook.
- **Decided rows.** A plan may carry what the operator arrived with already decided, as a table of its own outside the slices: `| Id | Decided | Destination |`, ids `R1`, `R2`…, each sent to its slices, to `all` (the whole change), to `later: <where>` or to `dropped: "<the operator's words>"`. The operator corrects the list in the first message and reads it again with its destinations at approval (`plugin/skills/_shared/decided-input.md`, read only when something arrives decided). `oso-state check-plan <file>` reads it without writing, before the approval, and prints the rows per destination. Publishing, presenting, amending, computing a delta and publishing a roadmap's child repeat the check and refuse by name a row without a destination, sent to a slice the plan lacks, repeated, skipped in the numbering, or present in the held plan and gone from the new one. An amendment may carry rows alone, and the last one written for an id wins. `oso-state report` lists each row with the state of its slices, read in each slice's own repository, and the final reviewer runs it itself: every row is an obligation, a deferred or dropped one is never a finding, and conformance is never skipped while there are rows. A child is not compared with the plan it follows. The prose, not the code, asks that a row sent to `all` be stated in the check of at least one slice. The code cannot see a last row the first version never had; the count and the operator's second reading cover it. A plan without the table behaves as if none of this existed.
- **Roadmaps.** One approval covers the queue; each child publishes its own plan under it with `oso-state child-plan <sha256>` (`--from <planning repository>` in another repository), which arms the plan state and binds the child's receipts and findings to its own digest. Each child cuts its branch from the per-repository safe ref the last closed child left, so a set-aside child's commits never reach a later PR, and a child that depends on a set-aside one is set aside.
- **Delegation and models.** The orchestrator writes what needs its context and delegates separable work to `oso-applier` on the tier the profile routes; exploration runs on the read-only `oso-explorer`. On Claude Code only, while a flow is armed, every main-thread `Agent` or `Task` launch names its model, and an Opus-class model or a fork needs a justification first (an open applier registration on that model or a one-use `oso-state strong-launch <model> <reason>`). OpenCode has no launch gate; its tiers come from the installed agents' pinned models. `oso-state report` records usage by model and role.
- **Knobs.** The profile's `inline_high` and `continue_fixes` (both default `on`) roll back inline high-risk work and continued fix rounds; `oso-state applier-launch` refuses a launch that breaks one.

## Tool policy

| Tool / convention | When | Never |
|---|---|---|
| fallow | Debt-sweep only, loaded by the debt-sweep subagent | Planning, slice verify, main context |
| context7 | The `oso-applier` (never guess a signature) and the `/plan` decision rounds verify library-dependent decisions against current docs | Restating docs the code already makes obvious |
| engram | Frozen decision ledger (one save), plan state (one upserted topic key), the `oso/index` recall row per change (`status: executing` then `status: done`), a roadmap's own `oso/{roadmap}/ledger` topic and its `oso/index` row at `status: roadmap`, session summary and discovered conventions, all under rich titles (`{topic key} — {human description}`) | Explorations, intermediate phase artifacts, verbose progress |
| oso/preferences | One record per project at engram's default scope: the first plan asks its two behavior fields in `/plan` step 0, the first AUTO or roadmap arming asks its three ceiling fields (staging route, production route, PR base branch) and mirrors the production answer into `deploy-deny/<digest>.patterns` for the production-boundary gate; every read after that is silent and natural-language changes update it via `mem_update` | Claiming per-machine reach for it, asking it in the fix skill, re-asking once the record exists |
| impeccable | Front surfaces only (trigger in `plugin/skills/_shared/front-surface.md`): design docs as applier conventions, the pinned design detector in the verify bar, Impeccable's optional `audit` at close on `/plan`, with findings routed through `oso-applier` | Non-front changes, skipping the design bar silently when the plugin is absent, ending the loop without naming the residual it leaves |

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
