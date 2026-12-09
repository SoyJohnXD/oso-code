import { isoTimestamp } from "../state/store.ts";
import { commandFailureOf } from "./command.ts";
import {
  appendJsonLine,
  RECHECK_PASS,
  type RecheckPass,
  readVerdicts,
  type VerdictRecord,
  verifierRecordsSinceArm,
  VERIFY_RECHECK_PASS,
  type VerifyRecheckPass,
} from "./record.ts";
import type { MemberPlace, SliceRisk } from "./wave.ts";
import { type ListedWorktree, type RecordedRun, runCheckoutOf, worktreeListingIn } from "./worktrees.ts";

export type RecheckRequest = Readonly<{
  cwd: string;
  verdictsFile: string;
  session: string;
  change: string | null;
  slice: string;
  place: MemberPlace;
  run: RecordedRun | undefined;
}>;

export type RecheckOutcome =
  | Readonly<{ kind: "refused"; reason: string }>
  | Readonly<{ kind: "failed"; failures: readonly string[] }>
  | Readonly<{ kind: "passed"; commands: number }>;

export type VerifyRecheckRequest = RecheckRequest & Readonly<{ risk: SliceRisk; commands: readonly string[] }>;

type Refusal = Readonly<{ refusal: string }>;

type RecheckPlan = Readonly<{ attempt: number; commands: readonly string[] }>;

export function recheckSlice(request: RecheckRequest): RecheckOutcome {
  const { verdictsFile, session, change, slice } = request;
  const plan = recheckPlanOf(slice, verifierRecordsSinceArm(readVerdicts(verdictsFile).entries, slice).at(-1));
  if ("refusal" in plan) return { kind: "refused", reason: plan.refusal };
  const checkout = checkoutOf(request);
  if (typeof checkout !== "string") return { kind: "refused", reason: checkout.refusal };
  const failures = failuresOf(plan.commands, checkout);
  if (failures.length > 0) return { kind: "failed", failures };
  const pass = (): RecheckPass => ({ kind: RECHECK_PASS, slice, session, change, verdict_attempt: plan.attempt, time: isoTimestamp() });
  if (!appendJsonLine(verdictsFile, session, pass)) {
    return { kind: "refused", reason: "the recheck-pass record could not be written" };
  }
  return { kind: "passed", commands: plan.commands.length };
}

export function verifyRecheckSlice(request: VerifyRecheckRequest): RecheckOutcome {
  const { verdictsFile, session, change, slice, risk, commands } = request;
  if (risk === "high") {
    return { kind: "refused", reason: `slice ${slice} is high risk and keeps its own verifier pass; a scripted verify recheck is for low-risk slices` };
  }
  const checkout = checkoutOf(request);
  if (typeof checkout !== "string") return { kind: "refused", reason: checkout.refusal };
  const failures = failuresOf(commands, checkout);
  if (failures.length > 0) return { kind: "failed", failures };
  const pass = (): VerifyRecheckPass => ({
    kind: VERIFY_RECHECK_PASS,
    slice,
    session,
    change,
    commands: commands.map((command) => ({ command, exit: 0 })),
    time: isoTimestamp(),
  });
  if (!appendJsonLine(verdictsFile, session, pass)) {
    return { kind: "refused", reason: "the verify-recheck-pass record could not be written" };
  }
  return { kind: "passed", commands: commands.length };
}

function failuresOf(commands: readonly string[], checkout: string): string[] {
  return commands.flatMap((command) => commandFailureOf(command, checkout, "discarded") ?? []);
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

function checkoutOf({ cwd, slice, place, run }: RecheckRequest): string | Refusal {
  const listing = worktreeListingIn(cwd);
  if ("failure" in listing) return { refusal: listing.failure };
  const { worktrees } = listing;
  if (place === "main") return runCheckoutOf(worktrees, run)?.path ?? { refusal: `git lists no worktree in ${cwd}` };
  const holding = worktrees.filter((worktree) => holdsTheSliceBranch(worktree, slice));
  if (holding.length === 1) return holding[0]!.path;
  return { refusal: `${holding.length} worktrees of this repository hold a branch oso/<change>/${slice}, and exactly one must` };
}

function holdsTheSliceBranch({ branch }: ListedWorktree, slice: string): boolean {
  const [refs, heads, oso, change, branchSlice, ...rest] = branch?.split("/") ?? [];
  return refs === "refs" && heads === "heads" && oso === "oso" && change !== undefined && branchSlice === slice && rest.length === 0;
}
