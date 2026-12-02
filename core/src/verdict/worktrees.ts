import { gitIn, gitOutputIn } from "./git.ts";

export type ListedWorktree = Readonly<{ path: string; branch: string | undefined }>;

export type WorktreeListing = Readonly<{ worktrees: readonly ListedWorktree[] }> | Readonly<{ failure: string }>;

export type MainCheckoutState = Readonly<{ start: string | null; branch: string | null }>;

export function worktreeListingIn(cwd: string, repositoryOptions: readonly string[] = []): WorktreeListing {
  const listing = gitIn(cwd, [...repositoryOptions, "worktree", "list", "--porcelain"]);
  if (!listing.succeeded) return { failure: `git worktree list failed in ${cwd}: ${listing.message}` };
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
