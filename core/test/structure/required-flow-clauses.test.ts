import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { APPLIER_PROOF_HEADER } from "../../src/prose/applier-proof.ts";
import { AGENT_ROLES, agentHosts, agentOutputPath, agentSharedBodyPath } from "../../src/prose/render.ts";
import { provedSomething } from "../support/proved.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { readTrackedText } from "../support/tracked-files.ts";

type Target = Readonly<{ files: readonly string[]; tokens: readonly string[] }>;
type Row = Readonly<{ contract: string; targets: readonly Target[] }>;

const PLAN_FLOWS = ["plugin/skills/plan/SKILL.md", "opencode/skills/oso-plan/SKILL.md"];
const DEBUG_FLOWS = ["plugin/skills/debug/SKILL.md", "opencode/skills/oso-debug/SKILL.md"];
const CLOSING_FLOWS = ["plugin/skills/plan/SKILL.md", "plugin/skills/quick/SKILL.md", "plugin/skills/debug/SKILL.md"];
const PLAN_AND_DEBUG_FLOWS = [...PLAN_FLOWS, ...DEBUG_FLOWS];
const CLAUDE_BINDINGS = [
  "plugin/skills/plan/references/claude.md",
  "plugin/skills/debug/references/claude.md",
  "plugin/skills/quick/references/claude.md",
  "plugin/skills/_shared/references/claude.md",
];
const REPORTING = "plugin/skills/_shared/reporting.md";
const WAVES = "plugin/skills/_shared/waves.md";
const FIX_ROUNDS = "plugin/skills/_shared/fix-rounds.md";
const RETIRED_PARALLEL = "plugin/skills/_shared/parallel.md";
const SHARED_CLAUDE_BINDING = "plugin/skills/_shared/references/claude.md";
const SHARED_OPENCODE_BINDINGS = ["core/src/prose/shared/opencode.md", "plugin/skills/_shared/references/opencode.md"];
const PLAN_OPENCODE_BINDINGS = ["core/src/prose/skills/plan/references/opencode.md", "opencode/skills/oso-plan/references/opencode.md"];
const RUBRIC = "plugin/skills/_shared/rubric.md";
const VERIFIER_BODY = "core/src/prose/agents/oso-verifier/body.md";
const APPLIER_BODY = "core/src/prose/agents/oso-applier/body.md";
const FRONT_SURFACE = "plugin/skills/_shared/front-surface.md";
const TRIAGE_SKILL = "plugin/skills/triage/SKILL.md";
const TRIAGE_FLOWS = [TRIAGE_SKILL, "opencode/skills/oso-triage/SKILL.md"];
const VERIFIER_CONTRACTS = [VERIFIER_BODY, "plugin/agents/oso-verifier.md", "opencode/agents/oso-verifier.md"];
const ROADMAP_SKILL = "plugin/skills/roadmap/SKILL.md";
const UNATTENDED = "plugin/skills/_shared/unattended.md";
const TRIAGE_BODY = "core/src/prose/agents/oso-triage/body.md";
const ROADMAP_DEBUG_QUICK_FLOWS = ["roadmap", "debug", "quick"].flatMap((flow) => [
  `plugin/skills/${flow}/SKILL.md`,
  `plugin/skills/${flow}/references/claude.md`,
  `core/src/prose/skills/${flow}/opencode.md`,
  `core/src/prose/skills/${flow}/references/opencode.md`,
]);

function contractFiles(roleId: string): string[] {
  return AGENT_ROLES.filter((role) => role.id === roleId).flatMap((role) => [
    agentSharedBodyPath(role),
    ...agentHosts(role).map((host) => agentOutputPath(role, host)),
  ]);
}

