import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { HostName } from "../routes/routes.ts";
import {
  causeOf,
  isoTimestamp,
  jsonObjectOf,
  logEvent,
  readFileIfPresent,
  runsDirectoryOf,
  withOwnerOnlyUmask,
} from "../state/store.ts";
import { type Finding, RECORDED_VERDICTS, type RecordedVerdict, VERDICT_SHAPES, type VerdictShape } from "./grammar.ts";

export const VERIFIER_ROLE = "verifier";

export const TELEMETRY_WRITE_FAILED = "telemetry-write-failed";

export const VERIFY_GREEN_UNRECEIPTED = "verify-green-unreceipted";

export type VerdictRecord = Readonly<{
  time: string;
  host: HostName;
  session: string;
  change: string | null;
  slice: string | null;
  attempt: number;
  role: string;
  model: string | null;
  verdict: RecordedVerdict;
  verdict_shape: VerdictShape;
  escalated: boolean;
  batch?: number;
  findings?: readonly Finding[];
  bar_rechecks?: readonly string[];
}>;

export const SLICE_MARKS = ["diagnosed", "escalated", "empty-result"] as const;

export const RISK_HIGH_DISCARDED = "risk-high";

export const BATCH_BLOCKED = "batch-blocked";

const MARKER_KINDS = ["arm", RISK_HIGH_DISCARDED, BATCH_BLOCKED, ...SLICE_MARKS] as const;

export type Marker = Readonly<{
  kind: (typeof MARKER_KINDS)[number];
  slice: string;
  session: string;
  change: string | null;
  time: string;
  wave?: string;
  reason?: string;
}>;

export const RECHECK_PASS = "recheck-pass";

export type RecheckPass = Readonly<{
  kind: typeof RECHECK_PASS;
  slice: string;
  session: string;
  change: string | null;
  verdict_attempt: number;
  time: string;
}>;

export const VERIFY_RECHECK_PASS = "verify-recheck-pass";

export type VerifyCommandRun = Readonly<{ command: string; exit: number }>;

export type VerifyRecheckPass = Readonly<{
  kind: typeof VERIFY_RECHECK_PASS;
  slice: string;
  session: string;
  change: string | null;
  commands: readonly VerifyCommandRun[];
  time: string;
}>;

export type VerdictLogEntry = VerdictRecord | Marker | RecheckPass | VerifyRecheckPass;

export type VerdictLog = Readonly<{ entries: readonly VerdictLogEntry[]; skippedLines: number }>;

export type VerdictCapture = Omit<VerdictRecord, "time" | "attempt" | "escalated">;

export type MarkerCapture = Omit<Marker, "time">;

export function verdictsFileFor(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "verdicts.jsonl");
}

export function appendVerdict(verdictsFile: string, capture: VerdictCapture): boolean {
  return appendJsonLine<VerdictRecord>(verdictsFile, capture.session, () => {
    const arming = newestArmingOf(readVerdicts(verdictsFile).entries, capture.slice);
    return {
      time: isoTimestamp(),
      host: capture.host,
      session: capture.session,
      change: capture.change,
      slice: capture.slice,
      attempt: arming.filter(isVerifierRecord).length + 1,
      role: capture.role,
      model: capture.model,
      verdict: capture.verdict,
      verdict_shape: capture.verdict_shape,
      escalated: arming.some((entry) => isMarkerOf("escalated", entry)),
      ...(capture.batch === undefined ? {} : { batch: capture.batch }),
      ...(capture.findings === undefined ? {} : { findings: capture.findings }),
      ...(capture.bar_rechecks === undefined ? {} : { bar_rechecks: capture.bar_rechecks }),
    };
  });
}

export function appendMarker(verdictsFile: string, marker: MarkerCapture): boolean {
  return appendJsonLine<Marker>(verdictsFile, marker.session, () => ({
    kind: marker.kind,
    slice: marker.slice,
    session: marker.session,
    change: marker.change,
    time: isoTimestamp(),
    ...(marker.wave === undefined ? {} : { wave: marker.wave }),
    ...(marker.reason === undefined ? {} : { reason: marker.reason }),
  }));
}

