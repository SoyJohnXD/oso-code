import { spawnSync } from "node:child_process";

export type GitRun = Readonly<{ succeeded: boolean; stdout: string; message: string }>;

export type GitRead = Readonly<{ kind: "value"; value: string }> | Readonly<{ kind: "absent" }> | Readonly<{ kind: "failed"; message: string }>;

export function gitIn(directory: string, argv: readonly string[]): GitRun {
  const run = spawnSync("git", ["-C", directory, ...argv], { encoding: "utf8" });
  if (run.error !== undefined) return { succeeded: false, stdout: "", message: run.error.message };
  return { succeeded: run.status === 0, stdout: run.stdout, message: `${run.stdout}\n${run.stderr}`.trim() };
}

export function gitReadIn(directory: string, argv: readonly string[]): GitRead {
  const run = gitIn(directory, argv);
  if (!run.succeeded) return run.message === "" ? { kind: "absent" } : { kind: "failed", message: run.message };
  const value = run.stdout.trim();
  return value === "" ? { kind: "absent" } : { kind: "value", value };
}

export function gitOutputIn(directory: string, argv: readonly string[]): string | null {
  const read = gitReadIn(directory, argv);
  return read.kind === "value" ? read.value : null;
}

export type ChangedPath = Readonly<{ path: string; untracked: boolean }>;

export function changedPathsIn(directory: string, pathspecs: readonly string[]): readonly ChangedPath[] | Readonly<{ failure: string }> {
  const argv = ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", ...pathspecs];
  const run = gitIn(directory, argv);
  if (!run.succeeded) return { failure: `git ${argv.join(" ")} failed in ${directory}: ${run.message}` };
  return statusEntriesOf(run.stdout).map(({ path, index, worktree }) => ({ path, untracked: index === "?" && worktree === "?" }));
}

export type StatusEntry = Readonly<{ path: string; index: string; worktree: string }>;

export function statusEntriesOf(porcelainZ: string): readonly StatusEntry[] {
  return porcelainZ
    .split("\0")
    .filter((entry) => entry !== "")
    .map((entry) => ({ path: entry.slice(3), index: entry[0] ?? " ", worktree: entry[1] ?? " " }));
}
