import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { runApprovePlan, runCapturePlan } from "../../src/state/plan.ts";
import { sha256Hex } from "../../src/state/store.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { git, writeFiles } from "../support/repository-files.ts";
import { CLI_SUBJECT } from "../support/state-cli.ts";
import { repositoryRoot, type StateSandbox, withStateSandbox } from "../support/state-sandbox.ts";

const SESSION = "report-session";
const OSO_GIT_HOOKS = path.join(repositoryRoot, "plugin", "git-hooks");

const DECIDED_TABLE = [
  "| Id | Decided | Destination |",
  "|---|---|---|",
  "| R1 | the header stays | S1 |",
  "| R2 | both files say 1 | S1, S2 |",
  "| R3 | nothing else changes | all |",
  "| R4 | a chart | later: the next plan |",
  '| R5 | an email | dropped: "not mine" |',
].join("\n");

function planWith(table: string, secondRepository = "."): string {
  const slice = (id: string, repo: string) =>
    [`- **${id} — one file.**`, `  Goal: ${id}.txt holds 1.`, `  Files: \`${id}.txt\`.`, "  Verify: `true`; failing-check: it holds 1.", "  Depends-on: nothing.", `  Repo: ${repo}`].join("\n");
  return `# Plan\n\n## What you decided\n\n${table}\n\n## Slices\n\n${slice("S1", ".")}\n${slice("S2", secondRepository)}\n`;
}

type Project = Readonly<{ sandbox: StateSandbox; front: string; back: string }>;

function withTwoRepositories(use: (project: Project) => void): void {
  withStateSandbox("workspace", (sandbox) =>
    withHookEnvironment({ HOME: sandbox.home }, () =>
      use({ sandbox, front: sandbox.seedGitRepository("front", { "a.txt": "0\n" }), back: sandbox.seedGitRepository("back", { "a.txt": "0\n" }) }),
    ),
  );
}

function approve(repository: string, plan: string, root?: string): void {
  git(repository, "config", "core.hooksPath", OSO_GIT_HOOKS);
  runCapturePlan(repository, SESSION, sha256Hex(plan), plan, root);
  runApprovePlan(repository, SESSION, sha256Hex(plan));
}

function closeSlice({ sandbox }: Project, repository: string, slice: string): void {
  const oso = (...argv: string[]) => {
    const run = sandbox.run(CLI_SUBJECT, ["--session", SESSION, ...argv], { cwd: repository });
    assert.equal(run.exit, 0, run.stderr);
  };
  oso("set", "mode=plan", "execution=thin", `active_slice=${slice}`, "verify_green=false");
  writeFiles(repository, { [`${slice}.txt`]: "1\n" });
  oso("verify");
  git(repository, "add", "-A");
  git(repository, "-c", "core.hooksPath=/dev/null", "commit", "-qm", slice);
  oso("close-slice", slice);
}

function reportOf({ sandbox }: Project, repository: string): string {
  return sandbox.run(CLI_SUBJECT, ["report"], { cwd: repository }).stdout;
}

function rowStatesOf({ sandbox }: Project, repository: string): Record<string, string> {
  const { decided } = JSON.parse(sandbox.run(CLI_SUBJECT, ["report", "--json"], { cwd: repository }).stdout);
  return Object.fromEntries(decided.rows.map(({ id, state }: { id: string; state: string }) => [id, state]));
}

describe("the report shows where each decided row stands", () => {
  test("a row is delivered only once every slice it goes to is closed", () => {
    withTwoRepositories((project) => {
      const { front } = project;
      approve(front, planWith(DECIDED_TABLE));
      closeSlice(project, front, "S1");
      assert.deepEqual(rowStatesOf(project, front), { R1: "delivered", R2: "pending", R3: "whole change", R4: "later", R5: "dropped" });
      assert.match(reportOf(project, front), /R2 {2}pending \(S1 closed at [0-9a-f]{8}, S2 open\) {2}both files say 1/u);
      closeSlice(project, front, "S2");
      const report = reportOf(project, front);
      assert.match(report, /R2 {2}delivered \(S1 closed at [0-9a-f]{8}, S2 closed at [0-9a-f]{8}\)/u);
      assert.match(report, /R3 {2}whole change, judged at the final review {2}nothing else changes/u);
      assert.match(report, /R4 {2}later: the next plan {2}a chart/u);
      assert.match(report, /R5 {2}dropped: "not mine" {2}an email/u);
    });
  });

  test("a slice of another repository is read there, and is unknown until that repository holds the plan", () => {
    withTwoRepositories((project) => {
      const { front, back } = project;
      const plan = planWith(DECIDED_TABLE, "../back");
      approve(front, plan);
      closeSlice(project, front, "S1");
      assert.match(reportOf(project, front), /R2 {2}pending \(S1 closed at [0-9a-f]{8}, S2 unknown, .*back does not hold this plan\)/u);
      approve(back, plan, front);
      closeSlice(project, back, "S2");
      assert.equal(rowStatesOf(project, front)["R2"], "delivered");
      assert.equal(rowStatesOf(project, back)["R2"], "delivered");
    });
  });

  test("a plan without a table adds nothing to the report", () => {
    withTwoRepositories((project) => {
      const { sandbox, front } = project;
      approve(front, planWith("Nothing arrived decided."));
      assert.doesNotMatch(reportOf(project, front), /decided rows/u);
      assert.equal("decided" in JSON.parse(sandbox.run(CLI_SUBJECT, ["report", "--json"], { cwd: front }).stdout), false);
    });
  });

  test("a held plan whose files are gone is reported as unreadable, never as a plan without rows", () => {
    withTwoRepositories((project) => {
      const { sandbox, front } = project;
      approve(front, planWith(DECIDED_TABLE));
      const current = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "get", "plan_current_file"], { cwd: front }).stdout.trim();
      rmSync(current);
      assert.match(reportOf(project, front), /decided rows {2}unreadable: current plan is missing or unsafe/u);
    });
  });
});
