import { APPLIER_PROOF_HEADER } from "../../src/prose/applier-proof.ts";
import { AGENT_ROLES, agentHosts, agentOutputPath, agentSharedBodyPath } from "../../src/prose/render.ts";

export type Target = Readonly<{ files: readonly string[]; tokens: readonly string[] }>;
export type Row = Readonly<{ contract: string; targets: readonly Target[] }>;

export const PLAN_FLOWS = ["plugin/skills/plan/SKILL.md", "opencode/skills/oso-plan/SKILL.md"];
export const DEBUG_FLOWS = ["plugin/skills/debug/SKILL.md", "opencode/skills/oso-debug/SKILL.md"];
const CLOSING_FLOWS = ["plugin/skills/plan/SKILL.md", "plugin/skills/quick/SKILL.md", "plugin/skills/debug/SKILL.md"];
const CLAUDE_BINDINGS = [
  "plugin/skills/plan/references/claude.md",
  "plugin/skills/debug/references/claude.md",
  "plugin/skills/quick/references/claude.md",
  "plugin/skills/_shared/references/claude.md",
];
export const REPORTING = "plugin/skills/_shared/reporting.md";
export const FIX_ROUNDS = "plugin/skills/_shared/fix-rounds.md";
export const RETIRED_FLOW_FILES = [
  "plugin/skills/_shared/parallel.md",
  "plugin/skills/_shared/waves.md",
  "plugin/skills/plan-next/SKILL.md",
  "plugin/skills/triage/SKILL.md",
  "plugin/skills/triage/references/claude.md",
  "core/src/prose/agents/oso-triage/body.md",
  "core/src/prose/skills/triage/opencode.md",
];
export const SHARED_CLAUDE_BINDING = "plugin/skills/_shared/references/claude.md";
const SHARED_OPENCODE_BINDINGS = ["core/src/prose/shared/opencode.md", "plugin/skills/_shared/references/opencode.md"];
const DEBUG_OPENCODE_BINDINGS = ["core/src/prose/skills/debug/references/opencode.md", "opencode/skills/oso-debug/references/opencode.md"];
const RUBRIC = "plugin/skills/_shared/rubric.md";
const FRONT_SURFACE = "plugin/skills/_shared/front-surface.md";
export const VERIFIER_BODY = "core/src/prose/agents/oso-verifier/body.md";
export const APPLIER_BODY = "core/src/prose/agents/oso-applier/body.md";
export const VERIFIER_CONTRACTS = [VERIFIER_BODY, "plugin/agents/oso-verifier.md", "opencode/agents/oso-verifier.md"];
export const ROADMAP_SKILL = "plugin/skills/roadmap/SKILL.md";
const UNATTENDED = "plugin/skills/_shared/unattended.md";
const DEBT_SWEEP = "plugin/skills/debt-sweep/SKILL.md";

