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
const FLOWS_THAT_LAUNCH_DELEGATES = [
  "plugin/skills/plan/SKILL.md",
  "plugin/skills/debug/SKILL.md",
  "plugin/skills/quick/SKILL.md",
  "plugin/skills/_shared/parallel.md",
  "plugin/skills/_shared/front-surface.md",
];
const CLAUDE_BINDINGS = [
  "plugin/skills/plan/references/claude.md",
  "plugin/skills/debug/references/claude.md",
  "plugin/skills/quick/references/claude.md",
  "plugin/skills/_shared/references/claude.md",
];
const REPORTING = "plugin/skills/_shared/reporting.md";
const PARALLEL = "plugin/skills/_shared/parallel.md";
const RUBRIC = "plugin/skills/_shared/rubric.md";
const VERIFIER_BODY = "core/src/prose/agents/oso-verifier/body.md";
const APPLIER_BODY = "core/src/prose/agents/oso-applier/body.md";
const TRIAGE_SKILL = "plugin/skills/triage/SKILL.md";
const TRIAGE_FLOWS = [TRIAGE_SKILL, "opencode/skills/oso-triage/SKILL.md"];
const VERIFIER_CONTRACTS = [VERIFIER_BODY, "plugin/agents/oso-verifier.md", "opencode/agents/oso-verifier.md"];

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
      {
        files: PLAN_AND_DEBUG_FLOWS,
        tokens: ["at most TWO fix rounds", "`oso-state mark diagnosed`", "`oso-state mark escalated`", "`oso-state mark empty-result`"],
      },
      { files: [PARALLEL], tokens: ["two-round cap"] },
    ],
  },
  {
    contract: "an operator ruling is recorded verbatim and settles a finding before a fresh verifier is relaunched",
    targets: [
      { files: [RUBRIC], tokens: ["binds once recorded as an `Operator ruling`", "except for a hardcoded secret"] },
      { files: VERIFIER_CONTRACTS, tokens: ["may include an `Operator ruling`", "`held — operator ruling <id>`"] },
      { files: PLAN_AND_DEBUG_FLOWS, tokens: ["verbatim as a dated `Operator ruling` amendment", "then relaunch a FRESH verifier"] },
    ],
  },
  {
    contract: "every slice launch spells the decision block, the red exception and the refuted-claim route",
    targets: [
      { files: PLAN_AND_DEBUG_FLOWS, tokens: ["DECISION BLOCK", "red: exception", "refuted claim"] },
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
    contract: "the applier takes a fix continuation as its fifth kind and a shared-checkout member writes only its planned files",
    targets: [
      {
        files: contractFiles("oso-applier"),
        tokens: ["A fix continuation", "the verifier's findings verbatim", "## Shared checkout", "Write ONLY your planned files", "`deferred: wave-member`", "`skipped: wave-member`"],
      },
    ],
  },
  {
    contract: "every launch carries the model the profile names and the milestone names it",
    targets: [
      { files: FLOWS_THAT_LAUNCH_DELEGATES, tokens: ["the model the profile names for its role", "named in the Launching milestone"] },
      { files: CLAUDE_BINDINGS, tokens: ["`model` parameter"] },
    ],
  },
  {
    contract: "the Claude binding maps each tier to its alias, routes an applier by its slice's risk, and passes the profile's effort",
    targets: [
      {
        files: ["plugin/skills/_shared/references/claude.md"],
        tokens: ["`light` → `haiku`", "`default` → `sonnet`", "`strong` → `opus`", "`effort` parameter", "its slice's risk routes to", "never below its applier's"],
      },
    ],
  },
  {
    contract: "every applier launch runs on the tier its slice's risk routes to and is registered with its model, effort and risk before it runs",
    targets: [
      {
        files: ["plugin/skills/plan/SKILL.md"],
        tokens: ["the tier its slice's risk routes to", "`oso-state applier-launch <slice> <model> <effort> <risk>`", "names its model and effort"],
      },
      { files: [PARALLEL], tokens: ["its own slice's tier", "`oso-state applier-launch <slice> <model> <effort> <risk>`"] },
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
    contract: "work is routed by size and every slice gets its own verifier verdict, fresh and solo where the debug flow or high risk asks for it",
    targets: [
      { files: [REPORTING], tokens: ["one non-trivial file", "mechanical edit of any breadth", "applier agent"] },
      { files: PLAN_AND_DEBUG_FLOWS, tokens: ["threshold defined at `_shared/reporting.md`"] },
      { files: PLAN_FLOWS, tokens: ["its OWN verifier verdict", "fresh solo verifier"] },
      { files: DEBUG_FLOWS, tokens: ["FRESH verifier"] },
    ],
  },
  {
    contract: "plan slices state a risk and the execution mode is chosen automatically and overridable at approval",
    targets: [{ files: PLAN_FLOWS, tokens: ["**Risk**", "AUTOMATIC", "doubt is high"] }],
  },
  {
    contract: "the wave loop registers launch tokens, names the green slice and arms the wave with its slices",
    targets: [{ files: [PARALLEL], tokens: ["launch-token", "green_slice", "wave start"] }],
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
    ],
  },
  {
    contract: "a declared isolation recipe in the Verification row decides whether a wave's verifications run side by side",
    targets: [
      { files: PLAN_FLOWS, tokens: ["**Isolation recipe**", "`.env`"] },
      { files: [PARALLEL], tokens: ["isolation recipe", "shared remote resources", "jumps the queue"] },
    ],
  },
  {
    contract: "the wave close confirms no worktree or branch of the wave remains and names the result in its closing milestone",
    targets: [{ files: [PARALLEL], tokens: ["branch --list 'oso/<change>/*'", "closing milestone"] }],
  },
  {
    contract: "orphan worktrees are offered for cleanup, never removed automatically, and their branches are deleted only without force",
    targets: [
      { files: [PARALLEL], tokens: ["orphan", "never automatic", "`git branch -d`"] },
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
      { files: PLAN_FLOWS, tokens: ["ONE TIER UP", "`oso-state recheck`", "FRESH DELTA verifier", "`previous_findings`"] },
      { files: [PARALLEL], tokens: ["ONE TIER UP", "`oso-state recheck <slice>`", "FRESH DELTA verifier", "uncounted, journaled", "`previous_findings`"] },
    ],
  },
  {
    contract: "the one-slice-at-a-time rule is scoped to sequential execution",
    targets: [{ files: PLAN_FLOWS, tokens: ["Under SEQUENTIAL, never run two slices at once"] }],
  },
  {
    contract: "after the merge the orchestrator runs the full bar and every slice's regression check by script and records their exit codes as the gate's verdict",
    targets: [
      {
        files: [PARALLEL],
        tokens: [
          "YOU run the gate by script on the merged main checkout",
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
        files: [PARALLEL],
        tokens: ["`oso-state integrate <change> wave-<n>`", "exit 0", "exit 1", "exit 2", "exit 3"],
      },
    ],
  },
  {
    contract: "a fresh verifier integration gate runs only when the wave held a high-risk slice",
    targets: [{ files: [PARALLEL], tokens: ["a fresh `oso-verifier` INTEGRATION gate runs only when the wave held a high-risk slice"] }],
  },
  {
    contract: "a wave touching a front surface adds the orchestrator's visual gate over states and viewports, the operator's own among them",
    targets: [
      {
        files: [PARALLEL],
        tokens: ["the VISUAL GATE", "the states × viewports matrix", "the operator's own viewports from `oso/preferences`"],
      },
    ],
  },
  {
    contract: "triage receives the failing check of the orchestrator's scripted gate",
    targets: [
      { files: [PARALLEL], tokens: ["the scripted gate's failing check with its exit code and output verbatim"] },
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

describe("the verifier and triage prose name no execution mode", () => {
  const bodyAfterFrontMatter = (text: string): string => text.replace(/^---\n[\s\S]*?\n---\n/, "");
  for (const file of [...VERIFIER_CONTRACTS, ...contractFiles("oso-triage"), TRIAGE_SKILL]) {
    test(file, () => {
      assert.doesNotMatch(bodyAfterFrontMatter(readFromTree(file)), /\b(sequential|parallel|modes?)\b/i);
    });
  }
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
