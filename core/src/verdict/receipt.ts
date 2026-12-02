import {
  isMarkerOf,
  isRecheckPass,
  isVerifierRecord,
  newestArmingOf,
  readVerdicts,
  RISK_HIGH_DISCARDED,
  type VerdictLogEntry,
  type VerdictRecord,
} from "./record.ts";
import { stateValue } from "../state/store.ts";
import { newestWaveNamed, readWaveLog } from "./wave.ts";

export type GreenReceipt =
  | Readonly<{ kind: "unguarded" }>
  | Readonly<{ kind: "receipted" }>
  | Readonly<{ kind: "unreceipted"; slice: string }>
  | Readonly<{ kind: "refused"; reason: string }>;

export type ReceiptFiles = Readonly<{ verdictsFile: string; wavesFile: string }>;

export type PreWriteState = Readonly<{ slice: string; openWindow: string | undefined }>;

const WAVE_SLICE_PREFIX = "wave-";

export function armedWaveNameOf(stateContent: string): string | undefined {
  const slice = stateValue(stateContent, "active_slice");
  return slice.startsWith(WAVE_SLICE_PREFIX) ? slice : undefined;
}

export function openWindowSliceOf(stateContent: string): string | undefined {
  if (stateValue(stateContent, "verify_green") !== "true" || armedWaveNameOf(stateContent) === undefined) return undefined;
  const named = stateValue(stateContent, "green_slice");
  return named === "" ? undefined : named;
}

export function greenReceiptOf(files: ReceiptFiles, preWrite: PreWriteState, written: ReadonlyMap<string, string>): GreenReceipt {
  const preWriteSlice = preWrite.slice;
  if (written.get("verify_green") !== "true" || preWriteSlice === "none") return { kind: "unguarded" };
  const named = written.get("green_slice");
  if (named !== undefined && namesAWindowOf(preWriteSlice, written)) {
    if (preWrite.openWindow !== undefined && preWrite.openWindow !== named) {
      return { kind: "refused", reason: `the green window of slice ${preWrite.openWindow} is open; close it with verify_green=false before opening slice ${named}'s` };
    }
    return memberGreenReceipt(files, preWriteSlice, named);
  }
  if (keepsTheWaveArmed(preWriteSlice, written)) return { kind: "unreceipted", slice: preWriteSlice };
  const arming = newestArmingOf(readVerdicts(files.verdictsFile).entries, preWriteSlice);
  const newest = arming.filter(isVerifierRecord).at(-1);
  if (newest === undefined) return { kind: "unreceipted", slice: preWriteSlice };
  if (greensTheSlice(arming, newest)) return { kind: "receipted" };
  return { kind: "refused", reason: refusalReason(preWriteSlice, newest) };
}

export function memberGreenReceipt(files: ReceiptFiles, wave: string, slice: string): GreenReceipt {
  const started = newestWaveNamed(readWaveLog(files.wavesFile), wave);
  if (started === undefined || !started.slices.some((member) => member.slice === slice)) {
    return { kind: "refused", reason: `slice ${slice} is not in the started ${wave}` };
  }
  const arming = newestArmingOf(readVerdicts(files.verdictsFile).entries, slice);
  const newest = arming.filter(isVerifierRecord).at(-1);
  if (newest === undefined) {
    return { kind: "refused", reason: `slice ${slice} has no verifier record since its arm` };
  }
  if (!greensTheSlice(arming, newest)) {
    return { kind: "refused", reason: refusalReason(slice, newest) };
  }
  if (entriesAfter(arming, newest).some((entry) => isMarkerOf(RISK_HIGH_DISCARDED, entry))) {
    return { kind: "refused", reason: `slice ${slice} carries a ${RISK_HIGH_DISCARDED} marker newer than its pass and is verified solo` };
  }
  return { kind: "receipted" };
}

function greensTheSlice(arming: readonly VerdictLogEntry[], newest: VerdictRecord): boolean {
  if (newest.verdict_shape !== "valid") return false;
  if (newest.verdict === "pass") return true;
  return (
    newest.verdict === "fail" &&
    entriesAfter(arming, newest).some((entry) => isRecheckPass(entry) && entry.verdict_attempt === newest.attempt)
  );
}

function entriesAfter(arming: readonly VerdictLogEntry[], record: VerdictRecord): readonly VerdictLogEntry[] {
  return arming.slice(arming.indexOf(record) + 1);
}

function namesAWindowOf(preWriteSlice: string, written: ReadonlyMap<string, string>): boolean {
  const slice = written.get("active_slice") ?? preWriteSlice;
  return preWriteSlice.startsWith(WAVE_SLICE_PREFIX) && slice === preWriteSlice;
}

function keepsTheWaveArmed(preWriteSlice: string, written: ReadonlyMap<string, string>): boolean {
  return preWriteSlice.startsWith(WAVE_SLICE_PREFIX) && written.get("active_slice") === preWriteSlice;
}

function refusalReason(slice: string, record: VerdictRecord): string {
  const verdict = record.verdict_shape === "malformed" ? "malformed" : record.verdict;
  return `the newest verifier record of slice ${slice} is ${verdict}: ${JSON.stringify(record)}`;
}
