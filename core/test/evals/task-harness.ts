import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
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

export const EVAL_TASKS = ["a", "b", "c", "d", "f", "h"];

export const INVERTED_TASKS = ["e"];

export type CheckRun = Readonly<{ status: number | null; output: string }>;

export type TaskGrading = Readonly<{ onFixture: CheckRun; onReference: CheckRun }>;

export function gradeTask(task: string): TaskGrading {
  const taskDir = path.join(TASKS_DIR, task);
  const work = mkdtempSync(path.join(tmpdir(), `oso-task-${task}-`));
  try {
    cpSync(path.join(taskDir, "fixture"), work, { recursive: true });
    cpSync(path.join(taskDir, "checks"), path.join(work, "checks"), { recursive: true });
    git(work, "init", "--quiet", "-b", "main");
    commitAll(work, "chore: fixture");
    const onFixture = runCheck(work);
    cpSync(path.join(taskDir, "reference"), work, { recursive: true });
    commitAll(work, "feat: reference solution");
    return { onFixture, onReference: runCheck(work) };
  } finally {
    rmSync(work, { recursive: true, force: true });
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

function runCheck(work: string): CheckRun {
  const run = spawnSync(process.execPath, ["--experimental-strip-types", path.join("checks", "check.ts")], {
    cwd: work,
    encoding: "utf8",
  });
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}
