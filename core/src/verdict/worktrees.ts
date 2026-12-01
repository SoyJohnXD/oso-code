import { spawnSync } from "node:child_process";

export type ListedWorktree = Readonly<{ path: string; branch: string | undefined }>;

export type WorktreeListing = Readonly<{ worktrees: readonly ListedWorktree[] }> | Readonly<{ failure: string }>;

export type MainCheckoutState = Readonly<{ start: string | null; branch: string | null }>;

export type GitRun = Readonly<{ succeeded: boolean; stdout: string; message: string }>;

export function gitIn(directory: string, argv: readonly string[]): GitRun {
  const run = spawnSync("git", ["-C", directory, ...argv], { encoding: "utf8" });
  if (run.error !== undefined) return { succeeded: false, stdout: "", message: run.error.message };
  return { succeeded: run.status === 0, stdout: run.stdout, message: `${run.stdout}\n${run.stderr}`.trim() };
}

export function worktreeListingIn(cwd: string): WorktreeListing {
  const listing = gitIn(cwd, ["worktree", "list", "--porcelain"]);
  if (!listing.succeeded) return { failure: listing.message };
  return { worktrees: listedWorktreesOf(listing.stdout) };
}

export function mainCheckoutStateOf(cwd: string): MainCheckoutState {
  const listing = worktreeListingIn(cwd);
  const main = "failure" in listing ? undefined : listing.worktrees[0];
  if (main === undefined) return { start: null, branch: null };
  return {
    start: gitOutputIn(main.path, ["rev-parse", "HEAD"]),
    branch: gitOutputIn(main.path, ["symbolic-ref", "--short", "-q", "HEAD"]),
  };
}

export function gitOutputIn(directory: string, argv: readonly string[]): string | null {
  const run = gitIn(directory, argv);
  if (!run.succeeded) return null;
  const output = run.stdout.trim();
  return output === "" ? null : output;
}

function listedWorktreesOf(porcelain: string): ListedWorktree[] {
  return porcelain
    .split(/\n\n+/)
    .map((block) => block.split("\n"))
    .flatMap((lines) => {
      const worktree = lines.find((line) => line.startsWith("worktree "));
      const branch = lines.find((line) => line.startsWith("branch "));
      return worktree === undefined ? [] : [{ path: worktree.slice("worktree ".length), branch: branch?.slice("branch ".length) }];
    });
}
