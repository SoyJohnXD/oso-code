import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import {
  causeOf,
  isoTimestamp,
  jsonObjectOf,
  logEvent,
  readFileIfPresent,
  runsDirectoryOf,
  withOwnerOnlyUmask,
} from "../state/store.ts";

const TELEMETRY_WRITE_FAILED = "telemetry-write-failed";

export const SLICE_MARKS = ["diagnosed", "escalated", "empty-result"] as const;

const MARKER_KINDS = ["arm", ...SLICE_MARKS] as const;

const RETIRED_ENTRY_KINDS: readonly unknown[] = ["risk-high", "batch-blocked", "verify-recheck-pass", "recheck-pass"];

export type Marker = Readonly<{
  kind: (typeof MARKER_KINDS)[number];
  slice: string;
  session: string;
  change: string | null;
  time: string;
}>;

export type VerdictLog = Readonly<{ entries: readonly Marker[]; skippedLines: number }>;

export type MarkerCapture = Omit<Marker, "time">;

export function verdictsFileFor(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "verdicts.jsonl");
}

export function appendMarker(verdictsFile: string, marker: MarkerCapture): boolean {
  return appendJsonLine<Marker>(verdictsFile, marker.session, () => ({
    kind: marker.kind,
    slice: marker.slice,
    session: marker.session,
    change: marker.change,
    time: isoTimestamp(),
  }));
}

export function switchedSliceOf(preWriteSlice: string, written: ReadonlyMap<string, string>): string | undefined {
  const slice = written.get("active_slice");
  return slice === undefined || slice === "none" || slice === preWriteSlice ? undefined : slice;
}

export function newlyArmedSliceOf(preWriteSlice: string, written: ReadonlyMap<string, string>): string | undefined {
  const slice = switchedSliceOf(preWriteSlice, written);
  return written.get("verify_green") === "false" ? slice : undefined;
}

export function readVerdicts(verdictsFile: string): VerdictLog {
  const readings = (readFileIfPresent(verdictsFile) ?? "").split("\n").filter((line) => line !== "").map(logEntryOf);
  const entries = readings.flatMap((entry) => (entry === undefined || entry === RETIRED ? [] : [entry]));
  return { entries, skippedLines: readings.filter((entry) => entry === undefined).length };
}

export function newestArmingOf(entries: readonly Marker[], slice: string | null): Marker[] {
  if (slice === null) return [];
  return armingsOf(entries).newestArmingOfSlice.get(slice) ?? [];
}

export function isMarkerOf(kind: Marker["kind"], entry: Marker): boolean {
  return entry.kind === kind;
}

type Armings = Readonly<{
  everyArming: Marker[][];
  armMarkers: Marker[];
  newestArmingOfSlice: ReadonlyMap<string, Marker[]>;
}>;

export function armingsOf(entries: readonly Marker[]): Armings {
  const everyArming: Marker[][] = [];
  const armMarkers: Marker[] = [];
  const newestArmingOfSlice = new Map<string, Marker[]>();
  for (const entry of entries) {
    if (isMarkerOf("arm", entry)) {
      const arming: Marker[] = [];
      everyArming.push(arming);
      armMarkers.push(entry);
      newestArmingOfSlice.set(entry.slice, arming);
      continue;
    }
    newestArmingOfSlice.get(entry.slice)?.push(entry);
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

const RETIRED = "retired";

function logEntryOf(line: string): Marker | typeof RETIRED | undefined {
  const parsed = jsonObjectOf(line);
  if (parsed === undefined) return undefined;
  if (RETIRED_ENTRY_KINDS.includes(parsed["kind"]) || !("kind" in parsed)) return RETIRED;
  return markerOf(parsed);
}

function markerOf(fields: Record<string, unknown>): Marker | undefined {
  const { slice, session, change, time } = fields;
  const kind = MARKER_KINDS.find((value) => value === fields["kind"]);
  if (kind === undefined || !isText(slice) || !isText(session) || !isTextOrNull(change) || !isText(time)) return undefined;
  return { kind, slice, session, change, time };
}

function isText(value: unknown): value is string {
  return typeof value === "string";
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}
