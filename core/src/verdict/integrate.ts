import { spawnSync } from "node:child_process";
import { type IntegrationPlan, integrationPlanOf, type WaveMember } from "./integration-plan.ts";
import { newestWaveNamed, readWaveLog } from "./wave.ts";
import { type GitRun, gitIn } from "./worktrees.ts";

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

type Failure = Readonly<{ kind: "failed"; at: string; merged: readonly MergedSlice[]; causes: readonly string[] }>;

type Done = Readonly<{
  kind: "done";
  merged: readonly MergedSlice[];
  alreadyIn: readonly WaveMember[];
  nextWaveStart: string;
  teardown: readonly string[];
}>;

export type IntegrateReport = Conflict | Failure | Done;

type IntegrateOutcome = Readonly<{ kind: "refused"; reason: string }> | IntegrateReport;

type Landing = Readonly<{ kind: "landed"; merged: readonly MergedSlice[] }> | Conflict | Failure;

export function integrateWave(request: IntegrateRequest): IntegrateOutcome {
  const record = newestWaveNamed(readWaveLog(request.wavesFile), request.wave);
  const plan = integrationPlanOf(request, record);
  if ("refusal" in plan) return { kind: "refused", reason: plan.refusal };
  const landing = landPendingMembers(plan, request.regeneration);
  if (landing.kind !== "landed") return landing;
  const { merged } = landing;
  if (request.regeneration !== null) {
    const failure = regenerationFailureOf(plan.main, request.wave, request.regeneration, merged);
    if (failure !== undefined) return failure;
  }
  return { kind: "done", merged, alreadyIn: plan.alreadyIn, nextWaveStart: headOf(plan.main), teardown: teardownOf(plan) };
}

export function integrationReportOf(report: IntegrateReport): string {
  return [`status: ${report.kind}`, ...reportBodyOf(report)].map((line) => `${line}\n`).join("");
}

function reportBodyOf(report: IntegrateReport): string[] {
  const merged = report.merged.map(({ slice, branch, commit }) => `merged: ${slice} ${branch} ${commit}`);
  if (report.kind === "failed") return [`at: ${report.at}`, ...merged, ...report.causes];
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
    `next_wave_start: ${report.nextWaveStart}`,
    ...report.teardown,
  ];
}

function landPendingMembers(plan: IntegrationPlan, regeneration: Regeneration | null): Landing {
  const merged: MergedSlice[] = [];
  for (const member of plan.pending) {
    const merge = gitIn(plan.main, ["merge", "--no-edit", member.branch]);
    const unmerged = unmergedPathsIn(plan.main, []);
    const at = `${member.slice} ${member.branch}`;
    if (unmerged.length > 0) {
      const concluded = regeneration === null ? undefined : generatedConclusionOf(plan.main, unmerged, regeneration.generated);
      if (concluded === undefined) return conflictOf(plan, member, merged, unmerged);
      if (!concluded.succeeded) return { kind: "failed", at, merged, causes: gitLinesOf(concluded) };
    } else if (!merge.succeeded) {
      return { kind: "failed", at, merged, causes: gitLinesOf(merge) };
    }
    merged.push({ ...member, commit: headOf(plan.main) });
  }
  return { kind: "landed", merged };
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
  const failed = (at: string, reasons: readonly string[]): Failure => ({
    kind: "failed",
    at,
    merged,
    causes: reasons.map((reason) => `reason: ${reason}`),
  });
  const regenerateFailure = commandFailureOf(regenerate, main);
  if (regenerateFailure !== undefined) return failed("regenerate", [regenerateFailure]);
  const declared = changedPathsIn(main, generated);
  const outside = changedPathsIn(main, []).filter((path) => !declared.includes(path));
  if (outside.length > 0) return failed("regenerate", outside.map((path) => `${path} changed outside the declared generated files`));
  if (declared.length > 0) {
    const committed = commitRegenerated(main, declared, wave);
    if (!committed.succeeded) return { kind: "failed", at: "regenerate", merged, causes: gitLinesOf(committed) };
  }
  const checkFailure = commandFailureOf(check, main);
  return checkFailure === undefined ? undefined : failed("check", [checkFailure]);
}

function commitRegenerated(main: string, paths: readonly string[], wave: string): GitRun {
  const added = gitIn(main, ["--literal-pathspecs", "add", "-A", "--", ...paths]);
  if (!added.succeeded) return added;
  return gitIn(main, ["commit", "-q", "-m", `chore(build): regenerate generated outputs after ${wave}`]);
}

function commandFailureOf(command: string, directory: string): string | undefined {
  const run = spawnSync(command, { cwd: directory, shell: true, stdio: ["ignore", 2, 2] });
  if (run.error !== undefined) return `${command} could not run: ${run.error.message}`;
  if (run.status === 0) return undefined;
  return run.status === null ? `${command} was killed by ${run.signal}` : `${command} exited ${run.status}`;
}

function teardownOf({ main, members, standing }: IntegrationPlan): string[] {
  const removals = standing.map(({ slice, path }) => teardownLineOf(slice, path, gitIn(main, ["worktree", "remove", path])));
  const deletions = members.map(({ slice, branch }) => teardownLineOf(slice, branch, gitIn(main, ["branch", "-d", branch])));
  return [...removals, ...deletions];
}

function teardownLineOf(slice: string, target: string, run: GitRun): string {
  if (run.succeeded) return `torn_down: ${slice} ${target}`;
  return `left_standing: ${slice} ${target} ${run.message.split("\n")[0] ?? ""}`;
}

function unmergedPathsIn(main: string, pathspecs: readonly string[]): string[] {
  return pathsOf(gitStdoutIn(main, ["diff", "--name-only", "-z", "--diff-filter=U", "--", ...pathspecs]));
}

function changedPathsIn(main: string, pathspecs: readonly string[]): string[] {
  const entries = gitStdoutIn(main, ["status", "--porcelain", "-z", "--untracked-files=all", "--", ...pathspecs]).split("\0");
  const paths: string[] = [];
  let renameSource = false;
  for (const entry of entries) {
    if (entry !== "" && !renameSource) paths.push(entry.slice(3));
    renameSource = !renameSource && (entry.startsWith("R") || entry.startsWith("C"));
  }
  return paths;
}

function pathsOf(nulSeparated: string): string[] {
  return nulSeparated.split("\0").filter((path) => path !== "");
}

function gitLinesOf(run: GitRun): string[] {
  return run.message.split("\n").map((line) => `git: ${line}`);
}

function headOf(main: string): string {
  return gitStdoutIn(main, ["rev-parse", "HEAD"]).trim();
}

function gitStdoutIn(main: string, argv: readonly string[]): string {
  const run = gitIn(main, argv);
  if (!run.succeeded) throw new Error(`git ${argv.join(" ")} failed in ${main}: ${run.message}`);
  return run.stdout;
}
