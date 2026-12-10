import path from "node:path";
import { collapsedWhitespace, wavesFileFor } from "../state/store.ts";
import { gitIn, gitReadIn, statusEntriesOf } from "../verdict/git.ts";
import { memberGreenReceipt, openWindowSliceOf } from "../verdict/receipt.ts";
import { verdictsFileFor } from "../verdict/record.ts";
import { isGeneratedOutput, memberBranchLabel, type WaveRecord, type WaveSlice } from "../verdict/wave.ts";
import { type RecordedRun, runCheckoutOf, worktreeListingIn } from "../verdict/worktrees.ts";
import { armedWaveIn, isMemberBranch } from "./wave-membership.ts";

export type CommitPlace = Readonly<{ cwd: string; repositoryOptions: readonly string[] }>;

export type IndexReading = "final" | "pending";

export type IntegrationVerdict = Readonly<{ kind: "admitted" }> | Readonly<{ kind: "unadmitted"; reason: string | undefined }>;

type BoundWindow = Readonly<{ wave: WaveRecord; member: WaveSlice }>;

type CommitSite = Readonly<{ tree: string; main: string; branch: string | undefined }>;

type PendingPaths = Readonly<{ staged: readonly string[]; pending: readonly string[] }>;

type MemberBranch = Readonly<{ slice: string; branch: string; tip: string }>;

type Failure = Readonly<{ failure: string }>;

const ADMITTED: IntegrationVerdict = { kind: "admitted" };
const NOT_AN_INTEGRATION_COMMIT: IntegrationVerdict = { kind: "unadmitted", reason: undefined };

export function windowMembershipRefusal(stateFile: string, stateContent: string, place: CommitPlace): string | undefined {
  const bound = boundWindowOf(stateFile, stateContent);
  if (bound === undefined || typeof bound === "string") return bound;
  return sitePlacementRefusal(bound, place);
}

export function windowCommitRefusal(stateFile: string, stateContent: string, cwd: string): string | undefined {
  const bound = boundWindowOf(stateFile, stateContent);
  if (bound === undefined || typeof bound === "string") return bound;
  const misplaced = sitePlacementRefusal(bound, { cwd, repositoryOptions: [] });
  if (misplaced !== undefined || bound.member.place !== "main") return misplaced;
  const paths = pendingPathsIn({ cwd, repositoryOptions: [] });
  if ("failure" in paths) return `oso-code: slice ${bound.member.slice}'s pending paths could not be read (${paths.failure}), so the commit is refused.`;
  return contaminationRefusal(bound, paths);
}

export function integrationCommitVerdict(stateFile: string, stateContent: string, place: CommitPlace, index: IndexReading): IntegrationVerdict {
  const wave = armedWaveIn(stateFile, stateContent)?.record;
  if (wave === undefined) return NOT_AN_INTEGRATION_COMMIT;
  const site = commitSiteOf(place, wave);
  if ("failure" in site) return { kind: "unadmitted", reason: `the committing tree could not be read (${site.failure})` };
  if (!isSameTree(site.tree, site.main)) return NOT_AN_INTEGRATION_COMMIT;
  const mergeHead = gitReadIn(place.cwd, [...place.repositoryOptions, "rev-parse", "-q", "--verify", "MERGE_HEAD"]);
  if (mergeHead.kind === "failed") return { kind: "unadmitted", reason: `MERGE_HEAD could not be read (${collapsedWhitespace(mergeHead.message)})` };
  const branches = memberBranchesOf(place, wave);
  if ("failure" in branches) return { kind: "unadmitted", reason: branches.failure };
  if (mergeHead.kind === "value") {
    return mergeResolutionVerdict({ stateFile, wave, place, index }, branches, mergeHead.value);
  }
  return index === "final" ? regenerationVerdict(wave, place, branches) : NOT_AN_INTEGRATION_COMMIT;
}

