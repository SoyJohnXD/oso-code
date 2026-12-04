import { commandFailureOf } from "./command.ts";
import { type ChangedPath, changedPathsIn, type GitRun, gitIn } from "./git.ts";
import { type IntegrationPlan, integrationPlanOf, type WaveMember } from "./integration-plan.ts";
import { newestWaveNamed, readWaveLog } from "./wave.ts";

type Regeneration = Readonly<{ generated: readonly string[]; regenerate: string; check: string }>;

export type IntegrateRequest = Readonly<{
  cwd: string;
  wavesFile: string;
  change: string;
  wave: string;
  regeneration: Regeneration | null;
}>;

type MergedSlice = WaveMember & Readonly<{ commit: string }>;

type Conflict = Readonly<{
  kind: "conflict";
  at: WaveMember;
  merged: readonly MergedSlice[];
  files: readonly string[];
  slices: readonly string[];
}>;

type FailureCause = Readonly<{ source: "git"; message: string }> | Readonly<{ source: "reason"; reasons: readonly string[] }>;

type Failure = Readonly<{ kind: "failed"; at: string; merged: readonly MergedSlice[]; cause: FailureCause }>;

type TeardownTarget = Readonly<{ slice: string; target: string }>;

type Teardown = (TeardownTarget & Readonly<{ kind: "torn_down" }>) | (TeardownTarget & Readonly<{ kind: "left_standing"; why: string }>);

type Done = Readonly<{
  kind: "done";
  merged: readonly MergedSlice[];
  alreadyIn: readonly WaveMember[];
  discarded: readonly string[];
  nextWaveStart: string;
  teardown: readonly Teardown[];
}>;

export type IntegrateReport = Conflict | Failure | Done;

type IntegrateOutcome = Readonly<{ kind: "refused"; reason: string }> | IntegrateReport;

type Landing = Readonly<{ kind: "landed"; merged: readonly MergedSlice[] }> | Conflict | Failure;

export function integrateWave(request: IntegrateRequest): IntegrateOutcome {
  const record = newestWaveNamed(readWaveLog(request.wavesFile), request.wave);
  const plan = integrationPlanOf(request, record);
  if ("refusal" in plan) return { kind: "refused", reason: plan.refusal };
  const discard = staleGeneratedDiscardOf(plan.main, plan.staleGenerated);
  if (discard !== undefined) return gitFailureOf("discard", [], discard);
  const landing = landPendingMembers(plan, request.regeneration);
  if (landing.kind !== "landed") return landing;
  const { merged } = landing;
  if (request.regeneration !== null) {
    const { regeneration } = request;
    const failure = failingOnGitRead("regenerate", merged, () => regenerationFailureOf(plan.main, request.wave, regeneration, merged));
    if (failure !== undefined) return failure;
  }
  const nextWaveStart = failingOnGitRead("next_wave_start", merged, () => headOf(plan.main));
  if (typeof nextWaveStart !== "string") return nextWaveStart;
  const discarded = plan.staleGenerated.map(({ path }) => path);
  return { kind: "done", merged, alreadyIn: plan.alreadyIn, discarded, nextWaveStart, teardown: teardownOf(plan) };
}

export function integrationReportOf(report: IntegrateReport): string {
  return [`status: ${report.kind}`, ...reportBodyOf(report)].map((line) => `${line}\n`).join("");
}

function reportBodyOf(report: IntegrateReport): string[] {
  const merged = report.merged.map(({ slice, branch, commit }) => `merged: ${slice} ${branch} ${commit}`);
  if (report.kind === "failed") return [`at: ${report.at}`, ...merged, ...causeLinesOf(report.cause)];
  if (report.kind === "conflict") {
    return [
      `at: ${report.at.slice} ${report.at.branch}`,
      ...merged,
      ...report.files.map((file) => `files: ${file}`),
      ...report.slices.map((slice) => `slices: ${slice}`),
    ];
  }
  return [
    ...merged,
    ...report.alreadyIn.map(({ slice, branch }) => `already_in: ${slice} ${branch}`),
    ...report.discarded.map((path) => `discarded: ${path}`),
    `next_wave_start: ${report.nextWaveStart}`,
    ...report.teardown.map(teardownLineOf),
  ];
}

function causeLinesOf(cause: FailureCause): string[] {
  if (cause.source === "git") return cause.message.split("\n").map((line) => `git: ${line}`);
  return cause.reasons.map((reason) => `reason: ${reason}`);
}

function teardownLineOf(teardown: Teardown): string {
  const line = `${teardown.kind}: ${teardown.slice} ${teardown.target}`;
  return teardown.kind === "left_standing" ? `${line} ${teardown.why}` : line;
}

function staleGeneratedDiscardOf(main: string, stale: readonly ChangedPath[]): GitRun | undefined {
  const tracked = stale.filter(({ untracked }) => !untracked).map(({ path }) => path);
  const untracked = stale.filter(({ untracked }) => untracked).map(({ path }) => path);
  const steps = [
    ...(tracked.length > 0 ? [["--literal-pathspecs", "restore", "--source=HEAD", "--staged", "--worktree", "--", ...tracked]] : []),
    ...(untracked.length > 0 ? [["--literal-pathspecs", "clean", "-fq", "--", ...untracked]] : []),
  ];
  for (const step of steps) {
    const run = gitIn(main, step);
    if (!run.succeeded) return run;
  }
  return undefined;
}

function landPendingMembers(plan: IntegrationPlan, regeneration: Regeneration | null): Landing {
  const merged: MergedSlice[] = [];
  for (const member of plan.pending) {
    const landed = failingOnGitRead(`${member.slice} ${member.branch}`, merged, () => landMember(plan, member, regeneration, merged));
    if ("kind" in landed) return landed;
    merged.push(landed);
  }
  return { kind: "landed", merged };
}

