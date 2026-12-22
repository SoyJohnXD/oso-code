import { AGENT_ROLES, agentHosts, agentOutputPath, agentSharedBodyPath } from "../../src/prose/render.ts";

export type Target = Readonly<{ files: readonly string[]; tokens: readonly string[] }>;
export type Row = Readonly<{ contract: string; targets: readonly Target[] }>;

export const PLAN_FLOWS = ["plugin/skills/plan/SKILL.md", "opencode/skills/oso-plan/SKILL.md"];
const CLAUDE_BINDINGS = ["plugin/skills/plan/references/claude.md", "plugin/skills/_shared/references/claude.md"];
export const REPORTING = "plugin/skills/_shared/reporting.md";
export const RETIRED_FLOW_FILES = [
  "plugin/skills/_shared/parallel.md",
  "plugin/skills/_shared/waves.md",
  "plugin/skills/plan-next/SKILL.md",
  "plugin/skills/triage/SKILL.md",
  "plugin/skills/triage/references/claude.md",
  "core/src/prose/agents/oso-triage/body.md",
  "core/src/prose/skills/triage/opencode.md",
  "plugin/skills/_shared/fix-rounds.md",
];
export const SHARED_CLAUDE_BINDING = "plugin/skills/_shared/references/claude.md";
const SHARED_OPENCODE_BINDINGS = ["core/src/prose/shared/opencode.md", "plugin/skills/_shared/references/opencode.md"];
const RUBRIC = "plugin/skills/_shared/rubric.md";
const FRONT_SURFACE = "plugin/skills/_shared/front-surface.md";
export const APPLIER_BODY = "core/src/prose/agents/oso-applier/body.md";
export const ROADMAP_SKILL = "plugin/skills/roadmap/SKILL.md";
const DECIDED_INPUT = "plugin/skills/_shared/decided-input.md";
const UNATTENDED = "plugin/skills/_shared/unattended.md";
const CLOSING = "plugin/skills/_shared/closing.md";
const DEBT_SWEEP = "plugin/skills/debt-sweep/SKILL.md";