function boundWindowOf(stateFile: string, stateContent: string): BoundWindow | string | undefined {
  const window = openWindowSliceOf(stateContent);
  if (window === undefined) return undefined;
  const armed = armedWaveIn(stateFile, stateContent);
  const member = armed?.record?.slices.find((candidate) => candidate.slice === window);
  if (armed?.record === undefined || member === undefined) {
    return `oso-code: the green window names slice ${window}, and slice ${window} is not a member of the started ${armed?.name ?? "wave"}, so the commit is refused.`;
  }
  return { wave: armed.record, member };
}

function sitePlacementRefusal({ wave, member }: BoundWindow, place: CommitPlace): string | undefined {
  const site = commitSiteOf(place, wave);
  if ("failure" in site) {
    return `oso-code: the green window names slice ${member.slice}, but the committing tree could not be read (${site.failure}), so the commit is refused.`;
  }
  const inMain = isSameTree(site.tree, site.main);
  if (member.place === "main") {
    if (inMain) return undefined;
    return `oso-code: slice ${member.slice} is placed in the main checkout ${site.main}, so its green window refuses a commit from ${site.tree}. Commit it from the main checkout.`;
  }
  if (!inMain && site.branch !== undefined && isMemberBranch(site.branch, wave.change, member.slice)) return undefined;
  const label = memberBranchLabel(wave.change, member.slice);
  return `oso-code: slice ${member.slice} is placed in a worktree on ${label}, so its green window refuses a commit from ${site.tree} on ${site.branch ?? "a detached HEAD"}. Commit it from its own worktree.`;
}

function contaminationRefusal({ wave, member }: BoundWindow, { staged, pending }: PendingPaths): string | undefined {
  const tolerated = wave.slices.filter((other) => other.place === "main" && other.slice !== member.slice).flatMap((other) => other.files);
  const strayStaged = staged.filter((file) => !member.files.includes(file) || isGeneratedOutput(file, wave.generated));
  const strayPending = pending.filter((file) => !tolerated.includes(file) && !isGeneratedOutput(file, wave.generated));
  if (strayStaged.length === 0 && strayPending.length === 0) return undefined;
  const findings = [
    strayStaged.length > 0 ? `staged outside its planned files: ${strayStaged.join(", ")}` : [],
    strayPending.length > 0 ? `pending outside the other main members' planned files and the generated outputs: ${strayPending.join(", ")}` : [],
  ].flat();
  return `oso-code: the commit of slice ${member.slice} is refused as contamination — ${findings.join("; ")}. Stage only its planned files and leave pending only what another main member plans or a declared generated output.`;
}

type MergeResolution = Readonly<{ stateFile: string; wave: WaveRecord; place: CommitPlace; index: IndexReading }>;

function mergeResolutionVerdict({ stateFile, wave, place, index }: MergeResolution, branches: readonly MemberBranch[], mergeHead: string): IntegrationVerdict {
  const merging = branches.find(({ tip }) => tip === mergeHead);
  if (merging === undefined) return { kind: "unadmitted", reason: `MERGE_HEAD ${mergeHead} is the tip of no member branch of ${wave.wave}` };
  const receipt = memberGreenReceipt({ verdictsFile: verdictsFileFor(stateFile), wavesFile: wavesFileFor(stateFile) }, wave.wave, merging.slice);
  if (receipt.kind === "refused") return { kind: "unadmitted", reason: receipt.reason };
  if (index === "pending") return ADMITTED;
  const paths = pendingPathsIn(place);
  if ("failure" in paths) return { kind: "unadmitted", reason: paths.failure };
  const changed = gitPathsIn(place, ["diff", "--name-only", "-z", "--no-renames", "HEAD...MERGE_HEAD"]);
  if ("failure" in changed) return { kind: "unadmitted", reason: changed.failure };
  const stray = paths.staged.filter((file) => !changed.paths.includes(file) && !isGeneratedOutput(file, wave.generated));
  if (stray.length === 0) return ADMITTED;
  return { kind: "unadmitted", reason: `the merge of ${merging.branch} stages paths that branch never changed: ${stray.join(", ")}` };
}

