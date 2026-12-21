# Plan mode — Claude Code

## The delivery contract — anti-swallow

The Claude Code TUI drops assistant text that precedes a tool call in the same turn, so operator-facing content — intent, surface map, findings, reconciliations, recommendations — ends the turn as plain chat text, where the operator replies, and the tool call comes in a later turn. The one exception is stated whole in `${CLAUDE_SKILL_DIR}/../_shared/references/claude.md`'s **The unattended run** section.

## Question rounds

The tool is `AskUserQuestion`, one decision per call; each option is one or two lines.

## The mock

The mock is an Artifact.

## The approval gate

`ExitPlanMode` is the single approval gate, and the approval document §6 builds is its `plan` argument — repaso first, full detail after. First run `oso-state check-plan <plan file>` and fix what it refuses. The operator's approval there starts execution; on approval, exit Plan Mode.

## Publishing the plan

From the repository the plan file sits in: `oso-state capture-plan <sha256 of that file> < <that file>`, then `oso-state approve-plan <the same sha256>`. In every other repository the plan touches: the same, the capture adding `--root <planning repository>`.

## The amendment lane

The lanes of `SHARED/amendments.md` all end in `ExitPlanMode`. A bounded change is written to a file first: `oso-state plan-delta <file>` prints the difference and records that file's digest as the one pending candidate, the difference alone is the `plan` argument, and on approval exactly that file is published as the flow's §6 states; any other document is refused until `oso-state cancel-delta` drops the candidate. A substantial rethink presents the whole document. Claude Code does not bind `ExitPlanMode` to a hook, so the single candidate is what keeps the approved bytes honest.

A child of the ROADMAP mode's chain never reaches this gate: `${CLAUDE_SKILL_DIR}/../roadmap/references/claude.md` states what stands in its place.

## The explorer

§2's explorers are `oso-code:oso-explorer` on `model: sonnet` (`haiku` for a point lookup, `opus` only after a recorded `strong-launch`).

## Shared-file paths

The flow's `_shared/<file>.md` is `${CLAUDE_SKILL_DIR}/../_shared/<file>.md` here, resolved to an absolute path wherever an applier payload carries it.

## The state command

Every `oso-state <verb> …` the flow names runs as:

`"${OSO_STATE_BIN:-oso-state}" --session "${CLAUDE_CODE_SESSION_ID}" <verb> …`

The state is the worktree's; the session id is audit metadata, yet a write without it does not run.

## The runtime gates, and the two layers of the commit rail

The commit and edits gates are this plugin's own hooks, armed on `CLAUDE_CODE_SESSION_ID`, which no operator terminal carries. The commit rail has two layers: the git `pre-commit` hook and the `PreToolUse` matcher.

## What the unattended marker arms on this host

Three gates in `dist/gate.js`, dispatched by `hooks/hooks.json`, read the `auto` marker the AUTO disposition writes; the marker is the flow's to write, never a gate's:

- the autocontinue gate — the `Stop` net, bound in the shared host file's **The unattended run** section.
- the reanchor gate — `SessionStart`, on `source=compact` or `resume` with this session's marker running or a slice armed, and on `startup` only under a live AUTO: points the fresh context at `oso-state show`, the position the flow's **Compaction** paragraph lists, and the `NEXT:` line, or names another session's live AUTO with its two routes.
- the production-deploy gate — a `PreToolUse` rail armed while the marker is running, denying a production deploy and a push off the run's own branch.

State gone under a live-AUTO marker denies production deploys and commits until re-armed; edits stay free.

## Naming and invoking the harness's own skills

The fix skill is `oso-code:fix`, which the operator or the model invokes. The doubt-pass, debt-sweep and security-pass judges are `oso-code:doubt-pass`, `oso-code:debt-sweep` and `oso-code:security-pass`, reached with the Skill tool; each one's frontmatter forks it.

The `oso-applier` delegate is an agent, reached with the Agent tool, each launch carrying its own `model` parameter.

## The shared host file

`${CLAUDE_SKILL_DIR}/../_shared/references/claude.md` is read ALWAYS by this flow, **The model a launch carries** among its bindings.
