import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PLANNING_GRADER, PLANNING_GRADER_ENV } from "../../../evals/lib/planning-grade.ts";
import { gradeScopeInRepo, readScopeSpec, type ScopeResult } from "../../../evals/lib/scope.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";

const TASKS_DIR = path.join(repositoryRoot, "evals", "tasks");

export const GIT_IDENTITY = {
  GIT_AUTHOR_NAME: "oso eval",
  GIT_AUTHOR_EMAIL: "eval@oso.invalid",
  GIT_COMMITTER_NAME: "oso eval",
  GIT_COMMITTER_EMAIL: "eval@oso.invalid",
};

export const INVERTED_TASKS = ["e"];

const SMOKE_TASK = "smoke";

export const PLANNING_TASKS = readdirSync(TASKS_DIR)
  .filter((task) => existsSync(path.join(TASKS_DIR, task, "operator-key.json")))
  .sort();

export const EVAL_TASKS = readdirSync(TASKS_DIR)
  .filter((task) => existsSync(path.join(TASKS_DIR, task, "checks", "check.ts")))
  .filter((task) => task !== SMOKE_TASK && !INVERTED_TASKS.includes(task) && !PLANNING_TASKS.includes(task))
  .sort();

export type CheckRun = Readonly<{ status: number | null; output: string }>;

export type TaskGrading = Readonly<{ onFixture: CheckRun; onReference: CheckRun }>;

export function gradeTask(task: string): TaskGrading {
  const taskDir = path.join(TASKS_DIR, task);
  const work = mkdtempSync(path.join(tmpdir(), `oso-task-${task}-`));
  const state = mkdtempSync(path.join(tmpdir(), `oso-task-state-${task}-`));
  try {
    seedFixture(taskDir, work);
    const onFixture = runCheck(work, stateDirOf(state, undefined), resultFileOf(state, "fixture", undefined));
    cpSync(path.join(taskDir, "reference"), work, { recursive: true });
    commitAll(work, "feat: reference solution");
    const referenceResult = path.join(taskDir, "reference-result.txt");
    return {
      onFixture,
      onReference: runCheck(work, stateDirOf(state, path.join(taskDir, "reference-state")), resultFileOf(state, "reference", existsSync(referenceResult) ? referenceResult : undefined)),
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
    rmSync(state, { recursive: true, force: true });
  }
}

export function gradePlanningRun(task: string, exchanges: readonly object[], built: Readonly<Record<string, string>> = {}, commit = false): CheckRun {
  const taskDir = path.join(TASKS_DIR, task);
  const work = mkdtempSync(path.join(tmpdir(), `oso-planning-${task}-`));
  const state = mkdtempSync(path.join(tmpdir(), `oso-planning-state-${task}-`));
  try {
    seedFixture(taskDir, work);
    for (const [file, content] of Object.entries(built)) {
      mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
      writeFileSync(path.join(work, file), content);
    }
    if (commit) commitAll(work, "feat: implementation");
    const log = path.join(state, "operator-log.jsonl");
    writeFileSync(log, exchanges.map((exchange) => `${JSON.stringify(exchange)}\n`).join(""));
    return runCheck(work, stateDirOf(state, undefined), resultFileOf(state, "planning", undefined), { OSO_EVAL_OPERATOR_LOG: log });
  } finally {
    rmSync(work, { recursive: true, force: true });
    rmSync(state, { recursive: true, force: true });
  }
}

export function scopeOfReference(task: string): ScopeResult | null {
  const taskDir = path.join(TASKS_DIR, task);
  const spec = readScopeSpec(taskDir);
  if (spec === null) return null;
  const work = mkdtempSync(path.join(tmpdir(), `oso-task-scope-${task}-`));
  try {
    seedFixture(taskDir, work);
    cpSync(path.join(taskDir, "reference"), work, { recursive: true });
    commitAll(work, "feat: reference solution");
    return gradeScopeInRepo(work, spec);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function seedFixture(taskDir: string, work: string): void {
  cpSync(path.join(taskDir, "fixture"), work, { recursive: true });
  cpSync(path.join(taskDir, "checks"), path.join(work, "checks"), { recursive: true });
  git(work, "init", "--quiet", "-b", "main");
  commitAll(work, "chore: fixture");
}

function git(cwd: string, ...args: string[]): void {
  const run = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...GIT_IDENTITY } });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")} exited ${run.status}: ${run.stderr}`);
}

function commitAll(cwd: string, message: string): void {
  git(cwd, "add", "-A");
  git(cwd, "commit", "--quiet", "-m", message);
}

function stateDirOf(state: string, seed: string | undefined): string {
  const stateDir = path.join(state, seed === undefined ? "empty" : "seeded");
  if (seed !== undefined && existsSync(seed)) cpSync(seed, stateDir, { recursive: true });
  else mkdirSync(stateDir);
  return stateDir;
}

function resultFileOf(state: string, name: string, seed: string | undefined): string {
  const file = path.join(state, `${name}-result.txt`);
  if (seed !== undefined) cpSync(seed, file);
  else writeFileSync(file, "");
  return file;
}

export function runCheck(work: string, stateDir: string, resultFile: string, extraEnv: Readonly<Record<string, string>> = {}): CheckRun {
  const run = spawnSync(process.execPath, ["--experimental-strip-types", path.join("checks", "check.ts")], {
    cwd: work,
    encoding: "utf8",
    env: { ...process.env, OSO_STATE_DIR: stateDir, OSO_EVAL_RESULT_FILE: resultFile, [PLANNING_GRADER_ENV]: PLANNING_GRADER, ...extraEnv },
  });
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}
