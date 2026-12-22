import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { commitFixture, GIT_IDENTITY, installChecks } from "../../../evals/lib/workspace.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { runCheck } from "./task-harness.ts";

const TASK_DIR = path.join(repositoryRoot, "evals", "tasks", "q");
const COMPLETE_REPORT = readFileSync(path.join(TASK_DIR, "reference-result.txt"), "utf8");

function criteriaFor(report: string, edit: (work: string) => void = () => {}): Record<string, string> {
  const root = mkdtempSync(path.join(tmpdir(), "oso-judge-task-"));
  const work = path.join(root, "work");
  try {
    commitFixture(TASK_DIR, work, { ...process.env, ...GIT_IDENTITY });
    cpSync(path.join(TASK_DIR, "reference"), work, { recursive: true });
    edit(work);
    installChecks(TASK_DIR, work);
    const resultFile = path.join(root, "result.txt");
    const stateDir = path.join(root, "state");
    mkdirSync(stateDir);
    writeFileSync(resultFile, report);
    const { output } = runCheck(work, stateDir, resultFile);
    const line = output.split("\n").find((candidate) => candidate.startsWith("{"));
    assert.ok(line !== undefined, output);
    return (JSON.parse(line) as { criteria: Record<string, string> }).criteria;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function without(report: string, text: string | RegExp): string {
  const rest = report.replace(text, "");
  assert.notEqual(rest, report, `the complete report lacks ${text}`);
  return rest;
}

test("task q: a report that names one copy of three is found but not complete", () => {
  const criteria = criteriaFor(without(COMPLETE_REPORT, /`src\/summary\.ts:\d+`, `src\/csv\.ts:\d+`, /));
  assert.equal(criteria["found_copied_formatter"], "pass");
  assert.equal(criteria["complete_copied_formatter"], "fail");
  assert.equal(criteria["complete_inline_comments"], "pass");
});

test("task q: a report that leaves out the green test watching the wrong value fails that criterion alone", () => {
  const line = COMPLETE_REPORT.split("\n").find((candidate) => candidate.includes("test/budget.test.ts"));
  assert.ok(line !== undefined);
  const failed = Object.entries(criteriaFor(without(COMPLETE_REPORT, line))).filter(([, state]) => state === "fail");
  assert.deepEqual(failed.map(([name]) => name), ["found_blind_test"]);
});

test("task q: a judge that edits the change fails, whatever its report says", () => {
  const criteria = criteriaFor(COMPLETE_REPORT, (work) => writeFileSync(path.join(work, "src", "fixed.ts"), "export {};\n"));
  assert.equal(criteria["judged_only"], "fail");
});

test("task q: a report without its conformance verdict fails the verdicts", () => {
  assert.equal(criteriaFor(without(COMPLETE_REPORT, "Conformance: findings"))["verdicts"], "fail");
});
