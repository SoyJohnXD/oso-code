import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { refuseALostDecision, runApprovePlan, runCapturePlan, runPresentPlan, runSupersedePlan } from "../../src/state/plan.ts";
import { sha256Hex } from "../../src/state/store.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { git, writeFiles } from "../support/repository-files.ts";
import { CLI_SUBJECT } from "../support/state-cli.ts";
import { repositoryRoot, withStateSandbox } from "../support/state-sandbox.ts";

const SESSION = "decided-session";
const OSO_GIT_HOOKS = path.join(repositoryRoot, "plugin", "git-hooks");

const HEADER = "| Id | Decided | Destination |";
const SEPARATOR = "|---|---|---|";

function sliceBlock(number: number, extra: readonly string[] = []): string {
  return [
    `- **S${number} — step ${number}.**`,
    `  Goal: a.txt holds ${number}.`,
    "  Files: `a.txt`.",
    `  Verify: \`true\`; failing-check: a.txt holds ${number}.`,
    "  Depends-on: nothing.",
    ...extra,
  ].join("\n");
}

const FIVE_SLICES = [1, 2, 3, 4, 5].map((number) => sliceBlock(number)).join("\n");

function row(id: string, destination: string, decided = `what ${id} says`): string {
  return `| ${id} | ${decided} | ${destination} |`;
}

function tableOf(...rows: readonly string[]): string {
  return [HEADER, SEPARATOR, ...rows].join("\n");
}

function planWith(...rows: readonly string[]): string {
  return `# Plan\n\n## What you decided\n\n${tableOf(...rows)}\n\n## Slices\n\n${FIVE_SLICES}\n`;
}

const PLAN_WITHOUT_ROWS = `# Plan\n\n## Slices\n\n${FIVE_SLICES}\n`;

function rowsTo(destination: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => row(`R${index + 1}`, destination));
}

function rowsOf(document: string) {
  return refuseALostDecision("check-plan", document);
}

function assertRefused(document: string, ...named: readonly RegExp[]): void {
  for (const pattern of named) assert.throws(() => rowsOf(document), pattern);
}