const ROWS: readonly Row[] = [
  {
    contract: "fix loops are capped at two rounds with a marked diagnosis, escalation and empty-result route",
    targets: [
      { files: PLAN_AND_DEBUG_FLOWS, tokens: ["`_shared/fix-rounds.md`", "at most two fix rounds"] },
      {
        files: [FIX_ROUNDS],
        tokens: ["at most two fix rounds", "`oso-state mark diagnosed`", "`oso-state mark escalated`", "`oso-state mark empty-result`"],
      },
      { files: [WAVES], tokens: ["two-round cap"] },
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
    contract: "every slice launch spells the decision block, the red exception and the refuted-claim route",
    targets: [
      { files: PLAN_AND_DEBUG_FLOWS, tokens: ["DECISION BLOCK", "red: exception"] },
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
    contract: "the verifier contract carries the batch shape and the applier reports its risk surface",
    targets: [
      { files: VERIFIER_CONTRACTS, tokens: ["slice: <id>", "token: <name>", "risk: high <reason>", "up to 3 slice packets"] },
      { files: contractFiles("oso-applier"), tokens: ["risk-surface:"] },
    ],
  },
  {
    contract: "the verifier contract gives each batched slice its own verdict",
    targets: [{ files: VERIFIER_CONTRACTS, tokens: ["verify a BATCH of up to 3 implemented slices and give each slice its own verdict"] }],
  },
  {
    contract: "the applier takes a fix continuation and a piece among its six kinds and a shared-checkout member writes only its planned files",
    targets: [
      {
        files: contractFiles("oso-applier"),
        tokens: ["It is one of six kinds", "A fix continuation", "A piece", "the verifier's findings verbatim", "## Shared checkout", "Write ONLY your planned files", "`deferred: wave-member`", "`skipped: wave-member`"],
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
        files: ["plugin/skills/_shared/references/claude.md"],
        tokens: ["`light` → `haiku`", "`default` → `sonnet`", "`strong` → `opus`", "`effort` parameter", "its slice's risk routes to"],
      },
    ],
  },
  {
    contract: "every applier launch runs on the tier its slice's risk routes to and is registered with its model, effort and risk before it runs",
    targets: [
      {
        files: ["plugin/skills/plan/SKILL.md"],
        tokens: ["the tier its slice's risk routes to", "`oso-state applier-launch <slice> <model> <effort> <risk>`"],
      },
      { files: [WAVES], tokens: ["its own slice's tier", "`oso-state applier-launch <slice> <model> <effort> <risk>`"] },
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
    contract: "work is routed by context, and a verified slice gets its own verdict, fresh and solo where the debug flow or high risk asks for it",
    targets: [
      { files: [REPORTING], tokens: ["one non-trivial file", "mechanical edit of any breadth", "applier agent", "guidance on who holds the context", "never a count of files", "`oso-state applier-launch ... inline`", "stays inside its planned files"] },
      { files: PLAN_AND_DEBUG_FLOWS, tokens: ["threshold defined at `_shared/reporting.md`"] },
      { files: PLAN_FLOWS, tokens: ["a high-risk slice gets a fresh solo verifier", "never called independent when batched"] },
      { files: DEBUG_FLOWS, tokens: ["FRESH verifier"] },
    ],
  },
  {
    contract: "plan slices state a risk and waves are cut adaptively, each member placed in the shared main checkout unless an exception sends it to a worktree",
    targets: [
      { files: PLAN_FLOWS, tokens: ["**Risk**", "doubt is high", "are adaptive", "the shared main checkout by default", "a worktree only by exception"] },
      { files: [WAVES], tokens: ["shared main checkout by default", "worktree only by exception", "`oso-state wave files", "--generated"] },
    ],
  },
  {
    contract: "who writes follows separability and context: separable work goes to a piece or a slice on the tier its risk routes to, inline runs on its own model, and the profile's knobs roll it back",
    targets: [
      { files: PLAN_FLOWS, tokens: ["risk first", "your own model", "`oso-state applier-launch <slice> <model> <effort> <risk> inline`"] },
      { files: [WAVES], tokens: ["`concurrency_cap`", "`inline_high: off`", "`continue_fixes: off`"] },
    ],
  },
  {
    contract: "separable work is delegated as a piece, risk is judged by change, and every armed launch carries an explicit model",
    targets: [
      { files: [WAVES], tokens: ["by separability, never by size and never as an obligation", "`oso-state applier-launch <slice> <model> <effort> <risk> piece --files <file> ...`", "`conflict:` report is coordination", "**Risk by change.**", "`oso-state promote <slice> <reason>`"] },
      { files: [SHARED_CLAUDE_BINDING], tokens: ["every launch passes an explicit `model`", "never the session's", "strong-launch <model> <reason>"] },
      { files: ["plugin/skills/plan/references/claude.md", "plugin/skills/debug/references/claude.md"], tokens: ["`oso-code:oso-explorer`", "`model: sonnet`"] },
    ],
  },
  {
    contract: "the orchestrator keeps working while children run, reads every report before acting and records each with applier-done",
    targets: [
      { files: PLAN_FLOWS, tokens: ["`oso-state applier-done <slice> <child> <done|blocked|empty>`"] },
      { files: [WAVES], tokens: ["without ending your turn", "no own work and no unread report", "re-requested from that child"] },
    ],
  },
  {
    contract: "a first fix round continues the same applier on each host, a second runs fresh one tier up, and an integration red is never a continuation",
    targets: [
      { files: [FIX_ROUNDS], tokens: ["continues the same applier", "fresh with the reason"] },
      { files: [WAVES], tokens: ["never a continuation"] },
      { files: [SHARED_CLAUDE_BINDING], tokens: ["`SendMessage`"] },
      { files: SHARED_OPENCODE_BINDINGS, tokens: ["`session`"] },
    ],
  },
  {
    contract: "on Claude Code a delegation is waited on through its completion notification, never a scheduled wakeup, a monitor or a sleep",
    targets: [{ files: [SHARED_CLAUDE_BINDING], tokens: ["The completion notification IS the wait", "`ScheduleWakeup`", "`Monitor`", "`sleep`"] }],
  },
  {
    contract: "with no own work and no unread report the orchestrator ends its turn, and the delegation's report re-invokes it",
    targets: [
      {
        files: ["plugin/skills/plan/SKILL.md", WAVES, SHARED_CLAUDE_BINDING],
        tokens: ["With no own work and no unread report, end your turn: the report re-invokes you."],
      },
    ],
  },
  {
    contract: "the orchestrator resolves a merge conflict between its own slices and reconciles integrate's other exits before escalating",
    targets: [
      { files: [WAVES], tokens: ["you resolve the conflict", "re-run `oso-state integrate`", "two ledger decisions", "retry once", "reconcile from git"] },
    ],
  },
  {
    contract: "shared members verify on the combined tree and commit only their planned files, and integrate closes every wave",
    targets: [
      { files: [WAVES], tokens: ["every shared member has reported", "never `add -A`", "even with zero worktree members"] },
    ],
  },
  {
    contract: "a broad unread area goes to a fresh high-tier applier, never a fork, in the plan flow and the waves reference",
    targets: [
      { files: [...PLAN_FLOWS.slice(0, 1), WAVES], tokens: ["broad and unread", "never a fork"] },
    ],
  },
  {
    contract: "while children are in flight, progress milestones ride the stream and the journal and never end the turn",
    targets: [
      { files: [REPORTING, SHARED_CLAUDE_BINDING, ...SHARED_OPENCODE_BINDINGS], tokens: ["While children are in flight"] },
    ],
  },
  {
    contract: "a token verifier reports in block shape and its payload is a closed list",
    targets: [{ files: [WAVES], tokens: ["`token:` then `slice:`", "closed list"] }],
  },
  {
    contract: "the wave loop registers launch tokens, names the green slice and arms the wave with its slices",
    targets: [{ files: [WAVES], tokens: ["launch-token", "green_slice", "wave start"] }],
  },
  {
    contract: "plan sizes its explorers to the terrain and confirms a light explorer's absence claim",
    targets: [
      { files: PLAN_FLOWS, tokens: ["Zero explorers only when a prior code map covers the terrain", "a mock alone never counts", "confirm it with a direct search"] },
    ],
  },
  {
    contract: "plan builds a mock after intent and before sizing, marks its fidelity for the conformance judge, keeps the operator's viewports and offers the design audit",
    targets: [
      { files: PLAN_FLOWS, tokens: ["**Front surface — the mock.**", "never re-approved as intent", "**CONTRACT**", "**DIRECTION**, the default", "**Viewports**", "states × viewports matrix", "optional", "record the operator's choice in the ledger"] },
      { files: ["plugin/skills/debt-sweep/SKILL.md"], tokens: ["fidelity mark", "under DIRECTION"] },
      { files: ["plugin/skills/plan/references/claude.md"], tokens: ["is an Artifact"] },
      { files: ["opencode/skills/oso-plan/references/opencode.md"], tokens: ["temporary HTML file outside the repository"] },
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
      { files: [VERIFIER_BODY], tokens: ["registered generated-output hits separately as candidates"] },
      {
        files: [VERIFIER_BODY],
        tokens: ["judged here for every member", "one `failing-check quality` line per slice", "- failing-check quality <slice>:"],
      },
      { files: [APPLIER_BODY], tokens: ["in your own worktree, an unplanned file needs no widening"] },
    ],
  },
  {
    contract: "a declared isolation recipe in the Verification row decides whether a wave's verifications run side by side",
    targets: [
      { files: PLAN_FLOWS, tokens: ["**Isolation recipe**", "`.env`"] },
      { files: [WAVES], tokens: ["isolation recipe", "shared remote resources", "jumps the queue"] },
    ],
  },
  {
    contract: "the wave close confirms no worktree or branch of the wave remains and names the result in its closing milestone",
    targets: [{ files: [WAVES], tokens: ["branch --list 'oso/<change>/*'", "closing milestone"] }],
  },
  {
    contract: "orphan worktrees are offered for cleanup, never removed automatically, and their branches are deleted only without force",
    targets: [
      { files: [WAVES], tokens: ["orphan", "never automatic", "`git branch -d`"] },
      { files: PLAN_FLOWS, tokens: ["orphan"] },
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
      { files: [...PLAN_AND_DEBUG_FLOWS, WAVES], tokens: ["`_shared/fix-rounds.md`"] },
      {
        files: [FIX_ROUNDS],
        tokens: ["one tier up", "`oso-state recheck`", "`oso-state recheck <slice>`", "fresh delta verifier", "uncounted, journaled", "`previous_findings`"],
      },
    ],
  },
  {
    contract: "two waves are never in flight at once and a red slice holds the next",
    targets: [{ files: PLAN_FLOWS, tokens: ["Two waves are never in flight at once", "Never arm wave N+1 while wave N is red"] }],
  },
  {
    contract: "after the merge the orchestrator runs the full bar and every slice's regression check by script and records their exit codes as the gate's verdict",
    targets: [
      {
        files: [WAVES],
        tokens: [
          "you run the gate by script on the merged main checkout",
          "the project's full bar and every wave slice's regression check, none omitted",
          "their exit codes are the gate's verdict",
          '`oso-state gate wave-<n> <pass|fail> "<the failing check, or none>"`',
        ],
      },
    ],
  },
  {
    contract: "the wave merge runs the integrate verb and routes by its exit code",
    targets: [
      {
        files: [WAVES],
        tokens: ["`oso-state integrate <change> wave-<n>`", "exit 0", "exit 1", "exit 2", "exit 3"],
      },
    ],
  },
  {
    contract: "every wave closes with a fresh integration verifier launched without a token on the tier the report names",
    targets: [
      {
        files: [WAVES],
        tokens: [
          "a fresh `oso-verifier` integration gate runs on every wave",
          "launched with no launch token while `active_slice=wave-<n>`",
          "`integration_verifier_tier`",
          "the fresh gate passes",
        ],
      },
    ],
  },
  {
    contract: "a wave touching a front surface adds the orchestrator's visual gate over states and viewports, the operator's own among them",
    targets: [
      {
        files: [WAVES],
        tokens: ["the visual gate", "the states × viewports matrix", "the operator's own viewports from `oso/preferences`"],
      },
    ],
  },
  {
    contract: "a red debug fix round continues the same applier on each host, registers the continuation, and goes fresh one tier up on round 2",
    targets: [
      {
        files: [FIX_ROUNDS],
        tokens: ["`oso-state applier-launch <slice> <model> <effort> <risk> continued <child>`", "`continue_fixes: off`", "one tier up"],
      },
      { files: ["plugin/skills/debug/references/claude.md"], tokens: ["`SendMessage`"] },
      { files: ["core/src/prose/skills/debug/references/opencode.md", "opencode/skills/oso-debug/references/opencode.md"], tokens: ["`session`", "`oso_wave`"] },
    ],
  },
  {
    contract: "a wave narrows only the next wave, only on a recorded cause, and re-widens after a clean integration; the roadmap defers to it",
    targets: [
      {
        files: [WAVES],
        tokens: ["Only the next wave narrows", "`oso-state wave start --narrowed <cause>`", "`conflict-twice`", "`gate-red-twice`", "`chain`", "returns to the graph's width", "The run parks only if the narrowed wave also goes red"],
      },
      { files: [ROADMAP_SKILL], tokens: ["Narrowing the next wave is no offer", "`_shared/waves.md` narrows it on a recorded cause"] },
    ],
  },
  {
    contract: "the wave gate is the primary judge: a low-risk slice commits on a scripted recheck, a high-risk slice keeps a solo verifier and verify_depth slice is the rollback",
    targets: [
      {
        files: [WAVES],
        tokens: [
          "The wave gate is the primary judge",
          '`oso-state recheck <slice> --verify "<cmd>" [--verify "<cmd>" ...]`',
          "It has no per-slice verifier",
          "keeps a fresh solo verifier on the profile's verifier tier",
          "may promote a low-risk slice to high",
          "`oso profile set <profile> --verify-depth slice`",
          "`verify_depth: slice`",
        ],
      },
      { files: PLAN_FLOWS, tokens: ["`oso-state recheck <slice> --verify ...`", "Every wave closes through its integration gate"] },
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
          "An integration-gate fix** enters as a new slice with its own budget",
        ],
      },
    ],
  },
  {
    contract: "the verifier body lists the integration payload field for field and the promotion duty, and the orchestrator sends the same fields",
    targets: [
      {
        files: VERIFIER_CONTRACTS,
        tokens: [
          "An integration payload carries exactly these fields",
          "the verify criteria with each member's failing check named by its slice id",
          "`previous_findings` only on a delta re-verify",
          "promote: <slice id> <reason>",
        ],
      },
      {
        files: [WAVES],
        tokens: ["the verify criteria with each member's failing check named by its slice id", "with `previous_findings` only on a delta re-verify"],
      },
    ],
  },
  {
    contract: "the applier declares an unplanned file with wave files, reports a held file as a conflict and names a risk surface only when its diff changes it",
    targets: [
      {
        files: contractFiles("oso-applier"),
        tokens: ["`oso-state wave files <wave> <slice> <file> ...` widens your planned set", "`conflict:`", "who holds it", "changes a risk surface", "cited by file:line"],
      },
    ],
  },
  {
    contract: "the verifier raises risk only when the diff changes a risk surface and records a promotion in code",
    targets: [
      {
        files: VERIFIER_CONTRACTS,
        tokens: ["changes a risk surface", "file:line", "`oso-state promote <slice> <reason>`", "Opus only when the wave has a high member"],
      },
    ],
  },
  {
    contract: "unattended runs set a child aside only on a D30 escalation",
    targets: [
      {
        files: [UNATTENDED],
        tokens: ["two ledger decisions, or an integration gate still red after the resolution"],
      },
    ],
  },
  {
    contract: "triage judges against the main checkout's HEAD when the wave was armed, the commit any worktree member was cut from",
    targets: [
      {
        files: [...TRIAGE_FLOWS, TRIAGE_BODY],
        tokens: ["the main checkout's HEAD when the wave was armed", "the commit any worktree member was cut from"],
      },
    ],
  },
  {
    contract: "triage receives the failing check of the orchestrator's scripted gate",
    targets: [
      { files: [WAVES], tokens: ["the scripted gate's failing check with its exit code and output verbatim"] },
      { files: TRIAGE_FLOWS, tokens: ["the orchestrator's scripted gate", "not only from a verifier verdict"] },
    ],
  },
];

function missingFrom(text: string, tokens: readonly string[]): string[] {
  return tokens.filter((token) => !text.includes(token));
}

function problemsOf(targets: readonly Target[], read: (file: string) => string): string[] {
  return targets.flatMap(({ files, tokens }) =>
    files.flatMap((file) => missingFrom(read(file), tokens).map((token) => `${file} lacks "${token}"`)),
  );
}

const readFromTree = (file: string): string => readTrackedText(file).text;

for (const { contract, targets } of ROWS) {
  provedSomething(
    `${contract}: every target of the row lists files to read`,
    targets.length > 0 && targets.every(({ files }) => files.length > 0),
    `the row for "${contract}" resolved a target with no files`,
  );
}

describe("the flow prose keeps every required clause", () => {
  for (const { contract, targets } of ROWS) {
    test(contract, () => {
      const problems = problemsOf(targets, readFromTree);
      assert.deepEqual(problems, [], problems.join("\n"));
    });
  }
});

describe("the row matcher reports what it cannot find", () => {
  const synthetic = (text: string) => () => text;
  const targets: readonly Target[] = [{ files: ["synthetic.md"], tokens: ["alpha", "beta"] }];

  test("a required token missing from a synthetic text is reported, and a complete text is not", () => {
    assert.deepEqual(problemsOf(targets, synthetic("alpha only")), ['synthetic.md lacks "beta"']);
    assert.deepEqual(problemsOf(targets, synthetic("alpha and beta")), []);
  });
});

describe("no integrator agent ships on any host", () => {
  const INTEGRATOR_FILES = [
    "core/src/prose/agents/oso-integrator/body.md",
    "plugin/agents/oso-integrator.md",
    "opencode/agents/oso-integrator.md",
  ];

  test("AGENT_ROLES names no oso-integrator role", () => {
    assert.deepEqual(
      AGENT_ROLES.filter((role) => role.id === "oso-integrator").map((role) => role.id),
      [],
    );
  });

  for (const file of INTEGRATOR_FILES) {
    test(`${file} is absent`, () => {
      assert.equal(existsSync(path.join(repositoryRoot, file)), false);
    });
  }
});

describe("the plan flow runs in waves and names no execution mode", () => {
  test(`${WAVES} exists and ${RETIRED_PARALLEL} is gone`, () => {
    assert.equal(existsSync(path.join(repositoryRoot, WAVES)), true);
    assert.equal(existsSync(path.join(repositoryRoot, RETIRED_PARALLEL)), false);
  });

  for (const file of [...PLAN_FLOWS, WAVES, "plugin/skills/plan/references/claude.md", ...PLAN_OPENCODE_BINDINGS, ...ROADMAP_DEBUG_QUICK_FLOWS]) {
    test(`${file} carries no SEQUENTIAL or PARALLEL mode, no mode override and no unresolvable conflict`, () => {
      const text = readFromTree(file);
      assert.doesNotMatch(text, /\b(SEQUENTIAL|PARALLEL)\b|execution mode|NEVER RESOLVES/);
    });
  }

  test(`${SHARED_CLAUDE_BINDING} no longer ends the turn at every launch`, () => {
    assert.doesNotMatch(readFromTree(SHARED_CLAUDE_BINDING), /the turn that launched it ends there/);
  });
});

describe("the verifier and triage prose name no execution mode", () => {
  const bodyAfterFrontMatter = (text: string): string => text.replace(/^---\n[\s\S]*?\n---\n/, "");
  for (const file of [...VERIFIER_CONTRACTS, ...contractFiles("oso-triage"), TRIAGE_SKILL]) {
    test(file, () => {
      assert.doesNotMatch(bodyAfterFrontMatter(readFromTree(file)), /\b(sequential|parallel|modes?)\b/i);
    });
  }
});

describe("no flow prose keeps the retired writer and explorer bindings", () => {
  for (const file of [WAVES, ...PLAN_FLOWS, "plugin/skills/plan/references/claude.md", "plugin/skills/debug/references/claude.md", SHARED_CLAUDE_BINDING]) {
    test(`${file} names neither the high-risk self-write rule nor the built-in explorer`, () => {
      const text = readFromTree(file);
      assert.doesNotMatch(text, /You write a high-risk slice yourself|you write a high-risk slice yourself|built-in `Explore`|passes no `model` and leaves/);
    });
  }
});

describe("no wave prose keeps the removed verification defaults", () => {
  const OWNED = [WAVES, REPORTING, FIX_ROUNDS, ROADMAP_SKILL, ...PLAN_FLOWS, "plugin/skills/plan/references/claude.md", APPLIER_BODY, VERIFIER_BODY, FRONT_SURFACE, ...DEBUG_FLOWS];
  const REMOVED = [
    /never below its applier's/,
    /Every slice gets its OWN verifier verdict/,
    /an integration gate runs only when the wave held a high-risk slice/,
    /narrow every remaining wave to width 1/,
    /narrow the remaining waves to width 1/,
    /Until the wave-gate eval passes/,
    /settled at that slice's own gate/,
    /since an independent verifier runs after you/,
    /The full bar waits for the verifier,/,
    /so its own verifier checks it/,
    /over the threshold/,
  ];

  for (const file of OWNED) {
    test(`${file} states none of the removed defaults`, () => {
      const text = readFromTree(file);
      assert.deepEqual(REMOVED.filter((pattern) => pattern.test(text)).map(String), []);
    });
  }

  test("the removed-default patterns match the text they retire", () => {
    assert.ok(REMOVED.some((pattern) => pattern.test("A verifier's tier is never below its applier's.")));
    assert.ok(!REMOVED.some((pattern) => pattern.test("The integration verifier runs on the tier the report names.")));
  });
});

describe("the verifier contract never calls a batch independent", () => {
  for (const file of VERIFIER_CONTRACTS) {
    test(file, () => {
      const opening = readFromTree(file).split("\n").find((line) => line.includes("BATCH")) ?? "";
      const afterBatch = opening.slice(opening.indexOf("BATCH"));
      assert.doesNotMatch(afterBatch.split(". ")[0] ?? "", /independent/i);
    });
  }
});