function contractFiles(roleId: string): string[] {
  return AGENT_ROLES.filter((role) => role.id === roleId).flatMap((role) => [
    agentSharedBodyPath(role),
    ...agentHosts(role).map((host) => agentOutputPath(role, host)),
  ]);
}
export const ROWS: readonly Row[] = [
  {
    contract: "debug's fix loop is capped at two rounds with a marked diagnosis, escalation and empty-result route",
    targets: [
      { files: DEBUG_FLOWS, tokens: ["`_shared/fix-rounds.md`", "at most two fix rounds"] },
      {
        files: [FIX_ROUNDS],
        tokens: ["at most two fix rounds", "`oso-state mark diagnosed`", "`oso-state mark escalated`", "`oso-state mark empty-result`"],
      },
    ],
  },
  {
    contract: "an operator ruling is recorded verbatim and settles a finding before a fresh verifier is relaunched",
    targets: [
      { files: [RUBRIC], tokens: ["binds once recorded as an `Operator ruling`", "except for a hardcoded secret"] },
      { files: VERIFIER_CONTRACTS, tokens: ["may include an `Operator ruling`", "`held — operator ruling <id>`"] },
      { files: [FIX_ROUNDS], tokens: ["verbatim as a dated `Operator ruling` amendment", "then relaunch a fresh verifier"] },
    ],
  },
  {
    contract: "every debug fix launch spells the decision block, the red exception and the refuted-claim route",
    targets: [
      { files: DEBUG_FLOWS, tokens: ["DECISION BLOCK", "red: exception"] },
      { files: [FIX_ROUNDS], tokens: ["refuted claim"] },
      { files: [REPORTING], tokens: ["proof:", "scan:", "decisions_used:"] },
    ],
  },
  {
    contract: "the agent contracts carry the proof schema in their reports and the verifier handoff",
    targets: [
      { files: contractFiles("oso-applier"), tokens: ["proof:", "scan:"] },
      { files: contractFiles("oso-verifier"), tokens: ["claims:", APPLIER_PROOF_HEADER, "decisions_used:"] },
    ],
  },
  {
    contract: "the verifier judges exactly one slice and the applier names a risk surface only when its diff changes it",
    targets: [
      { files: VERIFIER_CONTRACTS, tokens: ["You independently verify exactly ONE implemented slice", "### One implemented slice"] },
      { files: contractFiles("oso-applier"), tokens: ["risk-surface:", "changes a risk surface", "cited by file:line"] },
    ],
  },
  {
    contract: "the applier takes a fix continuation and a piece among its six kinds and reports a file outside its piece as a conflict",
    targets: [
      {
        files: contractFiles("oso-applier"),
        tokens: ["It is one of six kinds", "A fix continuation", "A piece", "the verifier's findings verbatim", "## Conflicts", "with a `conflict:` line", "This is coordination, not a lock"],
      },
    ],
  },
  {
    contract: "every launch carries the model the profile names and the milestone names it",
    targets: [
      { files: [REPORTING], tokens: ["and the model it runs on", "Its effort only when the model profile pins one"] },
      { files: [SHARED_CLAUDE_BINDING], tokens: ["The Launching milestone that `../reporting.md` requires names that model"] },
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
    contract: "work is routed by context, plan builds its slices itself and delegates only where it pays, and a debug fix goes to a fresh verifier",
    targets: [
      { files: [REPORTING], tokens: ["one non-trivial file", "mechanical edit of any breadth", "applier agent", "guidance on who holds the context", "never a count of files", "`oso-state applier-launch ... inline`", "stays inside its planned files"] },
      { files: PLAN_FLOWS, tokens: ["You build in this conversation", "Delegate only where it pays", "its report read before step 3"] },
      { files: DEBUG_FLOWS, tokens: ["threshold defined at `_shared/reporting.md`", "FRESH verifier"] },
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
      { files: ["plugin/skills/plan/references/claude.md", "plugin/skills/debug/references/claude.md"], tokens: ["`oso-code:oso-explorer`", "`model: sonnet`"] },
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
    contract: "a first fix round continues the same applier on Claude Code and goes fresh on OpenCode, and a second runs fresh one tier up",
    targets: [
      { files: [FIX_ROUNDS], tokens: ["continues the same applier", "fresh with the reason", "Round 2 relaunches a fresh `oso-applier` one tier up"] },
      { files: [SHARED_CLAUDE_BINDING], tokens: ["`SendMessage`"] },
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
    contract: "plan, quick and debug release the gates with oso-state close",
    targets: [{ files: CLOSING_FLOWS, tokens: ["`oso-state close`"] }],
  },
  {
    contract: "registered generated-output comments stay visible candidates that need regeneration evidence",
    targets: [
      { files: [RUBRIC], tokens: ["verified builder-inserted annotation in a registered generated output", "no exemption"] },
      { files: [APPLIER_BODY], tokens: ["registered generated-output candidates", "regeneration evidence"] },
      { files: [VERIFIER_BODY], tokens: ["registered generated-output hits separately as candidates", "exact regeneration evidence is required"] },
    ],
  },
  {
    contract: "a re-verification takes the DELTA shape, whose one declared extra field is the previous verdict's findings",
    targets: [
      {
        files: VERIFIER_CONTRACTS,
        tokens: ["### A re-verification — the DELTA shape", "`previous_findings`", "the previous verdict's findings verbatim", "never re-judges untouched code"],
      },
    ],
  },
  {
    contract: "a mechanical finding carries the verifier's own recheck command and a verdict with any recheck lists its bar commands as rechecks",
    targets: [{ files: VERIFIER_CONTRACTS, tokens: ["recheck: <command>", "exit 0 means the finding is resolved", "! rg -n '<pattern>' <file>", "rechecks:"] }],
  },
  {
    contract: "a fix round runs one tier up and closes on the recheck verb or a fresh delta verifier at the fixer's tier",
    targets: [
      { files: DEBUG_FLOWS, tokens: ["`_shared/fix-rounds.md`"] },
      { files: [FIX_ROUNDS], tokens: ["one tier up", "`oso-state recheck`", "fresh delta verifier", "uncounted, journaled", "`previous_findings`"] },
    ],
  },
  {
    contract: "a red debug fix round continues the same applier on Claude Code, goes fresh on the same tier on OpenCode, and goes fresh one tier up on round 2",
    targets: [
      {
        files: [FIX_ROUNDS],
        tokens: ["`oso-state applier-launch <slice> <model> <effort> <risk> continued <child>`", "`continue_fixes: off`", "one tier up"],
      },
      { files: ["plugin/skills/debug/references/claude.md"], tokens: ["`SendMessage`"] },
      {
        files: DEBUG_OPENCODE_BINDINGS,
        tokens: ["`subagent` tool cannot continue a child that already returned", "round 1 goes to a fresh applier on the same tier", "`continue_fixes: off`"],
      },
    ],
  },
  {
    contract: "the fix budget is two rounds, a diagnosis, then at most two more, with escalation on a fifth launch or two consecutive blocked reports",
    targets: [
      {
        files: [FIX_ROUNDS],
        tokens: [
          "at most two fix rounds",
          "At most two more fix rounds follow",
          "refuses a fifth fix launch for a slice unless it is escalated",
          "Two consecutive `blocked` reports on the same slice escalate it",
          "Under AUTO an escalation parks the run",
        ],
      },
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
    contract: "an unattended close parks on a severe finding left open in any repository and pushes nothing",
    targets: [
      { files: PLAN_FLOWS, tokens: ["Under AUTO, an open `blocker` or `structural` finding, or an open conformance gap, parks the run as `SHARED/unattended.md` states and no PR opens"] },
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
          "never as a question-tool call in the same turn",
          "When in doubt whether a choice is reversible, it is not: ask it.",
          "A contract option that cannot express every listed case is not viable.",
          "**Coherence pass**, yours, before the document is shown — no agent.",
          "**How you talk to the operator.**",
          "after the first presentation, show only what changed since the operator last read it",
          "when a derived category came from a migrations, security or rollback surface",
          "Size sets depth, never the floor",
          "**Teaching moment**",
          "offer DEBUG",
          "`failing-check:`",
          "Verify: Verify-exception:",
          "**Challenge the request.**",
          "a sequence diagram per flow",
          "**Across projects**",
          "before the first launch of any agent",
          "Only a ROADMAP child lets its policy answer planning questions",
          "under **Decided by me without your answer**",
          "Only a line that states the answer counts",
          "every answer listed as the repository's cites a line that states it",
          "every slice commits when its receipt is green; this flow has no other mode",
          "**Repo**, for a multi-project change only",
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
          "offer DEBUG; a decline is recorded in the ledger",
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
    contract: "plan closes with the full bar once, a final review it never runs itself, every finding fixed or pending-operator, green last and oso-state close",
    targets: [
      {
        files: PLAN_FLOWS,
        tokens: [
          "`oso-state set mode=plan active_slice=close verify_green=false`",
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
];
