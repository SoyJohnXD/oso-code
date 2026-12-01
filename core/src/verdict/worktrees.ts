import { spawnSync } from "node:child_process";

export type ListedWorktree = Readonly<{ path: string; branch: string | undefined }>;

export type WorktreeListing = Readonly<{ worktrees: readonly ListedWorktree[] }> | Readonly<{ failure: string }>;

export type MainCheckoutState = Readonly<{ start: string | null; branch: string | null }>;

export function worktreeListingIn(cwd: string): WorktreeListing {
  const listing = spawnSync("git", ["-C", cwd, "worktree", "list", "--porcelain"], { encoding: "utf8" });
  if (listing.error !== undefined || listing.status !== 0) {
    return { failure: listing.error?.message ?? listing.stderr.trim() };
  }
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

function gitOutputIn(directory: string, argv: readonly string[]): string | null {
  const run = spawnSync("git", ["-C", directory, ...argv], { encoding: "utf8" });
  if (run.error !== undefined || run.status !== 0) return null;
  const output = run.stdout.trim();
  return output === "" ? null : output;
}
