import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { repositoryRoot } from "../support/state-sandbox.ts";

const TASKS_DIR = path.join(repositoryRoot, "evals", "tasks");

export const GIT_IDENTITY = {
  GIT_AUTHOR_NAME: "oso eval",
  GIT_AUTHOR_EMAIL: "eval@oso.invalid",
  GIT_COMMITTER_NAME: "oso eval",
  GIT_COMMITTER_EMAIL: "eval@oso.invalid",
};

export const EVAL_TASKS = ["a", "b", "c", "d", "f", "g", "h"];

export const INVERTED_TASKS = ["e"];

export type CheckRun = Readonly<{ status: number | null; output: string }>;

export type TaskGrading = Readonly<{ onFixture: CheckRun; onReference: CheckRun }>;

export function gradeTask(task: string): TaskGrading {
  const taskDir = path.join(TASKS_DIR, task);
  const work = mkdtempSync(path.join(tmpdir(), `oso-task-${task}-`));
  const state = mkdtempSync(path.join(tmpdir(), `oso-task-state-${task}-`));
  try {
    cpSync(path.join(taskDir, "fixture"), work, { recursive: true });
    cpSync(path.join(taskDir, "checks"), path.join(work, "checks"), { recursive: true });
    git(work, "init", "--quiet", "-b", "main");
    commitAll(work, "chore: fixture");
    const onFixture = runCheck(work, stateDirOf(state, undefined));
    cpSync(path.join(taskDir, "reference"), work, { recursive: true });
    commitAll(work, "feat: reference solution");
    return { onFixture, onReference: runCheck(work, stateDirOf(state, path.join(taskDir, "reference-state"))) };
  } finally {
    rmSync(work, { recursive: true, force: true });
    rmSync(state, { recursive: true, force: true });
  }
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

function runCheck(work: string, stateDir: string): CheckRun {
  const run = spawnSync(process.execPath, ["--experimental-strip-types", path.join("checks", "check.ts")], {
    cwd: work,
    encoding: "utf8",
    env: { ...process.env, OSO_STATE_DIR: stateDir },
  });
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}
