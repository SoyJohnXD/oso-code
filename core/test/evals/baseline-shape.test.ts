import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { OUTCOMES } from "../../../evals/lib/run-task.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { EVAL_TASKS, INVERTED_TASKS } from "./task-harness.ts";

const BASELINES = path.join(repositoryRoot, "evals", "baselines");
const RUNS_PER_TASK = 2;

type Baseline = Readonly<{
  sha: string;
  model: string;
  cli_version: string;
  partial: boolean;
  runs: readonly Readonly<{ task: string; run: number; outcome: string }>[];
}>;

function tasksPresentAt(sha: string): readonly string[] {
  const listing = spawnSync("git", ["ls-tree", "-d", "--name-only", sha, "evals/tasks/"], { cwd: repositoryRoot, encoding: "utf8" });
  assert.equal(listing.status, 0, listing.stderr);
  return listing.stdout.split("\n").map((entry) => path.basename(entry));
}

function newestBaseline(): Readonly<{ file: string; text: string }> {
  const files = readdirSync(BASELINES)
    .filter((name) => name.endsWith(".json"))
    .sort();
  assert.ok(files.length > 0, `no baseline under ${BASELINES}`);
  const file = files[files.length - 1] as string;
  return { file, text: readFileSync(path.join(BASELINES, file), "utf8") };
}

test("the newest committed baseline is a complete two-run measurement of every execution task its sha carried, named by its sha, orchestrator model and CLI version", () => {
  const { file, text } = newestBaseline();
  const baseline = JSON.parse(text) as Baseline;
  assert.match(baseline.sha, /^[0-9a-f]{40}$/);
  assert.ok(file.endsWith(`-${baseline.sha.slice(0, 7)}.json`), `${file} does not name sha ${baseline.sha}`);
  assert.match(baseline.model, /^claude-[a-z]+-\d+(-\d+)?$/);
  assert.match(baseline.cli_version, /\d+\.\d+\.\d+/);
  assert.equal(baseline.partial, false);
  const tasksAtSha = tasksPresentAt(baseline.sha);
  const measuredTasks = [
    ...EVAL_TASKS.filter((task) => tasksAtSha.includes(task)),
    ...INVERTED_TASKS.filter((task) => baseline.runs.some((run) => run.task === task)),
  ];
  assert.ok(measuredTasks.length > 0, `no execution task existed at ${baseline.sha}`);
  const recordedTasks = [...new Set(baseline.runs.map((run) => run.task))];
  for (const task of measuredTasks) assert.ok(recordedTasks.includes(task), `task ${task} existed at ${baseline.sha} and was not measured`);
  assert.equal(baseline.runs.length, recordedTasks.length * RUNS_PER_TASK);
  for (const task of recordedTasks) {
    assert.equal(baseline.runs.filter((run) => run.task === task).length, RUNS_PER_TASK, `task ${task}`);
  }
  for (const run of baseline.runs) assert.ok((OUTCOMES as readonly string[]).includes(run.outcome), `${run.task}-${run.run}: ${run.outcome}`);
});

test("the newest committed baseline carries no OAuth token", () => {
  assert.doesNotMatch(newestBaseline().text, /sk-ant-/);
});