function landMember(plan: IntegrationPlan, member: WaveMember, regeneration: Regeneration | null, merged: readonly MergedSlice[]): MergedSlice | Conflict | Failure {
  const merge = gitIn(plan.main, ["merge", "--no-edit", member.branch]);
  const unmerged = unmergedPathsIn(plan.main, []);
  const at = `${member.slice} ${member.branch}`;
  if (unmerged.length > 0) {
    const concluded = regeneration === null ? undefined : generatedConclusionOf(plan.main, unmerged, regeneration.generated);
    if (concluded === undefined) return conflictOf(plan, member, merged, unmerged);
    if (!concluded.succeeded) return gitFailureOf(at, merged, concluded);
  } else if (!merge.succeeded) {
    return gitFailureOf(at, merged, merge);
  }
  return { ...member, commit: headOf(plan.main) };
}

function failingOnGitRead<Value>(at: string, merged: readonly MergedSlice[], step: () => Value): Value | Failure {
  try {
    return step();
  } catch (error) {
    if (error instanceof GitReadFailure) return { kind: "failed", at, merged, cause: { source: "git", message: error.message } };
    throw error;
  }
}

function gitFailureOf(at: string, merged: readonly MergedSlice[], run: GitRun): Failure {
  return { kind: "failed", at, merged, cause: { source: "git", message: run.message } };
}

function generatedConclusionOf(main: string, unmerged: readonly string[], generated: readonly string[]): GitRun | undefined {
  if (unmergedPathsIn(main, generated).length !== unmerged.length) return undefined;
  const steps = [
    ["--literal-pathspecs", "checkout", "--ours", "--", ...unmerged],
    ["--literal-pathspecs", "add", "--", ...unmerged],
    ["commit", "--no-edit"],
  ];
  for (const step of steps) {
    const run = gitIn(main, step);
    if (!run.succeeded) return run;
  }
  return { succeeded: true, stdout: "", message: "" };
}

function conflictOf(plan: IntegrationPlan, at: WaveMember, merged: readonly MergedSlice[], files: readonly string[]): Conflict {
  const touchesAConflict = ({ branch }: WaveMember) =>
    pathsOf(gitStdoutIn(plan.main, ["diff", "--name-only", "-z", `${plan.start}...${branch}`])).some((path) => files.includes(path));
  const slices = plan.members.filter(touchesAConflict).map(({ slice }) => slice);
  return { kind: "conflict", at, merged, files, slices };
}

function regenerationFailureOf(
  main: string,
  wave: string,
  { generated, regenerate, check }: Regeneration,
  merged: readonly MergedSlice[],
): Failure | undefined {
  const failed = (at: string, reasons: readonly string[]): Failure => ({ kind: "failed", at, merged, cause: { source: "reason", reasons } });
  const regenerateFailure = commandFailureOf(regenerate, main, "stderr");
  if (regenerateFailure !== undefined) return failed("regenerate", [regenerateFailure]);
  const declared = changedPathsReadIn(main, generated);
  const outside = changedPathsReadIn(main, []).filter((path) => !declared.includes(path));
  if (outside.length > 0) return failed("regenerate", outside.map((path) => `${path} changed outside the declared generated files`));
  if (declared.length > 0) {
    const committed = commitRegenerated(main, declared, wave);
    if (!committed.succeeded) return gitFailureOf("regenerate", merged, committed);
  }
  const checkFailure = commandFailureOf(check, main, "stderr");
  return checkFailure === undefined ? undefined : failed("check", [checkFailure]);
}

function commitRegenerated(main: string, paths: readonly string[], wave: string): GitRun {
  const added = gitIn(main, ["--literal-pathspecs", "add", "-A", "--", ...paths]);
  if (!added.succeeded) return added;
  return gitIn(main, ["commit", "-q", "-m", `chore(build): regenerate generated outputs after ${wave}`]);
}

function teardownOf({ main, members, standing }: IntegrationPlan): Teardown[] {
  const removals = standing.map(({ slice, path }) => teardownOutcomeOf(slice, path, gitIn(main, ["worktree", "remove", path])));
  const deletions = members.map(({ slice, branch }) => teardownOutcomeOf(slice, branch, gitIn(main, ["branch", "-d", branch])));
  return [...removals, ...deletions];
}

function teardownOutcomeOf(slice: string, target: string, run: GitRun): Teardown {
  if (run.succeeded) return { kind: "torn_down", slice, target };
  return { kind: "left_standing", slice, target, why: run.message.split("\n")[0] ?? "" };
}

function unmergedPathsIn(main: string, pathspecs: readonly string[]): string[] {
  return pathsOf(gitStdoutIn(main, ["diff", "--name-only", "-z", "--diff-filter=U", "--", ...pathspecs]));
}

function changedPathsReadIn(main: string, pathspecs: readonly string[]): string[] {
  const changed = changedPathsIn(main, pathspecs);
  if ("failure" in changed) throw new GitReadFailure(changed.failure);
  return changed.map(({ path }) => path);
}

function pathsOf(nulSeparated: string): string[] {
  return nulSeparated.split("\0").filter((path) => path !== "");
}

function headOf(main: string): string {
  return gitStdoutIn(main, ["rev-parse", "HEAD"]).trim();
}

function gitStdoutIn(main: string, argv: readonly string[]): string {
  const run = gitIn(main, argv);
  if (!run.succeeded) throw new GitReadFailure(`git ${argv.join(" ")} failed in ${main}: ${run.message}`);
  return run.stdout;
}

class GitReadFailure extends Error {}
