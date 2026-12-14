# Plan mode — Claude Code

## The delivery contract — anti-swallow

The Claude Code TUI drops assistant text that precedes a tool call in the same turn, so operator-facing content — intent, surface map, findings, reconciliations, recommendations — ends the turn as plain chat text, where the operator replies, and the tool call comes in a later turn. The one exception is stated whole in `${CLAUDE_SKILL_DIR}/../_shared/references/claude.md`'s **The unattended run** section.

## Question rounds

The tool is `AskUserQuestion`, at most 4 questions a round. A question carries only a genuine enumerable decision, each option one or two lines, never its context.

## The mock

The mock is an Artifact.

## The approval gate

`ExitPlanMode` is the single approval gate, and the plan document §5 builds is its `plan` argument — repaso first, full detail after. The operator's approval there starts execution; on approval, exit Plan Mode.

A child of the ROADMAP mode's chain never reaches this gate: `${CLAUDE_SKILL_DIR}/../roadmap/references/claude.md` states what stands in its place.

## The explorer

§2 step 1's explorers and §6 step 3's diagnosis agent are `oso-code:oso-explorer` on `model: sonnet` (`haiku` for a point lookup, `opus` only after a recorded `strong-launch`).

## Shared-file paths

The flow's `_shared/<file>.md` is `${CLAUDE_SKILL_DIR}/../_shared/<file>.md` here, resolved to an absolute path wherever an applier or verifier payload carries it.

## The state command

Every `oso-state <verb> …` the flow names runs as:

`"${OSO_STATE_BIN:-oso-state}" --session "${CLAUDE_CODE_SESSION_ID}" <verb> …`

The state is the repository's; the session id is audit metadata, yet a write without it does not run.

## The runtime gates, and the two layers of the commit rail

The commit and edits gates are this plugin's own hooks, armed on `CLAUDE_CODE_SESSION_ID`, which no operator terminal carries. The commit rail has two layers: the git `pre-commit` hook and the `PreToolUse` matcher. The `SessionEnd` teardown reads `repo_path`, armed by the wave loop, to run `git worktree remove`/`prune` in that repo.

## What the unattended marker arms on this host

Three gates in `dist/gate.js`, dispatched by `hooks/hooks.json`, read the `auto` marker the AUTO disposition writes; the marker is the flow's to write, never a gate's:

- the autocontinue gate — the `Stop` net, bound in the shared host file's **The unattended run** section.
- the reanchor gate — `SessionStart`, on `source=compact` or `resume` with this session's marker running or a slice armed, and on `startup` only under a live AUTO: points the fresh context at `oso-state show`, the position `_shared/waves.md`'s **Compaction** lists, and the `NEXT:` line, or names another session's live AUTO with its two routes.
- the production-deploy gate — a `PreToolUse` rail armed while the marker is running, denying a production deploy and a push off the run's own branch.

State gone under a live-AUTO marker denies production deploys and commits until re-armed; edits stay free.

## The worktree root

`<worktree root>` is `~/.local/state/oso-code/worktrees/<sanitized session>` — `${CLAUDE_CODE_SESSION_ID}` with everything outside `a-zA-Z0-9-` stripped, as the hooks do.

## Naming and invoking the harness's own skills

The QUICK and DEBUG modes are `oso-code:quick` and `oso-code:debug`, invoked by the operator, never the model. The doubt-pass, debt-sweep, triage and security-pass judges are `oso-code:doubt-pass`, `oso-code:debt-sweep`, `oso-code:triage` and `oso-code:security-pass`, reached with the Skill tool; each one's frontmatter forks it.

The delegates `oso-applier` and `oso-verifier` are agents, reached with the Agent tool, each launch carrying its own `model` parameter.

## The shared host file

`${CLAUDE_SKILL_DIR}/../_shared/references/claude.md` is read ALWAYS by this flow, **The model a launch carries** among its bindings.
