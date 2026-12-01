import type { WaveRecord } from "./wave.ts";
import { gitIn, gitOutputIn, type ListedWorktree, worktreeListingIn } from "./worktrees.ts";

type IntegrationTarget = Readonly<{ cwd: string; change: string; wave: string }>;

export type WaveMember = Readonly<{ slice: string; branch: string }>;

type StandingWorktree = Readonly<{ slice: string; path: string }>;

export type IntegrationPlan = Readonly<{
  main: string;
  start: string;
  members: readonly WaveMember[];
  pending: readonly WaveMember[];
  alreadyIn: readonly WaveMember[];
  standing: readonly StandingWorktree[];
}>;

type Refusal = Readonly<{ refusal: string }>;

type RecordedStart = Readonly<{ start: string; branch: string; members: readonly WaveMember[] }>;

type MainCheckout = Readonly<{ main: string; worktrees: readonly ListedWorktree[] }>;

type MemberPlacement = Readonly<{ alreadyIn: boolean }> | Refusal;

export function integrationPlanOf(target: IntegrationTarget, record: WaveRecord | undefined): IntegrationPlan | Refusal {
  const recorded = recordedStartOf(target, record);
  if ("refusal" in recorded) return recorded;
  const checkout = mainCheckoutOf(target.cwd, recorded);
  if ("refusal" in checkout) return checkout;
  const { main, worktrees } = checkout;
  const { start, members } = recorded;
  const pending: WaveMember[] = [];
  const alreadyIn: WaveMember[] = [];
  for (const member of members) {
    const placement = memberPlacementOf(main, start, member, worktrees);
    if ("refusal" in placement) return placement;
    (placement.alreadyIn ? alreadyIn : pending).push(member);
  }
  const foreign = foreignBranchRefusalOf(main, target, members);
  if (foreign !== undefined) return foreign;
  const standing = members.flatMap(({ slice, branch }) =>
    worktreesHolding(worktrees, branch).map((worktree) => ({ slice, path: worktree.path })),
  );
  return { main, start, members, pending, alreadyIn, standing };
}

function recordedStartOf({ change, wave }: IntegrationTarget, record: WaveRecord | undefined): RecordedStart | Refusal {
  if (record === undefined) return { refusal: `no ${wave} was started` };
  if (record.change !== null && record.change !== change) {
    return { refusal: `${wave} was started for change ${record.change}, not ${change}` };
  }
  if (record.start === null || record.branch === null) return { refusal: `${wave} records no start commit or branch` };
  const members = record.slices.map(({ slice }) => ({ slice, branch: `oso/${change}/${slice}` }));
  return { start: record.start, branch: record.branch, members };
}

function mainCheckoutOf(cwd: string, { start, branch }: RecordedStart): MainCheckout | Refusal {
  const listing = worktreeListingIn(cwd);
  if ("failure" in listing) return { refusal: `git worktree list failed in ${cwd}: ${listing.failure}` };
  const main = listing.worktrees[0]?.path;
  if (main === undefined) return { refusal: `git lists no worktree in ${cwd}` };
  if (gitOutputIn(cwd, ["rev-parse", "--show-toplevel"]) !== main) return { refusal: `${cwd} is not the main checkout ${main}` };
  const head = gitOutputIn(main, ["symbolic-ref", "--short", "-q", "HEAD"]);
  if (head === null) return { refusal: "the main checkout's HEAD is detached" };
  if (head !== branch) return { refusal: `the main checkout is on ${head}, not ${branch}` };
  if (!isAncestor(main, start, "HEAD")) return { refusal: `the main checkout's HEAD does not descend from the wave start ${start}` };
  if (gitIn(main, ["rev-parse", "-q", "--verify", "MERGE_HEAD"]).succeeded) {
    return { refusal: "a merge is in progress in the main checkout" };
  }
  return uncommittedRefusalOf(main, "the main checkout") ?? { main, worktrees: listing.worktrees };
}

function memberPlacementOf(main: string, start: string, { slice, branch }: WaveMember, worktrees: readonly ListedWorktree[]): MemberPlacement {
  const tip = gitOutputIn(main, ["rev-parse", "-q", "--verify", `refs/heads/${branch}`]);
  if (tip === null) return { refusal: `slice ${slice} has no branch ${branch}` };
  if (!isAncestor(main, start, tip)) return { refusal: `${branch} does not descend from the wave start ${start}` };
  if (tip === start) return { refusal: `${branch} holds no commit past the wave start` };
  if (isAncestor(main, tip, "HEAD")) return { alreadyIn: true };
  const holding = worktreesHolding(worktrees, branch);
  const [worktree] = holding;
  if (holding.length !== 1 || worktree === undefined) {
    return { refusal: `${holding.length} worktrees hold ${branch}, and exactly one must` };
  }
  return uncommittedRefusalOf(worktree.path, `the worktree of slice ${slice}`) ?? { alreadyIn: false };
}

function foreignBranchRefusalOf(main: string, { change, wave }: IntegrationTarget, members: readonly WaveMember[]): Refusal | undefined {
  const prefix = `refs/heads/oso/${change}/`;
  const listed = gitIn(main, ["for-each-ref", "--format=%(refname)", prefix]);
  if (!listed.succeeded) return { refusal: `git for-each-ref failed in the main checkout: ${listed.message}` };
  const foreign = listed.stdout
    .split("\n")
    .filter((ref) => ref.startsWith(prefix) && !ref.slice(prefix.length).includes("/"))
    .map((ref) => ref.slice("refs/heads/".length))
    .find((branch) => !members.some((member) => member.branch === branch) && !isAncestor(main, branch, "HEAD"));
  return foreign === undefined ? undefined : { refusal: `${foreign} is not merged and is not a slice of ${wave}` };
}

function worktreesHolding(worktrees: readonly ListedWorktree[], branch: string): readonly ListedWorktree[] {
  return worktrees.filter((worktree) => worktree.branch === `refs/heads/${branch}`);
}

function uncommittedRefusalOf(directory: string, owner: string): Refusal | undefined {
  const status = gitIn(directory, ["status", "--porcelain"]);
  if (!status.succeeded) return { refusal: `git status failed in ${owner}: ${status.message}` };
  return status.stdout === "" ? undefined : { refusal: `${owner} has uncommitted changes` };
}

function isAncestor(main: string, ancestor: string, descendant: string): boolean {
  return gitIn(main, ["merge-base", "--is-ancestor", ancestor, descendant]).succeeded;
}
