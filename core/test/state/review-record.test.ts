import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { git, writeFiles } from "../support/repository-files.ts";
import { COUNTER_HOLDS_ONE, OSO_STATE, planWithVerify, type Project, SESSION, withThinSlice } from "../support/thin-slice.ts";

const FINDINGS = [
  "The counter is read twice.",
  "",
  "**Debt Sweep: findings**",
  "- counter.txt, first line: structural, the value is written by two places.",
  "",
  "Conformance: clean",
  "Counts: functional 0, blocker 0, structural 1, nit 2, conformance 0",
].join("\n");

const CLEAN = "Debt Sweep: clean\nConformance: clean\nCounts: functional 0, blocker 0, structural 0, nit 0, conformance 0\n";

type Review = Readonly<{ state: string; rounds: readonly Record<string, unknown>[]; blocked: number; left: readonly string[]; changed_since: readonly string[] | null }>;

function reviewed(use: (project: Project) => void): void {
  withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), use);
}

function record({ repository, sandbox }: Project, report: string): Readonly<{ exit: number; stdout: string; stderr: string }> {
  return sandbox.run(OSO_STATE, ["--session", SESSION, "review", "record"], { cwd: repository, stdin: report });
}

function reviewOf({ oso }: Project): Review {
  return JSON.parse(oso("report", "--json").stdout).review;
}

describe("the final reviewer's report is stored and shown at the end", () => {
  test("a stored report gives its round, its important and minor findings, and its full text on request", () => {
    reviewed((project) => {
      const stored = record(project, FINDINGS);
      assert.equal(stored.exit, 0, stored.stderr);
      assert.match(stored.stdout, /rounds counted for this plan: 1$/mu);
      assert.match(project.oso("report").stdout, /^ {2}round 1 {2}Debt Sweep: findings, Conformance: clean, 1 important, 2 minor$/mu);
      assert.ok(project.oso("report", "--reviews").stdout.includes(FINDINGS));
    });
  });

  test("with no report stored the summary says not recorded, never clean", () => {
    reviewed((project) => {
      const { stdout } = project.oso("report");
      assert.match(stdout, /^review\n {2}not recorded$/mu);
      assert.doesNotMatch(stdout, /clean/u);
      assert.match(project.oso("report", "--reviews").stdout, /not recorded/u);
    });
  });

  test("a report without a verdict is refused by the name of what is missing, and stores nothing", () => {
    reviewed((project) => {
      const noConformance = record(project, "Debt Sweep: clean\n");
      assert.equal(noConformance.exit, 1);
      assert.match(noConformance.stderr, /review record refused: the report carries no Conformance: verdict/u);
      assert.match(record(project, "All good. I would call the Debt Sweep: clean here.").stderr, /no Debt Sweep: and Conformance: verdict/u);
      assert.equal(reviewOf(project).state, "not-recorded");
    });
  });

  test("a blocked reviewer is stored and never counts as a round", () => {
    reviewed((project) => {
      assert.match(record(project, "Debt Sweep: blocked\nNo base ref.").stdout, /rounds counted for this plan: 0$/mu);
      assert.match(project.oso("report").stdout, /^review\n {2}not recorded\n {2}blocked {2}1, never counted as a round$/mu);
      record(project, CLEAN);
      assert.equal(reviewOf(project).rounds.length, 1);
    });
  });

  test("the same report on the same files counts once, and on changed files again", () => {
    reviewed((project) => {
      record(project, FINDINGS);
      record(project, FINDINGS);
      assert.equal(reviewOf(project).rounds.length, 1);
      writeFiles(project.repository, { "counter.txt": "1\n" });
      record(project, FINDINGS);
      assert.equal(reviewOf(project).rounds.length, 2);
    });
  });

  test("files changed after the last review are named, committed or not", () => {
    reviewed((project) => {
      record(project, CLEAN);
      assert.deepEqual(reviewOf(project).changed_since, []);
      writeFiles(project.repository, { "counter.txt": "1\n", "notes.txt": "late\n" });
      assert.deepEqual(reviewOf(project).changed_since, ["counter.txt", "notes.txt"]);
      git(project.repository, "add", "-A");
      git(project.repository, "-c", "core.hooksPath=/dev/null", "commit", "-qm", "fix: late");
      assert.match(project.oso("report").stdout, /^ {2}changed after the last review {2}counter\.txt, notes\.txt$/mu);
    });
  });

  test("a changed file whose name starts with a space keeps its name", () => {
    reviewed((project) => {
      record(project, CLEAN);
      writeFiles(project.repository, { " spaced.txt": "late\n" });
      assert.deepEqual(reviewOf(project).changed_since, [" spaced.txt"]);
    });
  });

  test("a count that contradicts the verdicts is not shown as one", () => {
    reviewed((project) => {
      record(project, CLEAN.replace("Debt Sweep: clean", "Debt Sweep: findings"));
      assert.equal(reviewOf(project).rounds[0]?.["counts"], null);
      assert.match(project.oso("report").stdout, /with no count that matches them/u);
    });
  });
});

describe("a finding that stays open is shown first and blocks nothing", () => {
  test("the state closes, and the summary names the finding before the rounds", () => {
    reviewed((project) => {
      record(project, FINDINGS);
      assert.equal(project.oso("--session", SESSION, "review", "left", "two writers of counter.txt:\n the operator decides").exit, 0);
      assert.equal(record(project, "Debt Sweep: blocked").exit, 0);
      assert.equal(project.oso("--session", SESSION, "close").exit, 0);
      assert.match(project.oso("report").stdout, /^review\n {2}left open {2}two writers of counter\.txt: the operator decides\n {2}round 1/mu);
    });
  });

  test("it is shown even when nobody stored a report", () => {
    reviewed((project) => {
      project.oso("--session", SESSION, "review", "left", "two writers");
      assert.match(project.oso("report").stdout, /^review\n {2}left open {2}two writers\n {2}not recorded$/mu);
    });
  });

  test("a clean later review never hides it; only settling it by its text does", () => {
    reviewed((project) => {
      const { oso, repository } = project;
      record(project, FINDINGS);
      oso("--session", SESSION, "review", "left", "two writers");
      writeFiles(repository, { "counter.txt": "1\n" });
      record(project, CLEAN);
      assert.deepEqual(reviewOf(project).left, ["two writers"]);
      const unknown = oso("--session", SESSION, "review", "settled", "two readers");
      assert.equal(unknown.exit, 1);
      assert.match(unknown.stderr, /review settled refused: no finding is left open with that text; open: two writers/u);
      assert.equal(oso("--session", SESSION, "review", "settled", "two  writers").exit, 0);
      assert.deepEqual(reviewOf(project).left, []);
    });
  });

  test("a finding with no text and an unknown review verb get the usage", () => {
    reviewed(({ oso }) => {
      for (const argv of [["left"], ["left", " "], ["left", "a", "b"], ["settled"], ["record", "file"], []]) {
        const run = oso("--session", SESSION, "review", ...argv);
        assert.equal(run.exit, 1);
        assert.match(run.stderr, /^usage:/u);
      }
    });
  });
});

test("without an approved plan a review has nothing to be stored against", () => {
  reviewed((project) => {
    assert.equal(project.oso("--session", SESSION, "clear", "--force").exit, 0);
    const refused = record(project, CLEAN);
    assert.equal(refused.exit, 1);
    assert.match(refused.stderr, /review refused: no approved plan is held here/u);
  });
});
