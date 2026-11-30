import { spawnSync } from "node:child_process";
import { isoTimestamp } from "../state/store.ts";
import {
  appendJsonLine,
  RECHECK_PASS,
  type RecheckPass,
  readVerdicts,
  type VerdictRecord,
  verifierRecordsSinceArm,
} from "./record.ts";

export type RecheckRequest = Readonly<{
  cwd: string;
  verdictsFile: string;
  session: string;
  change: string | null;
  slice: string;
  inWave: boolean;
}>;

export type RecheckOutcome =
  | Readonly<{ kind: "refused"; reason: string }>
  | Readonly<{ kind: "failed"; failures: readonly string[] }>
  | Readonly<{ kind: "passed"; commands: number }>;

type Refusal = Readonly<{ refusal: string }>;

type RecheckPlan = Readonly<{ attempt: number; commands: readonly string[] }>;

export function recheckSlice(request: RecheckRequest): RecheckOutcome {
  const { verdictsFile, session, change, slice } = request;
  const plan = recheckPlanOf(slice, verifierRecordsSinceArm(readVerdicts(verdictsFile).entries, slice).at(-1));
  if ("refusal" in plan) return { kind: "refused", reason: plan.refusal };
  const worktree = worktreeOf(request);
  if (typeof worktree !== "string") return { kind: "refused", reason: worktree.refusal };
  const failures = plan.commands.flatMap((command) => failureOf(command, worktree) ?? []);
  if (failures.length > 0) return { kind: "failed", failures };
  const pass = (): RecheckPass => ({ kind: RECHECK_PASS, slice, session, change, verdict_attempt: plan.attempt, time: isoTimestamp() });
  if (!appendJsonLine(verdictsFile, session, pass)) {
    return { kind: "refused", reason: "the recheck-pass record could not be written" };
  }
  return { kind: "passed", commands: plan.commands.length };
}

function recheckPlanOf(slice: string, newest: VerdictRecord | undefined): RecheckPlan | Refusal {
  if (newest === undefined) return { refusal: `slice ${slice} has no verifier record since its arm` };
  if (newest.verdict !== "fail" || newest.verdict_shape !== "valid") {
    const verdict = newest.verdict_shape === "malformed" ? "malformed" : newest.verdict;
    return { refusal: `the newest verifier record of slice ${slice} is ${verdict}, and only a fail is rechecked` };
  }
  const findings = newest.findings ?? [];
  if (findings.length === 0) return { refusal: `the newest verdict of slice ${slice} records no findings` };
  const unrechecked = findings.filter((finding) => finding.recheck === undefined).map((finding) => finding.finding);
  if (unrechecked.length > 0) return { refusal: `findings of slice ${slice} carry no recheck: ${unrechecked.join("; ")}` };
  const bar = newest.bar_rechecks ?? [];
  if (bar.length === 0) return { refusal: `the newest verdict of slice ${slice} lists no bar recheck` };
  return { attempt: newest.attempt, commands: [...findings.flatMap((finding) => finding.recheck ?? []), ...bar] };
}

type ListedWorktree = Readonly<{ path: string; branch: string | undefined }>;

function worktreeOf({ cwd, slice, inWave }: RecheckRequest): string | Refusal {
  const listing = spawnSync("git", ["-C", cwd, "worktree", "list", "--porcelain"], { encoding: "utf8" });
  if (listing.error !== undefined || listing.status !== 0) {
    return { refusal: `git worktree list failed in ${cwd}: ${listing.error?.message ?? listing.stderr.trim()}` };
  }
  const worktrees = listedWorktreesOf(listing.stdout);
  if (!inWave) return worktrees[0]?.path ?? { refusal: `git lists no worktree in ${cwd}` };
  const holding = worktrees.filter((worktree) => holdsTheSliceBranch(worktree, slice));
  if (holding.length === 1) return holding[0]!.path;
  return { refusal: `${holding.length} worktrees of this repository hold a branch oso/<change>/${slice}, and exactly one must` };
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

function holdsTheSliceBranch({ branch }: ListedWorktree, slice: string): boolean {
  const [refs, heads, oso, change, branchSlice, ...rest] = branch?.split("/") ?? [];
  return refs === "refs" && heads === "heads" && oso === "oso" && change !== undefined && branchSlice === slice && rest.length === 0;
}

function failureOf(command: string, directory: string): string | undefined {
  const run = spawnSync(command, { cwd: directory, shell: true, stdio: "ignore" });
  if (run.error !== undefined) return `${command} — could not run: ${run.error.message}`;
  if (run.status === 0) return undefined;
  return `${command} — ${run.status === null ? `killed by ${run.signal}` : `exit ${run.status}`}`;
}
