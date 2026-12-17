# Front surface

What counts as a **front surface**, and the design-integration contract that fires when a change touches one. The **Trigger**, the **pin recipe**, the **audit exit bar** and the **absence policy** live here and nowhere else; each mode wires the contract its own way, indexed by the table below, and PLAN's wiring detail is the last section.

## Trigger

A change touches front surface when the evidence shows any of:

- **UI file types** — `.tsx`, `.jsx`, `.vue`, `.svelte`, `.astro`, `.html`; stylesheets `.css`, `.scss`, `.sass`, `.less`; or Tailwind / styled-component / CSS-in-JS configuration.
- **UI directories** — `components/`, `pages/`, `views/`, `layouts/`, `templates/`, or route directories that render markup.
- **A visible outcome** — any change whose observable result is rendered UI or user-visible visual behavior, whatever its file type.

## Integration contract

When the trigger fires, the design bar — powered by the Impeccable plugin — engages. It has five points, and each cell below points to the mode's own section, or for PLAN to its wiring section below:

| Point | PLAN | QUICK | DEBUG |
|---|---|---|---|
| Design-docs check | §5 design-foundation slice — the first slice, run by the orchestrator itself | §3 "Missing design docs" — a direct step, not a gated slice, and only for a new front page or feature | §5 step 1 — never runs `init` or `document`; the missing docs are named in the close |
| Coach payload | §7 step 2 — the orchestrator reads the docs and the Impeccable paths itself, and passes them to an applier it hands part of a slice | §3 "Design reference" — no applier to coach, so quick reads them itself before iterating | §4 step 1 — the same payload rides in the diagnosis packaged as the applier's ledger when delegating; written inline, the orchestrator reads them itself |
| Pinned detect gate | §3 Verification row records the recipe, §7 step 2 resolves the numerals at the first front-touching slice; a blocked detector or an unresolvable pin takes the `Verify-exception` | §4 step 2 — the detector joins the close's checks; a blocked detector or an unresolvable pin is named as skipped | §3 freezes the numerals, §4 step 2 runs the detector as the design gate; a blocked detector or an unresolvable pin is named as skipped |
| Audit loop at close | §8 step 5 — optional, offered after the final review's exit bar and before the green write; runs when accepted | §4 step 3 — runs after the project's checks are clean and before the commit gate unlocks | none — §4 step 2 makes detect the design gate instead |
| Absence policy | §2 step 5 — the gap goes in the ledger | §3 "Absence policy" — the gap goes in the close's session summary | §4 step 1 — the gap goes in the diagnosis notes |

Each mode supplies only its own column. The pin recipe, the audit exit bar and the absence policy below bind every mode that reaches them.

### Pinned detect gate — the pin recipe

Impeccable ships on two independent release lines that share no numbering — the installed skill package and the npm CLI — so the pin is resolved from the npm channel by this recipe, never read off the installed skill's version:

- **Resolve the pin under a 20-second bound** — `npx impeccable --version` returns the pin, and the detector then runs as `npx impeccable@<that numeral> detect`. The bound runs in-shell, since macOS ships no `timeout(1)`:

  ```bash
  ( set -m
    npx impeccable --version & pin_probe=$!
    bound_seconds=20
    waited=0
    while kill -0 "$pin_probe" 2>/dev/null; do
      if [ "$waited" -ge "$bound_seconds" ]; then
        kill -TERM "-$pin_probe" 2>/dev/null || kill -TERM "$pin_probe" 2>/dev/null
        echo "pin slow: npm did not answer within ${bound_seconds}s — retryable, never an unresolvable pin"
        break
      fi
      sleep 1
      waited=$((waited + 1))
    done
    wait "$pin_probe" 2>/dev/null )
  ```

- **A bound that fires is slow, not unresolvable** — run the recipe once more; if the bound fires again, tell the operator the registry is not answering and that re-running the mode resolves the pin, without taking the exception. Only npx failing on its own — no Node, no such package, a registry error it reports — is an unresolvable pin.
- **Record both numerals** — the CLI's, from `npx impeccable --version`, and the installed skill package's, obtained through the front-surface platform adapter every invoking mode reads, where that mode records things (PLAN → the ledger's Verification row, QUICK → the close's session summary, DEBUG → the diagnosis freeze). The `audit` command and its `reference/` playbooks ship with the installed skill while the detector ships on npm, so pinning the CLI alone leaves the judging half unpinned.
- **When it is resolved** — PLAN at its first front-touching slice (§7), never during planning: `npx impeccable --version` fetches and executes a package, and phases 1–6 are read-only, so §3 records the recipe and the commitment while §7 produces the numerals. QUICK resolves when the front work starts (§4 step 2), DEBUG at the §3 diagnosis freeze.
- **Never silent** — a detector false positive is silenced through Impeccable's own config or an inline disable, with no new machinery. A detector the environment blocks, or a pin that cannot be resolved at all, is named in the mode's own record in the form that mode has for it, never left as an unresolved placeholder or dropped.

