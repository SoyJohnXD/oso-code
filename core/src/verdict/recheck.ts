import { isoTimestamp } from "../state/store.ts";
import { commandFailureOf } from "./command.ts";
import { checkoutRootOf } from "./green-receipt.ts";
import { appendJsonLine, RECHECK_PASS, type RecheckPass, readVerdicts, type VerdictRecord, verifierRecordsSinceArm } from "./record.ts";

export type RecheckRequest = Readonly<{
  cwd: string;
  verdictsFile: string;
  session: string;
  change: string | null;
  slice: string;
}>;

export type RecheckOutcome =
  | Readonly<{ kind: "refused"; reason: string }>
  | Readonly<{ kind: "failed"; failures: readonly string[] }>
  | Readonly<{ kind: "passed"; commands: number }>;

type Refusal = Readonly<{ refusal: string }>;

type RecheckPlan = Readonly<{ attempt: number; commands: readonly string[] }>;

export function recheckSlice({ cwd, verdictsFile, session, change, slice }: RecheckRequest): RecheckOutcome {
  const plan = recheckPlanOf(slice, verifierRecordsSinceArm(readVerdicts(verdictsFile).entries, slice).at(-1));
  if ("refusal" in plan) return { kind: "refused", reason: plan.refusal };
  const checkout = checkoutRootOf(cwd);
  if (checkout === undefined) return { kind: "refused", reason: `git names no work tree for ${cwd}` };
  const failures = plan.commands.flatMap((command) => commandFailureOf(command, checkout, "discarded") ?? []);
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
