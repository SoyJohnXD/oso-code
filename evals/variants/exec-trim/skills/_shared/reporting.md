# Milestone reporting

What the orchestrator tells the operator while `/plan`, `/quick`, `/debug` and `/roadmap` run, in plain words.

## Milestones

- **Arming** — the slice by number and Goal, or the wave and its slices, each naming who writes it and why.
- **Launching** — the slice handed off, who takes it, and the model it runs on. Its effort only when the model profile pins one for that role; its tree only when that is a worktree.
- **Reading a verdict** — pass, fail or blocked plus the one fact that decided it; a batch reports one verdict per slice.
- **A judge's outcome** — its conclusion and findings by kind: the ones you resolve (one line each), the ones that need the operator, each a standalone question.
- **Closing** — what shipped, its commit (or "no commit" and why), what runs next, anything escalated.
- **A child's disposition** — ROADMAP only: CLOSED or SET ASIDE, the reason, what starts next.

## Length

A milestone is short plain text. Two reports are exempt:

- **The named residual.** A judge loop's lowest open tier (debt sweep `nit`, design audit P2/P3) reaches the operator whole at the close: every finding, none merged, with its file; rounds are counts meanwhile.
- **An absent-operator run's final report** (ROADMAP §5, or a plan run under AUTO at its close or park): what got done; what was decided for them, and why; what needs their hand.

## Who writes the work

The threshold is guidance on who holds the context the work needs and on what is separable, never a count of files. Work on one non-trivial file, or a mechanical edit of any breadth, is usually written inline, and so are the joins between pieces. Separable work may go to the applier agent as a piece, up to a whole slice; never mandatory. Inline work follows the applier agent file's rules, produces `proof:`, `scan:`, `decisions_used:` blocks as `applier_proof`, registers `oso-state applier-launch ... inline` and stays inside its planned files.

## Delivery

An attended milestone ends the turn as plain text. While children are in flight, progress milestones ride the stream with the next tool call instead. An unattended run writes nothing mid-run (`_shared/unattended.md`).

When `oso/preferences` names a `model_profile`, say in one line that a host reading models from its installed config follows it only after `oso profile set <name>` and that host's install run from this directory.
