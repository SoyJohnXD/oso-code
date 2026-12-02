import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { SESSION_MODEL } from "../../../evals/lib/run-task.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";

const BASELINES = path.join(repositoryRoot, "evals", "baselines");
const TASKS = ["a", "b", "c", "d"];
const RUNS_PER_TASK = 2;
const OUTCOMES = ["pass", "fail", "timeout", "budget", "tampered", "error"];

type Baseline = Readonly<{
  sha: string;
  model: string;
  cli_version: string;
  partial: boolean;
  runs: readonly Readonly<{ task: string; run: number; outcome: string }>[];
}>;

function newestBaseline(): Readonly<{ file: string; text: string }> {
  const files = readdirSync(BASELINES)
    .filter((name) => name.endsWith(".json"))
    .sort();
  assert.ok(files.length > 0, `no baseline under ${BASELINES}`);
  const file = files[files.length - 1] as string;
  return { file, text: readFileSync(path.join(BASELINES, file), "utf8") };
}

test("the newest committed baseline is a complete 4x2 measurement named by its sha, model and CLI version", () => {
  const { file, text } = newestBaseline();
  const baseline = JSON.parse(text) as Baseline;
  assert.match(baseline.sha, /^[0-9a-f]{40}$/);
  assert.ok(file.endsWith(`-${baseline.sha.slice(0, 7)}.json`), `${file} does not name sha ${baseline.sha}`);
  assert.equal(baseline.model, SESSION_MODEL);
  assert.match(baseline.cli_version, /\d+\.\d+\.\d+/);
  assert.equal(baseline.partial, false);
  assert.equal(baseline.runs.length, TASKS.length * RUNS_PER_TASK);
  for (const task of TASKS) {
    assert.equal(baseline.runs.filter((run) => run.task === task).length, RUNS_PER_TASK, `task ${task}`);
  }
  for (const run of baseline.runs) assert.ok(OUTCOMES.includes(run.outcome), `${run.task}-${run.run}: ${run.outcome}`);
});

test("the newest committed baseline carries no OAuth token", () => {
  assert.doesNotMatch(newestBaseline().text, /sk-ant-/);
});
