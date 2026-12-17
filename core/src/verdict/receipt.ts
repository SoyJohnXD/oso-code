import { isRecheckPass, isVerifierRecord, newestArmingOf, readVerdicts, type VerdictLogEntry, type VerdictRecord } from "./record.ts";

export type GreenReceipt =
  | Readonly<{ kind: "unguarded" }>
  | Readonly<{ kind: "receipted" }>
  | Readonly<{ kind: "unreceipted"; slice: string }>
  | Readonly<{ kind: "refused"; reason: string }>;

export function greenReceiptOf(verdictsFile: string, preWriteSlice: string, written: ReadonlyMap<string, string>): GreenReceipt {
  if (written.get("verify_green") !== "true" || preWriteSlice === "none") return { kind: "unguarded" };
  const arming = newestArmingOf(readVerdicts(verdictsFile).entries, preWriteSlice);
  const newest = arming.filter(isVerifierRecord).at(-1);
  if (newest === undefined) return { kind: "unreceipted", slice: preWriteSlice };
  if (greensTheSlice(arming, newest)) return { kind: "receipted" };
  return { kind: "refused", reason: refusalReason(preWriteSlice, newest) };
}

function greensTheSlice(arming: readonly VerdictLogEntry[], newest: VerdictRecord): boolean {
  if (newest.verdict_shape !== "valid") return false;
  if (newest.verdict === "pass") return true;
  return (
    newest.verdict === "fail" &&
    arming.slice(arming.indexOf(newest) + 1).some((entry) => isRecheckPass(entry) && entry.verdict_attempt === newest.attempt)
  );
}

function refusalReason(slice: string, record: VerdictRecord): string {
  const verdict = record.verdict_shape === "malformed" ? "malformed" : record.verdict;
  return `the newest verifier record of slice ${slice} is ${verdict}: ${JSON.stringify(record)}`;
}
