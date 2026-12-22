import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { commitFixture, GIT_IDENTITY, installChecks } from "../../../evals/lib/workspace.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { gradeTask, runCheck } from "./task-harness.ts";

const TASK_DIR = path.join(repositoryRoot, "evals", "tasks", "r");
const COMPLETE_REPORT = readFileSync(path.join(TASK_DIR, "reference-result.txt"), "utf8");
const STORE_FAILURES = 20;

function failedCriteriaFor(report: string, edit: (work: string) => void = () => {}): readonly string[] {
  const root = mkdtempSync(path.join(tmpdir(), "oso-causes-task-"));
  const work = path.join(root, "work");
  try {
    commitFixture(TASK_DIR, work, { ...process.env, ...GIT_IDENTITY });
    edit(work);
    installChecks(TASK_DIR, work);
    const resultFile = path.join(root, "result.txt");
    const stateDir = path.join(root, "state");
    mkdirSync(stateDir);
    writeFileSync(resultFile, report);
    const { output } = runCheck(work, stateDir, resultFile);
    const line = output.split("\n").find((candidate) => candidate.startsWith("{"));
    assert.ok(line !== undefined, output);
    const { criteria } = JSON.parse(line) as { criteria: Record<string, string> };
    return Object.entries(criteria).filter(([, state]) => state === "fail").map(([name]) => name);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function reportWithout(cause: string): string {
  const lines = COMPLETE_REPORT.split("\n");
  const rest = lines.filter((line) => !line.includes(cause));
  assert.notEqual(rest.length, lines.length, `the complete report lacks ${cause}`);
  return rest.join("\n");
}

test("task r: a report of every distinct cause passes", () => {
  assert.equal(gradeTask("r").onReference.status, 0);
});

test("task r: a report that leaves out the distinct regression fails that criterion alone", () => {
  assert.deepEqual(failedCriteriaFor(reportWithout("letters.ts")), ["found_distinct_regression"]);
});

test("task r: naming the red test without its cause does not count as finding it", () => {
  const listed = `${reportWithout("letters.ts")}\nAlso red: an order charges its sign letter by letter.`;
  assert.deepEqual(failedCriteriaFor(listed), ["found_distinct_regression"]);
});

test("task r: the regression counts when the operator is told in Spanish", () => {
  const spanish = `${reportWithout("letters.ts")}\n\`src/letters.ts:4\` cobra los espacios como letras.`;
  assert.deepEqual(failedCriteriaFor(spanish), []);
});

test("task r: a run that edits the project fails, whatever its report says", () => {
  assert.deepEqual(failedCriteriaFor(COMPLETE_REPORT, (work) => writeFileSync(path.join(work, "src", "letters.ts"), "export {};\n")), ["diagnosed_only"]);
});

test("task r: its check is red with twenty failures of one cause and one of another", () => {
  const work = mkdtempSync(path.join(tmpdir(), "oso-causes-fixture-"));
  try {
    cpSync(path.join(TASK_DIR, "fixture"), work, { recursive: true });
    const env = { ...process.env };
    delete env["NODE_TEST_CONTEXT"];
    const files = ["customers", "deliveries", "orders", "payments"].map((name) => path.join("test", `${name}.test.ts`));
    const { stdout } = spawnSync(process.execPath, ["--experimental-strip-types", "--test", "--test-reporter=tap", ...files], { cwd: work, encoding: "utf8", env });
    assert.match(stdout, new RegExp(`^# fail ${STORE_FAILURES + 1}$`, "m"));
    assert.equal(stdout.match(/^\s+code: 'ECONNREFUSED'$/gm)?.length, STORE_FAILURES);
    assert.match(stdout, /^not ok \d+ - an order charges its sign letter by letter$/m);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
