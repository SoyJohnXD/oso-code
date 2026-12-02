import type { WaveRecord } from "./wave.ts";
import { gitIn, gitReadIn } from "./git.ts";
import { type ListedWorktree, worktreeListingIn } from "./worktrees.ts";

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
  if ("failure" in listing) return { refusal: listing.failure };
  const main = listing.worktrees[0]?.path;
  if (main === undefined) return { refusal: `git lists no worktree in ${cwd}` };
  const toplevel = gitReadIn(cwd, ["rev-parse", "--show-toplevel"]);
  if (toplevel.kind === "failed") return gitFailureRefusal("rev-parse --show-toplevel", cwd, toplevel.message);
  if (toplevel.kind === "absent" || toplevel.value !== main) return { refusal: `${cwd} is not the main checkout ${main}` };
  const head = gitReadIn(main, ["symbolic-ref", "--short", "-q", "HEAD"]);
  if (head.kind === "failed") return gitFailureRefusal("symbolic-ref HEAD", main, head.message);
  if (head.kind === "absent") return { refusal: "the main checkout's HEAD is detached" };
  if (head.value !== branch) return { refusal: `the main checkout is on ${head.value}, not ${branch}` };
  const descends = isAncestor(main, start, "HEAD");
  if (typeof descends !== "boolean") return descends;
  if (!descends) return { refusal: `the main checkout's HEAD does not descend from the wave start ${start}` };
  const merging = gitReadIn(main, ["rev-parse", "-q", "--verify", "MERGE_HEAD"]);
  if (merging.kind === "failed") return gitFailureRefusal("rev-parse --verify MERGE_HEAD", main, merging.message);
  if (merging.kind === "value") return { refusal: "a merge is in progress in the main checkout" };
  return uncommittedRefusalOf(main, "the main checkout") ?? { main, worktrees: listing.worktrees };
}

function memberPlacementOf(main: string, start: string, { slice, branch }: WaveMember, worktrees: readonly ListedWorktree[]): MemberPlacement {
  const read = gitReadIn(main, ["rev-parse", "-q", "--verify", `refs/heads/${branch}`]);
  if (read.kind === "failed") return gitFailureRefusal(`rev-parse --verify refs/heads/${branch}`, main, read.message);
  if (read.kind === "absent") return { refusal: `slice ${slice} has no branch ${branch}` };
  const tip = read.value;
  const descends = isAncestor(main, start, tip);
  if (typeof descends !== "boolean") return descends;
  if (!descends) return { refusal: `${branch} does not descend from the wave start ${start}` };
  if (tip === start) return { refusal: `${branch} holds no commit past the wave start` };
  const merged = isAncestor(main, tip, "HEAD");
  if (typeof merged !== "boolean") return merged;
  if (merged) return { alreadyIn: true };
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
  if (!listed.succeeded) return gitFailureRefusal("for-each-ref", main, listed.message);
  const candidates = listed.stdout
    .split("\n")
    .filter((ref) => ref.startsWith(prefix) && !ref.slice(prefix.length).includes("/"))
    .map((ref) => ref.slice("refs/heads/".length))
    .filter((branch) => !members.some((member) => member.branch === branch));
  for (const branch of candidates) {
    const merged = isAncestor(main, branch, "HEAD");
    if (typeof merged !== "boolean") return merged;
    if (!merged) return { refusal: `${branch} is not merged and is not a slice of ${wave}` };
  }
  return undefined;
}

function gitFailureRefusal(command: string, directory: string, message: string): Refusal {
  return { refusal: `git ${command} failed in ${directory}: ${message}` };
}

function worktreesHolding(worktrees: readonly ListedWorktree[], branch: string): readonly ListedWorktree[] {
  return worktrees.filter((worktree) => worktree.branch === `refs/heads/${branch}`);
}

function uncommittedRefusalOf(directory: string, owner: string): Refusal | undefined {
  const status = gitIn(directory, ["status", "--porcelain"]);
  if (!status.succeeded) return gitFailureRefusal("status --porcelain", directory, status.message);
  return status.stdout === "" ? undefined : { refusal: `${owner} has uncommitted changes` };
}

function isAncestor(main: string, ancestor: string, descendant: string): boolean | Refusal {
  const run = gitIn(main, ["merge-base", "--is-ancestor", ancestor, descendant]);
  if (run.succeeded) return true;
  if (run.message === "") return false;
  return gitFailureRefusal(`merge-base --is-ancestor ${ancestor} ${descendant}`, main, run.message);
}