### Audit loop at close — the exit bar

Invoke the installed Impeccable skill through the front-surface platform adapter with `audit <touched surfaces>` and run judge → fix → re-audit. `audit`, `init` and `document` are arguments of that one skill, not skill names of their own. What ends the loop and who fixes its findings, for every mode that runs it:

- **Exit bar, read as an adapter** — Impeccable emits no `clean` token: its `audit` reports an Audit Health Score with rating bands, a Pass/Fail integrity verdict, and findings graded P0 through P3. The loop is done when the integrity verdict is `Pass` and no P0 or P1 finding is open. This translation is what moves when upstream changes its shape.
- **Operator escape** — the loop also ends when the operator explicitly accepts the residual, beside the bar above, never in its place.
- **Never silent** — a P2 or P3 finding still open when the loop ends is named in the record of the mode that ran it (PLAN → the ledger, QUICK → the close's session summary).
- **Fix route** — under PLAN, findings follow the threshold defined at `_shared/reporting.md`: inline, or the `oso-applier` agent in fresh context through the invoking platform's agent route as the `judge findings` assignment kind, the route accepted security findings take. QUICK, which defines no threshold, always sends them to the `oso-applier` agent that way. The handoff carries the findings verbatim — each with its `file:line`, the band the audit graded it at and the audit's own wording — never your summary, which is how a fix ends up answering a finding nobody made. Each round is proved by the re-audit, which shows the design finding died, and by the project's zero-warnings bar, which shows nothing else broke; the orchestrator runs that bar, since an `audit` runs no project checks.

### Absence policy

When Impeccable is not installed: name the gap to the operator, give the front-surface platform adapter's install or remount remedy, and continue without the design bar, recording the gap visibly where the invoking mode records it (PLAN → the ledger, QUICK → the close's session summary, DEBUG → the diagnosis notes). The design bar is never skipped silently. This covers every point downstream of Impeccable's presence, PLAN's design-foundation read included: with Impeccable absent there is no version to record and no slice to cut, so planning continues under this policy. The modes point here.

## PLAN's wiring

What `plan/SKILL.md` does at each point of the table:

- **§3 Verification row** — the pinned design detector joins the zero-warnings commands under the pin recipe above. Record the recipe and the commitment; §7 resolves the numerals at the first front-touching slice.
- **§5 design-foundation slice** — when the project has no `PRODUCT.md`/`DESIGN.md`, the first slice is design-foundation, cut only after you read the installed Impeccable skill's `SKILL.md` and record its version in the ledger. `init` writes `PRODUCT.md` only (a new project — brand/audience questions run interactively); `document` writes `DESIGN.md` from existing code and leaves `PRODUCT.md` alone. You run it directly, scoped to Impeccable's design-doc generation, before every other slice, writing `PRODUCT.md` always and `DESIGN.md` only when `document` ran. Impeccable absent means no read, no version and no design-foundation slice.
- **§5 matrix** — every front-surface slice's Verify line carries the states × viewports matrix.
- **§7 step 2 — building a front-surface slice** — you build it with the project's `DESIGN.md`/`PRODUCT.md` as conventions and Impeccable's `SKILL.md` and its `reference/` playbook read as reference, never invoked; an `oso-applier` you hand part of it to receives the same paths. At the first such slice, resolve the pin by the recipe above and write both numerals into the ledger's Verification row. A detector or pin that cannot resolve takes a `Verify-exception` instead of a silent skip.
- **§7 step 3 — the visual gate** — before a front-surface slice's commit, render every screen it touched across its states × viewports matrix, the operator's own viewports from `oso/preferences` among them, and review each render. The slice commits only when its checks are green, the pinned detector is clean and the review finds nothing; a finding is fixed and the slice verified again.
- **§8 step 5 — the design audit** — optional: offer it before the green write, record the choice in the ledger, and when accepted invoke Impeccable's `audit <touched surfaces>` under the exit bar, fix route and residual rules above. You run the project bar each round proves against, and record in the ledger an accepted residual or an open P2/P3.
