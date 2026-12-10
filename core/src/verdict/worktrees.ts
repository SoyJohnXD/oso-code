import path from "node:path";
import { gitIn, gitOutputIn } from "./git.ts";

export type ListedWorktree = Readonly<{ path: string; branch: string | undefined }>;

export type WorktreeListing = Readonly<{ worktrees: readonly ListedWorktree[] }> | Readonly<{ failure: string }>;

export type MainCheckoutState = Readonly<{ start: string | null; branch: string | null; checkout: string | null }>;

export function worktreeListingIn(cwd: string, repositoryOptions: readonly string[] = []): WorktreeListing {
  const listing = gitIn(cwd, [...repositoryOptions, "worktree", "list", "--porcelain"]);
  if (!listing.succeeded) return { failure: `git worktree list failed in ${cwd}: ${listing.message}` };
  return { worktrees: listedWorktreesOf(listing.stdout) };
}

export function checkoutRootOf(cwd: string): string | null {
  return gitOutputIn(cwd, ["rev-parse", "--show-toplevel"]);
}

export function checkoutStateOf(cwd: string): MainCheckoutState {
  const toplevel = checkoutRootOf(cwd);
  if (toplevel === null) return { start: null, branch: null, checkout: null };
  return {
    checkout: toplevel,
    start: gitOutputIn(toplevel, ["rev-parse", "HEAD"]),
    branch: gitOutputIn(toplevel, ["symbolic-ref", "--short", "-q", "HEAD"]),
  };
}

const LOCAL_BRANCH_PREFIX = "refs/heads/";

export type RecordedRun = Readonly<{ checkout?: string | null; branch: string | null }>;

export function runCheckoutOf(worktrees: readonly ListedWorktree[], run: RecordedRun | undefined): ListedWorktree | undefined {
  if (run?.checkout !== undefined && run.checkout !== null) {
    const recorded = path.resolve(run.checkout);
    return worktrees.find((worktree) => path.resolve(worktree.path) === recorded);
  }
  const onBranch = run === undefined || run.branch === null ? undefined : worktrees.find((worktree) => worktree.branch === `${LOCAL_BRANCH_PREFIX}${run.branch}`);
  return onBranch ?? worktrees[0];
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