export function newlyArmedSliceOf(preWriteSlice: string, written: ReadonlyMap<string, string>): string | undefined {
  const slice = written.get("active_slice");
  if (slice === undefined || slice === "none" || slice === preWriteSlice) return undefined;
  return written.get("verify_green") === "false" ? slice : undefined;
}

export function readVerdicts(verdictsFile: string): VerdictLog {
  const lines = (readFileIfPresent(verdictsFile) ?? "").split("\n").filter((line) => line !== "");
  const entries = lines.flatMap((line) => {
    const entry = logEntryOf(line);
    return entry === undefined ? [] : [entry];
  });
  return { entries, skippedLines: lines.length - entries.length };
}

export function verifierRecordsSinceArm(entries: readonly VerdictLogEntry[], slice: string | null): VerdictRecord[] {
  return newestArmingOf(entries, slice).filter(isVerifierRecord);
}

export function newestArmingOf(entries: readonly VerdictLogEntry[], slice: string | null): VerdictLogEntry[] {
  if (slice === null) return [];
  return armingsOf(entries).newestArmingOfSlice.get(slice) ?? [];
}

export function isMarkerOf(kind: Marker["kind"], entry: VerdictLogEntry): entry is Marker {
  return "kind" in entry && entry.kind === kind;
}

export function isRecheckPass(entry: VerdictLogEntry): entry is RecheckPass {
  return "kind" in entry && entry.kind === RECHECK_PASS;
}

export function isVerifyRecheckPass(entry: VerdictLogEntry): entry is VerifyRecheckPass {
  return "kind" in entry && entry.kind === VERIFY_RECHECK_PASS;
}

export function isVerifierRecord(entry: VerdictLogEntry): entry is VerdictRecord {
  return !("kind" in entry) && entry.role === VERIFIER_ROLE;
}

type Armings = Readonly<{
  everyArming: VerdictLogEntry[][];
  armMarkers: Marker[];
  newestArmingOfSlice: ReadonlyMap<string, VerdictLogEntry[]>;
}>;

export function armingsOf(entries: readonly VerdictLogEntry[]): Armings {
  const everyArming: VerdictLogEntry[][] = [];
  const armMarkers: Marker[] = [];
  const newestArmingOfSlice = new Map<string, VerdictLogEntry[]>();
  for (const entry of entries) {
    if (isMarkerOf("arm", entry)) {
      const arming: VerdictLogEntry[] = [];
      everyArming.push(arming);
      armMarkers.push(entry);
      newestArmingOfSlice.set(entry.slice, arming);
      continue;
    }
    if (entry.slice !== null) newestArmingOfSlice.get(entry.slice)?.push(entry);
  }
  return { everyArming, armMarkers, newestArmingOfSlice };
}

export function appendJsonLine<Line extends object>(jsonlFile: string, session: string, lineOf: () => Line): boolean {
  try {
    const line = `${JSON.stringify(lineOf())}\n`;
    withOwnerOnlyUmask(() => {
      mkdirSync(path.dirname(jsonlFile), { recursive: true });
      appendFileSync(jsonlFile, line);
    });
    return true;
  } catch (error) {
    logEvent({ event: TELEMETRY_WRITE_FAILED, session, command: causeOf(error) });
    return false;
  }
}

function logEntryOf(line: string): VerdictLogEntry | undefined {
  const parsed = jsonObjectOf(line);
  if (parsed === undefined) return undefined;
  if (parsed["kind"] === RECHECK_PASS) return recheckPassOf(parsed);
  if (parsed["kind"] === VERIFY_RECHECK_PASS) return verifyRecheckPassOf(parsed);
  if ("kind" in parsed) return markerOf(parsed);
  return verdictRecordOf(parsed);
}