function regenerationVerdict(wave: WaveRecord, place: CommitPlace, branches: readonly MemberBranch[]): IntegrationVerdict {
  const paths = pendingPathsIn(place);
  if ("failure" in paths) return { kind: "unadmitted", reason: paths.failure };
  const outside = paths.staged.filter((file) => !isGeneratedOutput(file, wave.generated));
  if (paths.staged.length === 0 || outside.length > 0) {
    return { kind: "unadmitted", reason: `a regenerate commit stages only ${wave.wave}'s declared generated outputs, not ${outside.join(", ") || "nothing"}` };
  }
  for (const { slice } of wave.slices.filter((member) => member.place === "worktree")) {
    const landing = branches.filter((branch) => branch.slice === slice);
    if (landing.length === 0) return { kind: "unadmitted", reason: `slice ${slice} has no branch ${memberBranchLabel(wave.change, slice)}` };
    for (const { branch, tip } of landing) {
      const landed = gitIn(place.cwd, [...place.repositoryOptions, "merge-base", "--is-ancestor", tip, "HEAD"]);
      if (!landed.succeeded) return { kind: "unadmitted", reason: landed.message === "" ? `${branch} is not in HEAD` : collapsedWhitespace(landed.message) };
    }
  }
  return ADMITTED;
}

function commitSiteOf({ cwd, repositoryOptions }: CommitPlace, run: RecordedRun): CommitSite | Failure {
  const tree = gitReadIn(cwd, [...repositoryOptions, "rev-parse", "--show-toplevel"]);
  if (tree.kind !== "value") return { failure: tree.kind === "failed" ? collapsedWhitespace(tree.message) : `git names no work tree for ${cwd}` };
  const listing = worktreeListingIn(cwd, repositoryOptions);
  if ("failure" in listing) return { failure: collapsedWhitespace(listing.failure) };
  const main = runCheckoutOf(listing.worktrees, run)?.path;
  if (main === undefined) return { failure: `git lists no worktree in ${cwd}` };
  const branch = gitReadIn(cwd, [...repositoryOptions, "symbolic-ref", "--short", "-q", "HEAD"]);
  if (branch.kind === "failed") return { failure: collapsedWhitespace(branch.message) };
  return { tree: tree.value, main, branch: branch.kind === "value" ? branch.value : undefined };
}

function memberBranchesOf(place: CommitPlace, wave: WaveRecord): readonly MemberBranch[] | Failure {
  const listed = gitIn(place.cwd, [...place.repositoryOptions, "for-each-ref", "--format=%(objectname) %(refname:short)", "refs/heads/oso/"]);
  if (!listed.succeeded) return { failure: `git for-each-ref failed: ${collapsedWhitespace(listed.message)}` };
  return listed.stdout
    .split("\n")
    .filter((line) => line !== "")
    .flatMap((line) => {
      const [tip = "", branch = ""] = line.split(" ");
      const member = wave.slices.find(({ slice, place: memberPlace }) => memberPlace === "worktree" && isMemberBranch(branch, wave.change, slice));
      return member === undefined ? [] : [{ slice: member.slice, branch, tip }];
    });
}

function pendingPathsIn(place: CommitPlace): PendingPaths | Failure {
  const status = gitIn(place.cwd, [...place.repositoryOptions, "--no-optional-locks", "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"]);
  if (!status.succeeded) return { failure: `git status failed: ${collapsedWhitespace(status.message)}` };
  const entries = statusEntriesOf(status.stdout);
  return {
    staged: entries.filter(({ index }) => !" ?".includes(index)).map(({ path: file }) => file),
    pending: entries.filter(({ worktree }) => worktree !== " ").map(({ path: file }) => file),
  };
}

function gitPathsIn(place: CommitPlace, argv: readonly string[]): Readonly<{ paths: readonly string[] }> | Failure {
  const run = gitIn(place.cwd, [...place.repositoryOptions, ...argv]);
  if (!run.succeeded) return { failure: `git ${argv[0] ?? ""} failed: ${collapsedWhitespace(run.message)}` };
  return { paths: run.stdout.split("\0").filter((file) => file !== "") };
}

function isSameTree(first: string, second: string): boolean {
  return path.resolve(first) === path.resolve(second);
}
