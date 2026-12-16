---
name: plan-next
description: Experimental planning variant of plan mode, kept beside /plan until the operator decides between them. Sizes the change first and loads only the phases it needs, maps the impact of the change across one or several projects, puts every decision the operator owns to them with plausible options, and closes planning with diagrams the operator confirms before the slices are cut. Execution and close are /plan's.
argument-hint: [change-name or what to build]
disable-model-invocation: true
---

# Plan mode — next

The operator decides what is built; you plan it with evidence, challenge what the evidence contradicts, and never decide for them in silence. Planning runs inside the host's read-only planning mode; nothing before approval writes code.

## Files this flow reads

Read each file when its phase starts, never ahead of it.

- `../plan/references/<host>.md` — ALWAYS, before §0: question tool and round cap, delivery contract, approval gate, state command, explorer. "The reference file" below means it.
- `_shared/references/<host>.md` — ALWAYS.
- `_shared/rubric.md` — at §2 step 6.
- `_shared/front-surface.md` — when the change touches a front surface.
- `_shared/didactic.md` — when the explanation depth is didactic.
- `../plan/SKILL.md` §6–§7 and the files they name (`_shared/reporting.md`, `_shared/waves.md`, `_shared/fix-rounds.md`, `_shared/closing.md`, `_shared/unattended.md`) — only after approval, for execution and close.

## Ground rules

- **Challenge the request.** When what the operator asks contradicts the repository's evidence, a project rule, or a documented standard or best practice, say so before planning it: the contradiction, its source, its consequence, and the alternative you recommend. The operator decides; their decision is recorded with your objection. Never build something because it was asked when the evidence says it will break or contradict the project.
- **Evidence before claims.** A claim about the code cites `path:line`; a claim about a library, framework or standard cites its documentation (context7 for libraries). An absence ("nothing else calls it") is confirmed with a direct search before it is used.
- **Decision states.** Every decision is `proposed`, `confirmed`, `delegated` or `pending`. Only the operator's explicit answer makes it `confirmed`; "you pick" makes that one decision `delegated`, never the ones around it. A proposal you withdraw returns to `pending`. Approving the intent approves nothing else.
- **Options, never open questions.** An enumerable choice gets options with tradeoffs, never an open-ended question.
- `mem_search` returns previews: read the full record with `mem_get_observation(id)`. Engram content is English, narrated in the operator's language.
- State writes, the gates' triple and abandoning the flow work as in `../plan/SKILL.md`'s ground rules; read that section when you first write state.

## 0. Resume

Read `mem_search(query: "oso/index")` and `oso/preferences` as `../plan/SKILL.md` §0 states, and resume a recorded change at its position, asking nothing its ledger answers.

## 1. Intent and size

Goal: what the operator wants, one level above code, and how much planning it needs. Done when the operator approves the intent and the size.

Show, at the operator's explanation depth, **Intent** (two or three sentences), **In-scope / Out-of-scope**, and **Visible outcome**. Apply the challenge rule to the request itself here, before any mapping. A bug rather than a change: offer DEBUG; the operator decides.

**Teaching moment**, before iterating, as your global rules define it, by the adaptive-teaching preference: **always** adds a note each round (nothing rather than filler), **auto-detect** fires on its triggers, **off** stays silent.

Propose the **size** from the request and a first look at the repository, with the evidence for it:

| Size | When | Phases that run |
|---|---|---|
| small | one module, no contract or data change, diff describable in a sentence | offer QUICK; if the operator keeps planning: §2, §3, §5, §6 |
| normal | several files in one project, at most one contract | §2, §3, §4 for the flows that change, §5, §6 |
| complex | contracts, data, security, payments, migrations or a front surface | everything |
| multi-project | the change crosses repositories or deployables | everything, with §2 step 4 |

Size sets depth, never the floor: §2 steps 5–6, the freeze checklist and the doubt-pass trigger run at every size. The operator can raise or lower the size at any phase; a surface found later that belongs to a larger size raises it, said in one line.