function contractFiles(roleId: string): string[] {
  return AGENT_ROLES.filter((role) => role.id === roleId).flatMap((role) => [
    agentSharedBodyPath(role),
    ...agentHosts(role).map((host) => agentOutputPath(role, host)),
  ]);
}
export const ROWS: readonly Row[] = [
  {
    contract: "an operator ruling is recorded verbatim and binds, except over a hardcoded secret",
    targets: [{ files: [RUBRIC], tokens: ["binds once recorded as an `Operator ruling`", "except for a hardcoded secret"] }],
  },
  {
    contract: "the agent contracts and inline work carry the proof schema in their reports",
    targets: [
      { files: contractFiles("oso-applier"), tokens: ["proof:", "scan:", "decisions_used:"] },
      { files: [REPORTING], tokens: ["proof:", "scan:", "decisions_used:"] },
    ],
  },
  {
    contract: "the applier names a risk surface only when its diff changes it",
    targets: [{ files: contractFiles("oso-applier"), tokens: ["risk-surface:", "changes a risk surface", "cited by file:line"] }],
  },
  {
    contract: "the applier takes a fix continuation and a piece among its five kinds and reports a file outside its piece as a conflict",
    targets: [
      {
        files: contractFiles("oso-applier"),
        tokens: ["It is one of five kinds", "A fix continuation", "A piece", "the failing checks or findings verbatim", "## Conflicts", "with a `conflict:` line", "This is coordination, not a lock"],
      },
    ],
  },
  {
    contract: "every launch carries the model the profile names, and the journal and the report name it",
    targets: [
      { files: [REPORTING], tokens: ["and the model it runs on", "Its effort only when the model profile pins one", "never who writes or on which model: `oso-state report` answers that"] },
      { files: CLAUDE_BINDINGS, tokens: ["`model` parameter"] },
    ],
  },
  {
    contract: "the Claude binding maps each tier to its alias, routes an applier by its slice's risk, and passes the profile's effort",
    targets: [
      {
        files: [SHARED_CLAUDE_BINDING],
        tokens: ["`light` → `haiku`", "`default` → `sonnet`", "`strong` → `opus`", "`effort` parameter", "its slice's risk routes to"],
      },
    ],
  },
  {
    contract: "a delegated part of a high-risk slice runs on the strong tier and every applier launch is registered with its model, effort and risk",
    targets: [
      { files: PLAN_FLOWS, tokens: ["a high slice gets the strong tier when you delegate part of it"] },
      { files: [SHARED_CLAUDE_BINDING, ...SHARED_OPENCODE_BINDINGS], tokens: ["applier-launch <slice> <model> <effort> <risk>"] },
    ],
  },
  {
    contract: "the OpenCode binding names the three applier variants by tier and carries the effort on the model's variant",
    targets: [
      {
        files: ["plugin/skills/_shared/references/opencode.md"],
        tokens: ["`oso-applier-light`", "`oso-applier`", "`oso-applier-strong`", "`#variant`"],
      },
    ],
  },
  {
    contract: "work is routed by context, and plan builds its slices itself and delegates only where it pays",
    targets: [
      { files: [REPORTING], tokens: ["one non-trivial file", "mechanical edit of any breadth", "applier agent", "guidance on who holds the context", "never a count of files", "`oso-state applier-launch ... inline`", "stays inside its planned files"] },
      { files: PLAN_FLOWS, tokens: ["You build in this conversation", "Delegate only where it pays", "its report read before step 3"] },
    ],
  },
  {
    contract: "plan slices state a risk from the impact's evidence, and a slice revealing a risk surface while built becomes high",
    targets: [{ files: PLAN_FLOWS, tokens: ["**Risk** is `low` or `high`", "doubt is high", "A slice revealing such a surface while built becomes high"] }],
  },
  {
    contract: "every armed launch carries an explicit model and the explorer runs on its named tier",
    targets: [
      { files: [SHARED_CLAUDE_BINDING], tokens: ["every launch passes an explicit `model`", "never the session's", "strong-launch <model> <reason>"] },
      { files: ["plugin/skills/plan/references/claude.md"], tokens: ["`oso-code:oso-explorer`", "`model: sonnet`"] },
    ],
  },
  {
    contract: "the orchestrator keeps working while children run, reads every report before acting and records each with applier-done",
    targets: [
      { files: [SHARED_CLAUDE_BINDING], tokens: ["keep working on your slice", "Nothing may act on a report it has not read"] },
      { files: SHARED_OPENCODE_BINDINGS, tokens: ["Read every report before anything moves", "record it with `applier-done`"] },
    ],
  },
  {
    contract: "a fix continuation reaches the same applier on Claude Code and goes fresh on OpenCode",
    targets: [
      { files: [SHARED_CLAUDE_BINDING], tokens: ["A fix continuation reaches the same child with `SendMessage`", "one that fails goes fresh with the reason"] },
      { files: SHARED_OPENCODE_BINDINGS, tokens: ["A child that already returned cannot be continued on this host"] },
    ],
  },
  {
    contract: "on Claude Code a delegation is waited on through its completion notification, never a scheduled wakeup, a monitor or a sleep",
    targets: [{ files: [SHARED_CLAUDE_BINDING], tokens: ["The completion notification IS the wait", "`ScheduleWakeup`", "`Monitor`", "`sleep`"] }],
  },
  {
    contract: "with no own work and no unread report the orchestrator ends its turn, and the delegation's report re-invokes it",
    targets: [{ files: [SHARED_CLAUDE_BINDING], tokens: ["With no own work and no unread report, end your turn: the report re-invokes you."] }],
  },
  {
    contract: "while children are in flight, progress milestones ride the stream and the journal and never end the turn",
    targets: [
      { files: [REPORTING, SHARED_CLAUDE_BINDING, ...SHARED_OPENCODE_BINDINGS], tokens: ["While children are in flight"] },
    ],
  },
  {
    contract: "plan sizes its explorers to the terrain, tiers them by the question and confirms a light explorer's absence claim",
    targets: [
      {
        files: PLAN_FLOWS,
        tokens: ["zero only when a prior code map covers the terrain", "a mock alone never counts", "Locating runs on the light or default tier, judging absence or design on strong", "Confirm a light explorer's absence claim with a direct search"],
      },
    ],
  },
  {
    contract: "plan builds a mock after intent and before sizing, marks its fidelity for the conformance judge, keeps the operator's viewports and offers the design audit",
    targets: [
      { files: PLAN_FLOWS, tokens: ["**Front surface — the mock.**", "never re-approved as intent", "**CONTRACT**", "**DIRECTION**, the default", "**Viewports**", "states × viewports matrix", "optional", "record the operator's choice in the ledger"] },
      { files: [DEBT_SWEEP], tokens: ["fidelity mark", "under DIRECTION"] },
      { files: ["plugin/skills/plan/references/claude.md"], tokens: ["is an Artifact"] },
      { files: ["opencode/skills/oso-plan/references/opencode.md"], tokens: ["temporary HTML file outside the repository"] },
    ],
  },
  {
    contract: "a front-surface slice passes the orchestrator's visual gate over states and viewports, the operator's own among them, before its commit",
    targets: [
      { files: PLAN_FLOWS, tokens: ["`SHARED/front-surface.md`'s PLAN wiring"] },
      {
        files: [FRONT_SURFACE],
        tokens: ["## PLAN's wiring", "**§7 step 3 — the visual gate**", "the operator's own viewports from `oso/preferences` among them", "The slice commits only when its checks are green"],
      },
    ],
  },
  {
    contract: "plan releases the gates with oso-state close",
    targets: [{ files: ["plugin/skills/plan/SKILL.md"], tokens: ["`oso-state close`"] }],
  },
  {
    contract: "registered generated-output comments stay visible candidates that need regeneration evidence",
    targets: [
      { files: [RUBRIC], tokens: ["verified builder-inserted annotation in a registered generated output", "no exemption"] },
      { files: [APPLIER_BODY], tokens: ["registered generated-output candidates", "regeneration evidence"] },
    ],
  },
  {
    contract: "the final review receives the repository and its base ref, and a multi-project change hands it every other repository read-only",
    targets: [
      { files: PLAN_FLOWS, tokens: ["with the repository, its base ref, and the frozen ledger as bare decisions and scope", "it also receives every other repository with its base ref, read-only"] },
      { files: [DEBT_SWEEP], tokens: ["[repository path]", "Other repositories, when given, are read-only context for the conformance axis alone"] },
    ],
  },
  {
    contract: "the final review reads the decided rows itself, holds every one as an obligation, and never skips conformance while there are rows",
    targets: [
      {
        files: [DEBT_SWEEP, "opencode/skills/oso-debt-sweep/SKILL.md"],
        tokens: [
          '`"${OSO_STATE_BIN:-oso-state}" report` yourself',
          "every row is an obligation beside the ledger",
          "judge it on the full diff",
          "is the operator's decision, never a finding",
          "With rows present the conformance axis always runs, with or without a ledger",
          "When no ledger is provided and the report lists no decided rows",
        ],
      },
    ],
  },
  {
    contract: "the final reviewer judges the whole change on its own, finds everything in the first round, and confirms the fixes before anything else",
    targets: [
      {
        files: [DEBT_SWEEP, "opencode/skills/oso-debt-sweep/SKILL.md"],
        tokens: [
          "Coverage comes first; sort by severity only once the list is complete",
          "list all of its sites in that one finding",
          "**Consumers.**",
          "**States and boundary cases.**",
          "name the effect it claims and check that it looks at that effect",
          "Confirm each finding against the code before it enters the report",
          "Walk every changed file whole",
          "1. **The fixes first.**",
          "2. **Then the rest of the change**, for important omissions only",
          "You JUDGE ONLY",
        ],
      },
      { files: PLAN_FLOWS, tokens: ["invoke the debt-sweep judge in its own fresh context"] },
    ],
  },
  {
    contract: "the final reviewer reads the recorded result of the full checks, and runs them only without a plan",
    targets: [
      {
        files: [DEBT_SWEEP, "opencode/skills/oso-debt-sweep/SKILL.md"],
        tokens: ["the `full bar` line of `oso-state report`", "With a plan, never run them whole: the caller does, once, on the final files", "With no plan, run them yourself in a first round only"],
      },
    ],
  },
  {
    contract: "a functional bug counts in the verdict, severity follows the consequence, and an inline comment stays debt as a minor finding",
    targets: [
      {
        files: [DEBT_SWEEP, "opencode/skills/oso-debt-sweep/SKILL.md"],
        tokens: ["no debt and no functional bug", "`Counts: functional <n>, blocker <n>, structural <n>, nit <n>, conformance <n>`"],
      },
      {
        files: [RUBRIC],
        tokens: ["Important, and it opens another review round", "Minor, fixed at every site and never a round of its own", "an unused import or export, an inline comment", "A preference is no finding at all", "The inline comment is a debt class, and the judgment contract cannot override it", "any one fails the gate; the judgment contract cannot override these"],
      },
    ],
  },
  {
    contract: "only something important opens another review round, it is always confirmed, and three reviews are the cap",
    targets: [
      {
        files: [CLOSING],
        tokens: [
          "An important finding is always confirmed by the judge after its fix, whatever round that costs",
          "never re-rank one, leave it out or skip its review to end sooner",
          "**Minor findings are always fixed too**, at every site",
          "They open no round, so their fix changes no behavior",
          "touch no more code: the operator picks another round, its own slice, or accepting it",
          "a conformance gap is always important",
          "nothing is committed inside the loop: every fix waits for the end",
          "A slice starts in §7 only after the fixes already made have passed the full bar and gone in their one commit",
        ],
      },
      { files: [UNATTENDED], tokens: ["An open important finding, a conformance gap among them, is never the policy's to accept"] },
    ],
  },
  {
    contract: "the full checks run on the final files and are never repeated on the same ones; each slice tests what it touches",
    targets: [
      { files: [CLOSING], tokens: ["The full bar does not run between rounds", "when nothing changed since it last passed, it is not repeated", "A red there is an important finding"] },
      {
        files: PLAN_FLOWS,
        tokens: [
          "carries the tests of what the slice touches, types and lint",
          "The whole suite runs only in a high-risk slice, in the last slice and at the close",
          "the last one carries the quick whole-suite commands",
          "``Close-only: `npm test` ``",
          "what many places use, like a global style",
          "``Full bar: `npm run lint`; `npm test` ``",
          "not at all when `oso-state report` says the full bar passed on the current files",
          "run alone the test that failed, not its whole suite",
          "Never repeat a red check on unchanged code hoping it passes",
          "Heavy commands run one after another",
        ],
      },
    ],
  },
  {
    contract: "a long check is announced at its start, its status comes from the report, a red one is told by cause, and only the orchestrator runs the whole suite",
    targets: [
      { files: [REPORTING], tokens: ["A long check names what runs and how long it took last time", "answer from `oso-state report`, never from memory", "when it ends red, say each distinct cause"] },
      { files: contractFiles("oso-applier"), tokens: ["except a command that tests the whole system, which only the orchestrator runs"] },
      { files: PLAN_FLOWS, tokens: ["when the host cuts the wait, read `oso-state report` and, while it runs, follow again"] },
    ],
  },
  {
    contract: "whoever writes or fixes checks their own work before handing it over, starting with the project's own commands",
    targets: [
      {
        files: [RUBRIC],
        tokens: ["**The project's own commands first**", "**Sibling sites.**", "**Consumers.**", "you saw it fail without the change", "it adds no debt and loses nothing the code did before", "Fallow over the changed files"],
      },
      { files: contractFiles("oso-applier"), tokens: ["Go through the rubric's **Before handing over**, on a slice and on every fix"] },
      { files: [CLOSING], tokens: ["pass `_shared/rubric.md`'s check before handing over"] },
    ],
  },
  {
    contract: "every review is stored as it arrives and the final report is built from what was stored",
    targets: [
      { files: PLAN_FLOWS, tokens: ["`oso-state review record`", "`oso-state review left", "`oso-state review settled", "is built as one more fix of the round, with its own failing check first", "The final report then follows `SHARED/reporting.md`'s closing summary"] },
      { files: [REPORTING], tokens: ["never from memory: run `oso-state report` after the close", "Say what was left open first", "never as clean", "`oso-state report --reviews`"] },
    ],
  },
  {
    contract: "what the operator arrived with decided is listed at the start, shown with destinations at approval, and leaves only by their answer",
    targets: [
      {
        files: [DECIDED_INPUT],
        tokens: [
          "Write the rule, never its subject",
          "literal or illustrative",
          "Save the list and its count at once",
          "never by silence or by your judgment",
          "| Id | Decided | Destination |",
          "**A row sent to a slice is readable in that slice**",
          "**A row sent to `all` is checked in at least one slice**",
          "**Queda fuera o para después**",
          "A request that explores an idea gets no list",
        ],
      },
      { files: ["plugin/skills/_shared/amendments.md"], tokens: ["Moving or rewriting a decided row (`R<n>`) is never one: the operator answers it first"] },
    ],
  },
  {
    contract: "both hosts run check-plan before the operator is asked to approve",
    targets: [
      { files: ["plugin/skills/plan/references/claude.md"], tokens: ["First run `oso-state check-plan <plan file>`"] },
      { files: ["opencode/skills/oso-plan/references/opencode.md"], tokens: ["run `oso-state check-plan <file>` and fix what it refuses. Then deliver it"] },
    ],
  },
  {
    contract: "an unattended close parks on a severe finding left open in any repository and pushes nothing",
    targets: [
      { files: PLAN_FLOWS, tokens: ["Under AUTO, an open important finding, a conformance gap among them, parks the run as `SHARED/unattended.md` states and no PR opens"] },
      { files: [UNATTENDED], tokens: ["a severe finding left open in any of them parks the whole run and nothing is pushed"] },
    ],
  },
  {
    contract: "every repository a plan or a roadmap child touches passes oso-state ready before it is planned on or armed",
    targets: [
      { files: PLAN_FLOWS, tokens: ["run `oso-state ready` from that repository", "A plan never starts on a repository it cannot commit in."] },
      { files: [ROADMAP_SKILL], tokens: ["`oso-state ready` from each of them"] },
    ],
  },
  {
    contract: "plan keeps its planning floor: lens audit, harness rules, mock fidelity, scope check, freeze checklist, doubt-pass trigger, teaching and routing",
    targets: [
      {
        files: PLAN_FLOWS,
        tokens: [
          "INVARIANT CORE — Contracts, Architecture, Errors, Verification, Reuse",
          "infra → rollback, cost, observability",
          "data-touching → data model, migrations, source of truth",
          "the three Hard blockers and the inline-comment debt class",
          "**CONTRACT** — every approved element is an obligation",
          "**DIRECTION**, the default",
          "YAGNI candidate",
          "every other listed item becomes `accepted`",
          "**Boundary cases first.**",
          "**A reversible engineering choice is recommended, not asked** — only what no category in 3 covers.",
          "A choice that touches any of these is the operator's even when it looks reversible.",
          "a recap never puts your words in their mouth",
          "asked one at a time through the host's question tool",
          "When in doubt whether a choice is reversible, it is not: ask it.",
          "A contract option that cannot express every listed case is not viable.",
          "**Coherence pass**, yours, before the document is shown — no agent.",
          "**How you talk to the operator.**",
          "after the first presentation, show only what changed since the operator last read it",
          "when a derived category came from a migrations, security or rollback surface",
          "Size sets depth, never the floor",
          "**Teaching moment**",
          "`failing-check:`",
          "Verify: Verify-exception:",
          "**Challenge the request.**",
          "a sequence diagram per flow",
          "The table of the behavior rules is always there",
          "**Across projects**",
          "before the first launch of any agent",
          "Only a ROADMAP child lets its policy answer planning questions",
          "under **Decided by me without your answer**",
          "Only a line that states the answer counts",
          "every answer listed as the repository's cites a line that states it",
          "every slice commits when its receipt is green; this flow has no other mode",
          "**Repo**, for a multi-project change or one planned from a parent folder",
          "`Repo: <path>`",
        ],
      },
    ],
  },
  {
    contract: "plan executes each slice thin: arm, build, oso-state verify, commit without bypassing the hook, close the slice, and stops the line on breakage it did not cause",
    targets: [
      {
        files: PLAN_FLOWS,
        tokens: [
          "`oso-state set mode=plan active_slice=none verify_green=false execution=thin`",
          "`oso-state set mode=plan active_slice=S<n> verify_green=false`",
          "`oso-state verify` runs the slice's approved Verify commands",
          "after two fixes that leave the same check red, stop and bring the operator the diagnosis",
          "never `--no-verify`",
          "`oso-state close-slice S<n>`",
          "Any edit to an approved slice after its receipt needs a fresh `oso-state verify` before its commit",
          "**Stop-the-line.**",
          "name it, stop the slice, and bring it to the operator; their call is recorded in the ledger and the slice continues",
          "**Compaction.**",
          "a file read before a compaction counts as unread",
          "`oso-state set mode=plan active_slice=<current> verify_green=false execution=thin`",
          "copy `oso-state report`'s thin execution section into the ledger",
        ],
      },
      { files: ["plugin/skills/plan/references/claude.md"], tokens: ["`oso-state capture-plan <sha256 of that file> < <that file>`"] },
    ],
  },
  {
    contract: "plan closes with a final review it never runs itself, every finding fixed or pending-operator, then the full bar once on the final files, and oso-state close",
    targets: [
      {
        files: PLAN_FLOWS,
        tokens: [
          "`oso-state set mode=plan active_slice=close verify_green=false`",
          "The full bar waits for step 7, since any fix voids it",
          "the one full run. `oso-state verify --follow` runs the plan's `Full bar:` line on the final files",
          "you run it, never the judge or the applier",
          "Reviewing the change yourself in this conversation does not count.",
          "`oso-state close` does not run until that judge has returned its two verdicts",
          "You never dismiss a finding",
          "`pending-operator`",
          "`oso-state set mode=plan active_slice=close verify_green=true`",
          "Nothing edits code after this write",
        ],
      },
    ],
  },
  {
    contract: "plan takes over another session's plan only by adoption, releases held changes only after review, and amends an approved plan through lanes that reopen a started slice first",
    targets: [
      { files: PLAN_FLOWS, tokens: ["`SHARED/takeover.md`", "`SHARED/amendments.md`", "Read only this change"] },
      {
        files: ["plugin/skills/_shared/takeover.md"],
        tokens: ["`oso-state adopt`", "`--owner-gone`", "never because time passed", "`oso-state accept-changes`", "Ask the operator whether to keep those changes"],
      },
      { files: ["plugin/skills/_shared/amendments.md"], tokens: ["`oso-state reopen-slice S<n>`", "a closed slice is never redefined"] },
      { files: ["plugin/skills/plan/references/claude.md"], tokens: ["`oso-state plan-delta <file>`", "`oso-state cancel-delta`", "`ExitPlanMode`"] },
    ],
  },
];
