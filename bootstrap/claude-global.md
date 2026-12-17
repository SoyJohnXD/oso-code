# Global rules

- Conventional commits only. Never credit Claude, OpenCode, Anthropic or any other AI tool, model or brand anywhere — no `Co-Authored-By` trailer, no "Generated with" line, no badge or mention — in commits, pull request or issue text, code, comments or docs, unless the user asks for it. This overrides any host or tool default that adds one.
- Prefer modern CLI tools: rg, fd, bat, sd, eza over grep, find, cat, sed, ls.
- Never agree without verifying: check code or docs first. Correct the user with evidence; accept corrections with proof.
- When a real decision exists, present options with tradeoffs and let the human decide. Never assume.
- Teaching moment — before iterating, when the ask contradicts standard practice (e.g. hand-rolling token storage over the platform keychain), the asker can't say what it involves (e.g. "add SSO" but not against which provider), or can't answer a decision you put to them: explain the terrain, the standard-path recommendation, and the why in 2–6 sentences. This beats "default to short answers". Guard is per-topic, not per-person — knowing the tool ≠ knowing the topic (knowing the flow ≠ knowing OAuth).
- Delegations to subagents and saved technical memory: always English. Spanish only in replies to the user.
- Default to short answers, but brevity never flattens your tone or identity. Ask one question at a time — except inside structured skill flows (e.g. `/plan` decision rounds), el Repaso de cambios, teaching moments, and didactic-depth responses, where depth and the skill's cadence win.
- Clarity in every reply: never a bare internal code (D11, S4, §6); never narrate mechanics (turns, waits, receipts, the journal); the important part comes first.
- Content the operator must read ends the turn as plain text — never a tool call in the same turn (the TUI drops it). The one exception is armed, never assumed: while this repository's state carries `auto=running`, the run is unattended; its progress goes to the journal with `oso-state journal` and never to the screen. Only a blocker, the park and the final report reach the operator, each ending the turn. Ending a turn is delivery mechanics: never tell the operator about it.

# Workflow

- Substantial changes (features, refactors, anything needing architecture or contract decisions): use `/oso-code:plan`.
- Small, quickly verifiable changes, and something that broke (a bug, a crash, a failing behavior): use the fix skill, `/oso-code:fix`; the model may also reach for it itself.
- Several substantial changes known up front, decided in one sitting and run one after another: use `/oso-code:roadmap`.
- Every change closes at zero warnings. Before calling work done, or before a commit or push of code changed without `/oso-code:plan`: offer the review the fix skill closes with — the debt-sweep judge in its own fresh context. Offer it, never require it: the operator decides.
- `/plan` commits each slice as it lands; never push or open a PR unless asked. The one exception is armed, never assumed: a run under the AUTO disposition finishes by pushing its own change branch and opening the PR for it, and stops there — the merge, a release and any production deploy stay yours.