**Front surface — the mock.** When the change touches a front surface, read `_shared/front-surface.md`, the existing components and the design system, build a mock of every state it shows (where it lives is the reference file's), and iterate it to approval. That approval is the only one: the direction is never re-approved as intent. Only approved elements enter the ledger as scope items, placeholders excluded, each as `confirmed`. At approval the operator marks fidelity in the ledger: **CONTRACT** — every approved element is an obligation, a deviation needs a ledger amendment; **DIRECTION**, the default — elements are intent the implementation may refine, deviations reported in the slice and the visual gate, never violations.

## 2. Impact analysis

Goal: every place the change reaches, found from evidence, because a reach nobody found becomes a defect or an inconsistency in execution. Done when every reached element is listed with its evidence, every lens and derived category is covered or N/A with a reason, and the absence of more is confirmed.

1. **Dependencies in the code.** From each element the change touches — function, type, endpoint, table, event, config key, style token — search its references directly and follow them to their consumers, transitively while the consumer's behavior can change. Note the tests that cover each consumer and the ones that do not.
2. **Traceability outside the code.** Documentation, configuration, schemas, fixtures, migrations, generated outputs, feature flags and operational runbooks that describe or depend on what changes.
3. **Consistency.** The conventions the project already follows for what you will add — the closest existing example of the same kind, cited, is the pattern to keep unless the operator decides otherwise.
4. **Across projects** (multi-project size). First inventory every contract that crosses a project boundary: HTTP or RPC APIs, shared packages and their versions, database schemas, events and queues, files exchanged. Then, per contract, find its consumers in each repository the operator names, and ask for any repository you cannot see. Record per project what changes, who consumes it, and how compatibility is verified; a breaking change to a contract with live consumers proposes expand–migrate–contract.
5. **Audit floor.** Audit the impact against the INVARIANT CORE — Contracts, Architecture, Errors, Verification, Reuse (§3's table): each lens covered by a reached element, N/A with a reason, or revealing a missed one. Derive further categories, each citing evidence: infra → rollback, cost, observability; front surfaces (`_shared/front-surface.md`'s trigger) → accessibility, responsive, state, and that file's absence policy; data-touching → data model, migrations, source of truth; auth/payments → security; user-facing → UX behavior.
6. **Harness rules.** Read `_shared/rubric.md` and audit the impact against the four rules outside its judgment contract — the three Hard blockers and the inline-comment debt class. A repository convention in tension with one becomes a §3 question with its consequence, never softened as the project's convention.

Search directly first. Launch the explorer the reference file names only for areas direct searches cannot cover: zero when a prior code map covers the terrain (a mock alone never counts), one for a known area, two or three in parallel for independent uncertain areas. Locating runs on the light or default tier, judging absence or design on strong; state the count and why. Confirm a light explorer's absence claim with a direct search before using it. If exploration surfaces nothing clear, the INVARIANT CORE generates §3's questions, waiving only the evidence citation.

Present the impact as a turn-ending summary with no approval gate, grouped by project and area, a few lines each: every reached element with its evidence, every "nothing else" with the search that confirmed it, every N/A lens in one line with its reason.

## 3. Decisions

Goal: execution with no decision the operator did not make or see. Done when every core lens and derived category is decided, delegated or N/A with a reason, and the operator froze the ledger.

Generate the questions from §2 — each one citing its evidence and its consequence if undecided — and use this table as the audit floor beside the derived categories:

| Category | Covers |
|---|---|
| Contracts | APIs, signatures, events, exchange schemas |
| Architecture | Where logic lives, dependency direction, patterns to follow or establish |
| Errors | Expected failures, empty/invalid states, what the operator sees when things break |
| Verification | What proves each part works, and this project's zero-warnings bar |
| Reuse | Existing code and primitives the change must use instead of recreating |

Sort each question:

1. **The repository answers it.** Record the answer with its `path:line`; do not ask. Show these answers to the operator in one compact list they can correct.
2. **The repository's answer clashes with a harness rule** (§2 step 6). Ask it, with the clash and its consequence.
3. **Everything else is the operator's** — business rules, money, data, scope, UI and UX, and the architecture, implementation and form choices you would otherwise make. Put each one with:
   - 2–3 options that are each genuinely viable, your recommendation first with why and whether it is current standard practice, each option with its tradeoff. An option you would never pick is not an option.
   - When only one option is viable, no options: state it, argue why the others fail with evidence, and ask the operator to confirm it.
   - The consequence of leaving it undecided.

Blocking decisions go first. Group independent questions into as few rounds as the reference file's cap allows; ask a follow-up only when an answer opens a new question. The operator can confirm a block of your proposals at once or change any of them.

**Rules that decide behavior** — a rounding, a limit, a priority, a state transition — each carry one input, its expected result, and a check that fails on the plausible mistake (for half-up rounding to cents, 15 % of 30 cents is 4.5 and must become 5; an example that rounds the same way under every rule proves nothing).

**Verification** is proposed from the repository, not asked: its exact check commands, base ref, per-slice commits, isolation recipe and worktrees, as `../plan/SKILL.md` §3 lists them. Ask only where the repository has no answer.

**Scope check.** Before freeze, every ledger entry cites the in-scope item or Visible-outcome element it serves; one serving only a future need is a YAGNI candidate for the operator to cut or keep.

**Freeze.** Render every question as a checklist — each mapped to a decision with its state, a delegated mark or a reasoned N/A. A `pending` or `proposed` item is stated as the assumption it would become ("if you freeze now I assume X → I'd pick Y because Z"); the operator answers it or freezes over it, recorded as delegated. Freeze happens only on the operator's explicit word; on freeze save the ledger as `../plan/SKILL.md` §3 states, every entry with its state, its evidence and the rejected options.

**Doubt pass.** Offered and recommended, at any size, when a derived category came from a migrations, security or rollback surface, and offered for every multi-project change; run it, record its outcome or its N/A reason, and cap its cycles as `../plan/SKILL.md` §3 states.

## 4. Understanding the design

Goal: the operator can see that what will be built is what they decided. Done when they confirm it, before the slices are cut. Skipped for a small change.

Draw only what the change has, in Mermaid, each diagram followed by two or three lines naming the decisions it shows:

- a sequence diagram per flow that crosses components or services — the request, each call, each failure branch the decisions settled;
- a flowchart or state diagram for logic with branches or states;
- a context view of the projects and contracts for a multi-project change;
- a table of the behavior rules with their input, expected result and the mistake each check catches.

A diagram that disagrees with a decision is a finding: fix the plan or reopen the decision, never the diagram alone.

## 5. Slices

Cut vertical slices, the dependency graph, waves and the execution disposition as `../plan/SKILL.md` §4 states, with these two forms, which execution reads mechanically:

- **Files** — each path or directory in backticks: `src/rates/client.ts`, `src/rates/`.
- **Verify** — the exact commands in backticks, then `failing-check:` and the behavior that fails without the slice: `` Verify: `npm test`; `npm run typecheck`; failing-check: a quote with 429 retries after Retry-After ``. When no check is sensible, the line starts with `Verify-exception:` and its reason.

## 6. Approval

Build the approval document as `../plan/SKILL.md` §5 states, the repaso first, then the ledger with every decision's state, the impact summary, §4's diagrams, and the slices. Its Planning disposition names this flow's phases: the size, intent approved, impact analysed, ledger frozen with the doubt-pass outcome or N/A reason, design confirmed or skipped for size, slicing completed. Hand it to the reference file's approval gate. A material change after presentation is re-presented whole.

On approval, read `../plan/SKILL.md` §5's approval steps, §6 and §7 and the files they name, and execute and close the change by them.