function markerOf(fields: Record<string, unknown>): Marker | undefined {
  const { slice, session, change, time, wave, reason } = fields;
  const kind = MARKER_KINDS.find((value) => value === fields["kind"]);
  if (kind === undefined || !isText(slice) || !isText(session) || !isTextOrNull(change) || !isText(time)) return undefined;
  if (wave !== undefined && !isText(wave)) return undefined;
  if (reason !== undefined && !isText(reason)) return undefined;
  return { kind, slice, session, change, time, ...(wave === undefined ? {} : { wave }), ...(reason === undefined ? {} : { reason }) };
}

function recheckPassOf(fields: Record<string, unknown>): RecheckPass | undefined {
  const { slice, session, change, verdict_attempt, time } = fields;
  if (!isText(slice) || !isText(session) || !isTextOrNull(change) || !isText(time)) return undefined;
  if (typeof verdict_attempt !== "number") return undefined;
  return { kind: RECHECK_PASS, slice, session, change, verdict_attempt, time };
}

function verifyRecheckPassOf(fields: Record<string, unknown>): VerifyRecheckPass | undefined {
  const { slice, session, change, commands, time } = fields;
  if (!isText(slice) || !isText(session) || !isTextOrNull(change) || !isText(time)) return undefined;
  if (!Array.isArray(commands) || !commands.every(isVerifyCommandRun)) return undefined;
  return { kind: VERIFY_RECHECK_PASS, slice, session, change, commands, time };
}

function isVerifyCommandRun(value: unknown): value is VerifyCommandRun {
  if (typeof value !== "object" || value === null) return false;
  const { command, exit } = value as Record<string, unknown>;
  return isCommand(command) && typeof exit === "number";
}

function verdictRecordOf(fields: Record<string, unknown>): VerdictRecord | undefined {
  const { time, host, session, change, slice, attempt, role, model, verdict, verdict_shape, escalated, batch } = fields;
  const { findings, bar_rechecks } = fields;
  if (!isText(time) || !isText(session) || !isTextOrNull(change) || !isTextOrNull(slice) || !isText(role)) return undefined;
  if (!isHostName(host) || typeof attempt !== "number") return undefined;
  if (!isTextOrNull(model) || typeof escalated !== "boolean") return undefined;
  const recorded = RECORDED_VERDICTS.find((value) => value === verdict);
  const shape = VERDICT_SHAPES.find((value) => value === verdict_shape);
  if (recorded === undefined || shape === undefined) return undefined;
  if (batch !== undefined && typeof batch !== "number") return undefined;
  if (findings !== undefined && !isFindingList(findings)) return undefined;
  if (bar_rechecks !== undefined && !(Array.isArray(bar_rechecks) && bar_rechecks.every(isCommand))) return undefined;
  return {
    time,
    host,
    session,
    change,
    slice,
    attempt,
    role,
    model,
    verdict: recorded,
    verdict_shape: shape,
    escalated,
    ...(batch === undefined ? {} : { batch }),
    ...(findings === undefined ? {} : { findings }),
    ...(bar_rechecks === undefined ? {} : { bar_rechecks }),
  };
}

function isFindingList(value: unknown): value is Finding[] {
  return Array.isArray(value) && value.every(isFinding);
}

function isFinding(value: unknown): value is Finding {
  if (typeof value !== "object" || value === null) return false;
  const { finding, recheck } = value as Record<string, unknown>;
  return isText(finding) && (recheck === undefined || isCommand(recheck));
}

function isCommand(value: unknown): value is string {
  return isText(value) && value.trim() !== "";
}

const HOST_NAMES: Readonly<Record<HostName, true>> = { claude: true, opencode: true };

function isHostName(value: unknown): value is HostName {
  return isText(value) && Object.hasOwn(HOST_NAMES, value);
}

function isText(value: unknown): value is string {
  return typeof value === "string";
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}