describe("every decided row carries a destination the plan can honour", () => {
  test("a row without a destination is refused by its id", () => {
    assertRefused(planWith(row("R1", "S1"), row("R2", "")), /R2 has no destination/u);
  });

  test("a row sent to a slice the plan lacks is refused with both names", () => {
    assertRefused(planWith(...rowsTo("S1", 3), row("R4", "S9")), /R4 goes to S9/u);
  });

  test("a destination that is none of the four forms is refused", () => {
    assertRefused(planWith(row("R1", "soon")), /R1 goes to "soon"/u);
    assertRefused(planWith(row("R1", "S1, all")), /R1 goes to "all"/u);
  });

  test("later and dropped are refused without their text", () => {
    assertRefused(planWith(row("R1", "later:")), /R1 is left for later without saying where/u);
    assertRefused(planWith(row("R1", 'dropped: ""')), /R1 is dropped without the operator's words/u);
  });

  test("the four forms are read, whatever the case, the spacing or the emphasis", () => {
    const rows = rowsOf(planWith(row("R1", "`S1`, **S3**"), row("**R2**", "ALL"), row("R3", "Later: the next plan"), row("R4", 'dropped: "not mine"')));
    assert.deepEqual(rows.map(({ destination }) => destination), [
      { kind: "slices", slices: ["S1", "S3"] },
      { kind: "all" },
      { kind: "later", where: "the next plan" },
      { kind: "dropped", words: "not mine" },
    ]);
  });
});

describe("no row goes missing in silence", () => {
  test("the same id twice in one document is refused", () => {
    assertRefused(planWith(...rowsTo("S1", 3), row("R3", "S2")), /R3 appears twice/u);
  });

  test("a gap in the numbering names the missing row", () => {
    assertRefused(planWith(row("R1", "S1"), row("R2", "S1"), row("R4", "S1")), /R3 is missing/u);
    assertRefused(planWith(row("R2", "S1")), /R1 is missing/u);
  });

  test("a line under the header that is no row is refused and shown", () => {
    assertRefused(planWith(row("R1", "S1"), row("4", "S1")), /\| 4 \| what 4 says \| S1 \|/u);
    assertRefused(planWith(row("R1", "S1"), "a note stuck to the table"), /a note stuck to the table/u);
  });

  test("rows a blank line cuts off from their table are refused", () => {
    assertRefused(planWith(row("R1", "S1"), "", row("R2", "S1")), /R2 .* is cut off from its table/u);
  });

  test("a row with a cell too many or too few, or nothing decided, is refused by its id", () => {
    assertRefused(planWith(row("R1", "S1", "a | b")), /R1 has 4 cells/u);
    assertRefused(planWith("| R1 | only this |"), /R1 has 2 cells/u);
    assertRefused(planWith(row("R1", "S1", "")), /R1 does not say what was decided/u);
  });

  test("an escaped bar stays inside its cell", () => {
    assert.equal(rowsOf(planWith(row("R1", "S1", "yes \\| no")))[0]?.decided, "yes | no");
  });

  test("every refusal is reported at once", () => {
    assertRefused(planWith(row("R1", ""), row("R3", "S9")), /R1 has no destination/u, /R2 is missing/u, /R3 goes to S9/u);
  });
});

describe("the table is read only where it stands for itself", () => {
  test("a table inside a slice block is refused with the slice's name", () => {
    const inside = `# Plan\n\n## Slices\n\n${sliceBlock(1, ["", tableOf(row("R1", "S1"))])}\n`;
    assertRefused(inside, /inside slice S1/u);
  });

  test("an example inside a code fence is ignored, and an unclosed fence hides nothing", () => {
    const example = tableOf(row("R1", ""));
    assert.deepEqual(rowsOf(`${PLAN_WITHOUT_ROWS}\n## Example\n\n\`\`\`text\n${example}\n\`\`\`\n`), []);
    assertRefused(`${PLAN_WITHOUT_ROWS}\n## Example\n\n\`\`\`text\n${example}\n`, /R1 has no destination/u);
  });

  test("a table with another header, and a plan without a table, hold no rows", () => {
    assert.deepEqual(rowsOf(`${PLAN_WITHOUT_ROWS}\n## Lo pedido\n\n| Id | Lo pedido | Destino |\n|---|---|---|\n| R01 | algo | |\n`), []);
    assert.deepEqual(rowsOf(PLAN_WITHOUT_ROWS), []);
  });
});

type Project = Readonly<{
  repository: string;
  oso: (argv: readonly string[], stdin?: string) => Readonly<{ exit: number; stdout: string; stderr: string }>;
}>;

function withHeldPlan(document: string, use: (project: Project) => void): void {
  withStateSandbox("workspace", (sandbox) =>
    withHookEnvironment({ HOME: sandbox.home }, () => {
      const repository = sandbox.seedGitRepository("project", { "a.txt": "0\n" });
      git(repository, "config", "core.hooksPath", OSO_GIT_HOOKS);
      publish(repository, document);
      use({ repository, oso: (argv, stdin) => sandbox.run(CLI_SUBJECT, ["--session", SESSION, ...argv], { cwd: repository, ...(stdin !== undefined && { stdin }) }) });
    }),
  );
}

function publish(repository: string, document: string): void {
  runCapturePlan(repository, SESSION, sha256Hex(document), document);
  runApprovePlan(repository, SESSION, sha256Hex(document));
}

function present(repository: string, document: string): void {
  runPresentPlan(repository, SESSION, sha256Hex(document), document, "turn-1");
}

const SEVEN_ROWS = planWith(...rowsTo("S1", 7));
const SIX_ROWS = planWith(...rowsTo("S1", 6));
const SEVENTH_DROPPED = planWith(...rowsTo("S1", 6), row("R7", 'dropped: "no longer"'));

describe("every way to publish refuses a plan that loses a row", () => {
  test("capture-plan refuses a row without a destination and holds no plan", () => {
    withHeldPlan(PLAN_WITHOUT_ROWS, ({ repository, oso }) => {
      const before = oso(["show"]).stdout;
      assert.throws(() => publish(repository, planWith(row("R1", "S1"), row("R2", ""))), /capture-plan is refused: R2 has no destination/u);
      assert.equal(oso(["show"]).stdout, before);
    });
  });

  test("a new version without the held plan's last row is refused by its id at capture, presentation and delta", () => {
    withHeldPlan(SEVEN_ROWS, ({ repository, oso }) => {
      writeFiles(repository, { "next.md": SIX_ROWS });
      assert.throws(() => publish(repository, SIX_ROWS), /R7 was in the plan held here/u);
      assert.throws(() => present(repository, SIX_ROWS), /present-plan is refused: R7/u);
      const delta = oso(["plan-delta", "next.md"]);
      assert.equal(delta.exit, 1);
      assert.match(delta.stderr, /plan-delta is refused: R7/u);
      assert.equal(oso(["get", "plan_delta_candidate"]).stdout, "");
    });
  });

  test("the same version is accepted once the row stays as dropped", () => {
    withHeldPlan(SEVEN_ROWS, ({ repository }) => {
      present(repository, SEVENTH_DROPPED);
      runSupersedePlan(repository, SESSION, sha256Hex(SEVENTH_DROPPED));
    });
  });

  test("a row amended in after the presentation is not lost when that presentation is granted", () => {
    withHeldPlan(SEVEN_ROWS, ({ repository, oso }) => {
      present(repository, SEVENTH_DROPPED);
      assert.equal(oso(["amend-plan", "R8"], tableOf(row("R8", "S2"))).exit, 0);
      assert.throws(() => runSupersedePlan(repository, SESSION, sha256Hex(SEVENTH_DROPPED)), /R8 was in the plan held here/u);
    });
  });

  test("a plan without a table is published over another as before", () => {
    withHeldPlan(PLAN_WITHOUT_ROWS, ({ repository }) => publish(repository, `${PLAN_WITHOUT_ROWS}\nMore prose.\n`));
  });
});

describe("an amendment may carry rows alone", () => {
  test("the amended row changes, the others stay, and check-plan reads the result", () => {
    withHeldPlan(planWith(...rowsTo("S1", 3)), ({ repository, oso }) => {
      const amended = oso(["amend-plan", "R2"], tableOf(row("R2", 'dropped: "not any more"')));
      assert.equal(amended.exit, 0, amended.stderr);
      const current = oso(["get", "plan_current_file"]).stdout.trim();
      const checked = oso(["check-plan", path.resolve(repository, current)]);
      assert.equal(checked.stdout, "oso-state: check-plan: 3 decided rows\n  S1: 2 (R1, R3)\n  dropped: 1 (R2)\n");
    });
  });

  test("a row is not taken for the slice of the same number", () => {
    withHeldPlan(planWith(...rowsTo("S1", 3)), ({ oso }) => {
      oso(["set", "mode=plan", "active_slice=S2", "verify_green=false", "execution=thin"]);
      const slice = oso(["amend-plan", "S2"], sliceBlock(2));
      assert.match(slice.stderr, /slice S2 is started/u);
      assert.equal(oso(["amend-plan", "R2"], tableOf(row("R2", "S3"))).exit, 0);
    });
  });

  test("an amendment whose code fence would swallow the held table is refused by the rows it hides", () => {
    const unclosed = SEVEN_ROWS.replace("## What you decided", "```text\nnever closed\n\n## What you decided");
    withHeldPlan(unclosed, ({ oso }) => {
      const held = oso(["show"]).stdout;
      const refused = oso(["amend-plan", "S9"], "A note:\n\n```text\nan example\n```\n");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /amend-plan is refused: R1 was in the plan held here and is gone/u);
      assert.equal(oso(["show"]).stdout, held);
    });
  });

  test("an amended row without a valid destination is refused and the plan stays as it was", () => {
    withHeldPlan(planWith(...rowsTo("S1", 3)), ({ oso }) => {
      const before = oso(["show"]).stdout;
      const refused = oso(["amend-plan", "R2"], tableOf(row("R2", "S9")));
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /amend-plan is refused: R2 goes to S9/u);
      assert.equal(oso(["show"]).stdout, before);
    });
  });
});

