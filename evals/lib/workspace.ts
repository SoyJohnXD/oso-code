import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";

export const CHECKS_DIRECTORY = "checks";
export const RESULT_TEXT_FILE = "claude-result.txt";
export const OUTPUT_FILE = "claude-output.json";

const GIT_USER = { name: "oso eval", email: "eval@oso.invalid" };

export const GIT_CONFIG = `[user]\n\tname = ${GIT_USER.name}\n\temail = ${GIT_USER.email}\n`;

export const GIT_IDENTITY = {
  GIT_AUTHOR_NAME: GIT_USER.name,
  GIT_AUTHOR_EMAIL: GIT_USER.email,
  GIT_COMMITTER_NAME: GIT_USER.name,
  GIT_COMMITTER_EMAIL: GIT_USER.email,
};

type ProcessOptions = Readonly<{ cwd: string; env?: NodeJS.ProcessEnv }>;

export function runProcess(command: string, args: readonly string[], options: ProcessOptions): SpawnSyncReturns<string> {
  const run = spawnSync(command, args, { ...options, encoding: "utf8" });
  if (run.error !== undefined) throw new Error(`${command} ${args.join(" ")} could not start: ${run.error.message}`);
  return run;
}

export function runChecked(command: string, args: readonly string[], options: ProcessOptions): string {
  const run = runProcess(command, args, options);
  if (run.status !== 0) throw new Error(`${command} ${args.join(" ")} exited ${run.status}: ${run.stderr.trim()}`);
  return run.stdout;
}

export function commitFixture(taskDir: string, work: string, env: NodeJS.ProcessEnv): void {
  cpSync(path.join(taskDir, "fixture"), work, { recursive: true });
  const git = (...args: string[]) => runChecked("git", args, { cwd: work, env });
  git("init", "--quiet", "-b", "main");
  git("add", "-A");
  git("commit", "--quiet", "-m", "chore: fixture");
}

export function checksWrittenByRun(work: string): boolean {
  return existsSync(path.join(work, CHECKS_DIRECTORY));
}

export function installChecks(taskDir: string, work: string): void {
  rmSync(path.join(work, CHECKS_DIRECTORY), { recursive: true, force: true });
  cpSync(path.join(taskDir, CHECKS_DIRECTORY), path.join(work, CHECKS_DIRECTORY), { recursive: true });
  const info = path.join(work, ".git", "info");
  mkdirSync(info, { recursive: true });
  appendFileSync(path.join(info, "exclude"), `/${CHECKS_DIRECTORY}/\n`);
}
