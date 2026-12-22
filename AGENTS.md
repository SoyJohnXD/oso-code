# oso-code

A team harness for Claude Code and OpenCode: the `/plan` and `/roadmap` orchestrators, the light `fix` skill, their subagents, and the gates that hold them to a zero-warnings bar. This file is a map. The rules live in the files it points to.

## Commands

Run from the repository root. A change closes with all five at zero warnings:

```bash
npm run build       # regenerate plugin/, opencode/ and bootstrap/ outputs from core/src
npm run typecheck
npm test            # always through this script: it carries the sandbox
npm run check       # proves the generated outputs match core/src
npm run fallow      # dead code
cd opencode && npm test
```

Evals: `node --experimental-strip-types evals/run.ts <tasks> --orchestrator-model <id> --out <dir>`.

## Map

- `core/src/`: the TypeScript source of everything generated.
  - `gates/`: the hook gates.
  - `state/`: the `oso-state` CLI.
  - `verdict/`: launches, verdicts, receipts and usage records.
  - `install/`: the installer and model profiles.
  - `hosts/`: hook envelopes.
  - `prose/`: agent bodies, OpenCode deltas and shared prose.
- `plugin/`: the Claude Code plugin.
  - `skills/*/SKILL.md` and `skills/_shared/`: the orchestrator prose, written by hand.
  - `dist/`, `agents/`, `bin/` and `hooks/hooks.json`: generated.
- `opencode/`: the OpenCode adapter. `dist/`, `agents/` and `skills/` are generated.
- `bootstrap/`: the installers (`install.sh`, the generated `oso.js`).
- `evals/`: the eval runner, its tasks `a` to `r`, and the committed measurements.
- `docs/blueprint.md`: how the harness works. It is the design reference and must agree with the skills and gates.
- `CONTRIBUTING.md`: how tests are written, how the repository grows and what a change to a skill must account for.
- `CHANGELOG.md`: what each release shipped.

Generated files are committed. Edit their source, run `npm run build`, and commit both.
