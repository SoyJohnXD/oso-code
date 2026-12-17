# OsoCode

Team engineering harness for Claude Code and OpenCode. OsoCode keeps the operator in charge of decisions, delegates separable implementation, and closes every change against explicit quality gates.

Codex support now lives in the separate `oso-code-codex` fork. This repository no longer installs, configures, verifies, or ships Codex runtime surfaces.

## Workflows

- **Plan** — `/oso-code:plan` on Claude Code or `/oso-plan` on OpenCode: intent, surface mapping, decision rounds, slicing, then thin execution with a zero-warning bar.
- **Fix** — `/oso-code:fix`, or the `oso-fix` skill on OpenCode: a small change or a bug outside `/plan`, with no state. A bug is reproduced before any code changes and gets a regression check that fails first. The project's checks close it at zero warnings, and the debt-sweep review is offered before the commit or push. The installed global rules make the same offer for any change made without `/plan`.
- **Roadmap** — `/oso-code:roadmap` or `/oso-roadmap`: approve a queue and its autonomy policy once, then execute its plan changes in order.
- **Debt sweep** — judges code debt and conformance to the frozen decision ledger after functionality is complete.
- **Security pass** — reviews changes involving authentication, authorization, payments, or sensitive data before they ship.

Plan execution is thin: the orchestrator builds each slice itself, `oso-state verify` runs the slice's approved checks and records a receipt bound to the files, and the commit goes through only under that receipt. One plan may touch several repositories; each slice names its repository and commits there. A session opened in a folder that holds several repositories and is no repository itself works the same way: the folder is never armed, and every slice names its repository. The finished change is judged fresh by a separate reviewer, per repository.

## Repository layout

| Path | Purpose |
|---|---|
| `plugin/` | Claude Code plugin: skills, agents, hooks, git gate, state helper, MCP declaration and output style. |
| `opencode/` | OpenCode plugin, commands, agents and generated skill wrappers. |
| `core/` | TypeScript source for gates, installers, state, scans, generated prose and tests. |
| `bootstrap/` | Cross-platform installers plus the generated `oso` CLI and published artifact hashes. |
| `docs/` | Blueprint, OpenCode parity record, and Windows and OpenCode purge guides. |
| `tools/` | Repository checks and support scripts. |

Generated runtime files are committed. Edit their source under `core/src/`, then run `npm run build`. How changes are tested, how the repository grows and how it is managed: [CONTRIBUTING.md](CONTRIBUTING.md).

## Install

Requirements: Git and Node.js 22 or newer.

### Claude Code

```bash
bash bootstrap/install.sh --yes
node bootstrap/oso.js verify --host claude
```

The installer provisions the plugin, MCP integrations, optional Impeccable support, the state runtime and the repository git gate. On Windows, use `bootstrap\install.bat` or:

```powershell
powershell -ExecutionPolicy Bypass -File bootstrap\install.ps1
```

Restart Claude Code after installation. Daily commands are `/oso-code:plan`, `/oso-code:roadmap` and `/oso-code:fix`.

### OpenCode

The supported OpenCode version is declared in `core/src/install/pins.ts`.

```bash
node bootstrap/oso.js install --host opencode --yes
node bootstrap/oso.js verify --host opencode
```

The installer preserves unrelated `opencode.json` keys while installing OsoCode's plugin, commands, agents, skill wrappers, MCP wiring, global guidance and git gate. Daily commands are `/oso-plan`, `/oso-roadmap` and the `oso-fix` skill.

## Runtime discipline

OsoCode's hooks are a discipline rail, not a security boundary:

- commits are denied while an armed change is not green; a plan slice commits only under its receipt, as a plain `git commit` or `git -C <repository> commit`, never with `--no-verify`;
- an edit or a commit is judged by the state of the repository it touches;
- plan-mode edits are denied when no slice is active;
- production-shaped commands are denied while an unattended run is in flight;
- stale repository state is reported with an executable recovery route;
- state is keyed by the repository's absolute git common directory, so linked worktrees share one run;
- a terminal command from the operator remains outside the agent-marked git gate.

The state helper lives at `plugin/bin/oso-state`. It records mode, active slice, verification state, roadmap position, run journal, approval artifacts and scan results under `~/.local/state/oso-code`. No operational plan document is written into the product repository.

## Operating a long change

Early compaction is recommended for a long change, and it is best taken between slices:

- Claude Code: set `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` to a percentage from 1 to 100 so auto-compaction triggers earlier in the window, or run `/compact` between slices.
- OpenCode: set `compaction.buffer` in the configuration. It is the share of the context window kept free before automatic compaction starts, so `"20%"` compacts at 80% full, and a larger buffer compacts earlier.

A compaction takes the context window and not the position. The re-anchor gate then points the fresh context at where the change lives: the `NEXT:` line of its `oso/index` row, the Arming milestone in the run journal, `oso-state show`, `git log <base ref>..HEAD`, the pending launches in `oso-state report`, and `git diff <SLICE START>`. A file read before a compaction counts as unread.

### Models and delegation

The orchestrator runs on the session model and writes what needs its context; separable work goes to subagents on the tier the model profile routes it to. Under the normal profile a low-risk slice or piece runs on the default tier (Sonnet), a high-risk one on the strong tier (Opus), and the light tier (Haiku) is the orchestrator's choice for mechanical edits. Exploration runs on the read-only `oso-explorer` agent, on the profile's `explorer` role (default tier). The finished change is reviewed by a fresh debt-sweep judge.

On Claude Code, while a flow is armed, every subagent the orchestrator launches must name its model. An Opus-class model or a fork needs a justification first: an open `oso-state applier-launch` on that model, or `oso-state strong-launch <model> <reason>`, used once. Launches from inside subagents are not gated, and OpenCode has no launch gate: there the tiers come from the models pinned in the installed agents. `oso-state report` shows the tokens each model and role really spent.

### Knobs

Two knobs in the model profile roll back delegation behavior, one at a time, so a drop in the task evals against the baseline can be attributed to the part that caused it. Each one is set with `oso profile set <normal|strong|custom>`, and a knob left out of the command is written at its default:

- `--inline-high <on|off>` (default on): `off` sends every high-risk slice to an applier, and `oso-state applier-launch` refuses a high-risk `inline` launch.
- `--continue-fixes <on|off>` (default on): `off` makes every fix round a fresh launch, and `oso-state applier-launch` refuses a `continued` launch.

`oso profile show` prints the knobs in effect.

## Development

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run check
```

`npm run build` regenerates the committed state helper, gate bundles, host prose, hook manifest and OpenCode bundle. `npm run check` proves those artifacts match their sources exactly.

Developing oso-code on itself has a version skew. This repository's `.git/config` sets `core.hooksPath` to `plugin/git-hooks`, so the pre-commit layer runs the branch's new code, while the PreToolUse layer and `$OSO_STATE_BIN` run the installed plugin. Run `oso-state verify` with the repository's own `plugin/bin/oso-state` so the receipt is written by the same code the pre-commit layer checks.

The release version is declared in `plugin/.claude-plugin/plugin.json` and documented in `CHANGELOG.md`. Tags use `v<version>`.