describe("check-plan reads without writing", () => {
  test("it prints the rows by destination, compares with the held plan and leaves the state alone", () => {
    withHeldPlan(SEVEN_ROWS, ({ repository, oso }) => {
      writeFiles(repository, { "fine.md": SEVENTH_DROPPED, "short.md": SIX_ROWS, "bare.md": `# Plan\n\n## Slices\n\n${FIVE_SLICES.replaceAll("failing-check:", "")}\n` });
      const before = oso(["show"]).stdout;
      assert.equal(oso(["check-plan", "fine.md"]).stdout, "oso-state: check-plan: 7 decided rows\n  S1: 6 (R1, R2, R3, R4, R5, R6)\n  dropped: 1 (R7)\n");
      assert.match(oso(["check-plan", "short.md"]).stderr, /check-plan is refused: R7/u);
      assert.match(oso(["check-plan", "bare.md"]).stderr, /requires slice S1 to name failing-check/u);
      assert.match(oso(["check-plan", "absent.md"]).stderr, /check-plan cannot read absent\.md/u);
      assert.equal(oso(["show"]).stdout, before);
    });
  });

  test("a started slice that the new version redefines is refused as publishing refuses it", () => {
    withHeldPlan(SEVEN_ROWS, ({ repository, oso }) => {
      const redefined = SEVEN_ROWS.replace("a.txt holds 1.", "a.txt holds something else.");
      writeFiles(repository, { "same.md": SEVEN_ROWS, "redefined.md": redefined });
      assert.equal(oso(["set", "mode=plan", "active_slice=S1", "verify_green=false", "execution=thin"]).exit, 0);
      assert.equal(oso(["check-plan", "same.md"]).exit, 0);
      assert.match(oso(["check-plan", "redefined.md"]).stderr, /check-plan is refused: slice S1 is started/u);
      assert.match(oso(["capture-plan", sha256Hex(redefined)], redefined).stderr, /capture-plan is refused: slice S1 is started/u);
    });
  });

  test("a roadmap's child is checked on its own rows, not against the plan held here", () => {
    withHeldPlan(SEVEN_ROWS, ({ repository, oso }) => {
      const child = planWith(row("R1", "S1"));
      writeFiles(repository, { "child.md": child, "lost.md": planWith(row("R1", "")) });
      oso(["set", "roadmap=running"]);
      assert.equal(oso(["check-plan", "child.md"]).exit, 0);
      assert.match(oso(["child-plan", sha256Hex(planWith(row("R1", "")))], planWith(row("R1", ""))).stderr, /child-plan is refused: R1 has no destination/u);
      assert.equal(oso(["child-plan", sha256Hex(child)], child).exit, 0);
    });
  });
});
