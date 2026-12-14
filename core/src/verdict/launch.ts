import path from "node:path";
import { isoTimestamp, readJsonLines, runsDirectoryOf } from "../state/store.ts";
import { isSliceId } from "./grammar.ts";
import {
  appendJsonLine,
  armingsOf,
  isMarkerOf,
  isRecheckPass,
  isVerifierRecord,
  isVerifyRecheckPass,
  type VerdictLogEntry,
} from "./record.ts";
import { knobRecord, type ProfileKnobs, type WaveRecord } from "./wave.ts";

export const LAUNCH_RISKS = ["low", "high", "none"] as const;

export type LaunchRisk = (typeof LAUNCH_RISKS)[number];

export const LAUNCH_EFFORTS = ["low", "medium", "high", "xhigh", "max", "default"] as const;

export type LaunchEffort = (typeof LAUNCH_EFFORTS)[number];

export const LAUNCH_ROUTES = ["inline", "fresh", "continued", "piece"] as const;

export type LaunchRoute = (typeof LAUNCH_ROUTES)[number];

export const DEFAULT_LAUNCH_ROUTE: LaunchRoute = "fresh";

type LaunchPath =
  | Readonly<{ route: "continued"; child: string }>
  | Readonly<{ route: Exclude<LaunchRoute, "continued">; child: string | null }>;

type LaunchFields = Readonly<{
  slice: string;
  model: string;
  effort: LaunchEffort;
  risk: LaunchRisk;
  files: readonly string[];
  change: string | null;
  session: string | null;
}>;

export type LaunchRecord = Readonly<{ kind: "launch"; time: string }> & LaunchFields & LaunchPath;

export const APPLIER_OUTCOMES = ["done", "blocked", "empty"] as const;

type ApplierReportOutcome = (typeof APPLIER_OUTCOMES)[number];

export type ApplierDoneRecord = Readonly<{
  kind: "applier-done";
  slice: string;
  child: string;
  outcome: ApplierReportOutcome;
  change: string | null;
  session: string | null;
  time: string;
}>;

export type LaunchLog = readonly (LaunchRecord | ApplierDoneRecord)[];

export function launchesFileFor(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "launches.jsonl");
}

export function isChildId(value: string): boolean {
  return isSliceId(value);
}

export function launchPathOf(route: string, child: string | undefined): LaunchPath | undefined {
  const knownRoute = LAUNCH_ROUTES.find((value) => value === route);
  if (knownRoute === undefined || (child !== undefined && !isChildId(child))) return undefined;
  if (knownRoute === "continued") return child === undefined ? undefined : { route: knownRoute, child };
  return { route: knownRoute, child: child ?? null };
}

export function launchKnobRefusal(launch: Readonly<{ slice: string; risk: LaunchRisk }> & LaunchPath, knobs: ProfileKnobs): string | undefined {
  if (launch.route === "inline" && launch.risk === "high" && knobs.inline_high === "off") {
    return `${knobRecord("inline_high")}=off in the model profile sends every high-risk slice to an applier — launch ${launch.slice} fresh`;
  }
  if (launch.route === "continued" && knobs.continue_fixes === "off") {
    const fresh = `launch ${launch.slice} fresh rather than continuing ${launch.child}`;
    return `${knobRecord("continue_fixes")}=off in the model profile makes every fix round a fresh launch — ${fresh}`;
  }
  return undefined;
}

export function appendLaunch(launchesFile: string, launch: LaunchFields & LaunchPath): boolean {
  return appendJsonLine<LaunchRecord>(launchesFile, launch.session ?? "", () => ({ kind: "launch", ...launch, time: isoTimestamp() }));
}

export function appendApplierDone(launchesFile: string, done: Omit<ApplierDoneRecord, "kind" | "time">): boolean {
  return appendJsonLine<ApplierDoneRecord>(launchesFile, done.session ?? "", () => ({
    kind: "applier-done",
    ...done,
    time: isoTimestamp(),
  }));
}

export function readLaunchLog(launchesFile: string): LaunchLog {
  return readJsonLines(launchesFile).flatMap((fields) => launchOf(fields) ?? applierDoneOf(fields) ?? []);
}

function launchOf(fields: Record<string, unknown>): LaunchRecord | undefined {
  const { kind, slice, model, effort, risk, change, session, route, child, time, files } = fields;
  if (kind !== "launch" || typeof slice !== "string" || typeof model !== "string" || typeof time !== "string") return undefined;
  if (change !== null && typeof change !== "string") return undefined;
  const knownEffort = LAUNCH_EFFORTS.find((value) => value === effort);
  const knownRisk = LAUNCH_RISKS.find((value) => value === risk);
  const launchPath = launchPathOf(
    typeof route === "string" ? route : DEFAULT_LAUNCH_ROUTE,
    typeof child === "string" ? child : undefined,
  );
  if (knownEffort === undefined || knownRisk === undefined || launchPath === undefined) return undefined;
  const recordedSession = typeof session === "string" ? session : null;
  const recordedFiles = Array.isArray(files) && files.every((file) => typeof file === "string") ? (files as string[]) : [];
  return { kind, slice, model, effort: knownEffort, risk: knownRisk, files: recordedFiles, change, session: recordedSession, ...launchPath, time };
}

function applierDoneOf(fields: Record<string, unknown>): ApplierDoneRecord | undefined {
  const { kind, slice, child, outcome, change, session, time } = fields;
  if (kind !== "applier-done" || typeof slice !== "string" || typeof child !== "string" || typeof time !== "string") return undefined;
  if (change !== null && typeof change !== "string") return undefined;
  const knownOutcome = APPLIER_OUTCOMES.find((value) => value === outcome);
  if (knownOutcome === undefined) return undefined;
  return { kind, slice, child, outcome: knownOutcome, change, session: typeof session === "string" ? session : null, time };
}

const FIX_LAUNCH_CAP = 4;

const BUILD_LAUNCHES = 1;

export const BLOCKED_STREAK_TO_ESCALATE = 2;

export function launchesSinceArming(log: LaunchLog, armedAt: string | null, slice: string): LaunchRecord[] {
  return log.filter(
    (entry): entry is LaunchRecord =>
      entry.kind === "launch" && entry.slice === slice && (armedAt === null || Date.parse(entry.time) >= Date.parse(armedAt)),
  );
}

export function newestArmTimeOf(entries: readonly VerdictLogEntry[], slice: string): string | null {
  return armingsOf(entries).armMarkers.filter((marker) => marker.slice === slice).at(-1)?.time ?? null;
}

export function isEscalatedSinceArming(entries: readonly VerdictLogEntry[], slice: string): boolean {
  const arming = armingsOf(entries).newestArmingOfSlice.get(slice) ?? [];
  return arming.some((entry) => isMarkerOf("escalated", entry));
}

export function fixLaunchRefusal(log: LaunchLog, entries: readonly VerdictLogEntry[], slice: string): string | undefined {
  if (isEscalatedSinceArming(entries, slice)) return undefined;
  const buildAndFixLaunches = launchesSinceArming(log, newestArmTimeOf(entries, slice), slice).filter(({ route }) => route !== "piece");
  const fixLaunches = buildAndFixLaunches.length - BUILD_LAUNCHES;
  if (fixLaunches < FIX_LAUNCH_CAP) return undefined;
  return `slice ${slice} already has ${FIX_LAUNCH_CAP} fix launches — a further fix launch needs the slice escalated: record oso-state mark escalated ${slice} only when the operator grants more rounds, and under AUTO park the run`;
}

export function hasBlockedStreak(log: LaunchLog, armedAt: string | null, slice: string): boolean {
  const pieceChildren = new Set(
    log.flatMap((entry) => (entry.kind === "launch" && entry.slice === slice && entry.route === "piece" && entry.child !== null ? [entry.child] : [])),
  );
  const reports = log.filter(
    (entry): entry is ApplierDoneRecord =>
      entry.kind === "applier-done" &&
      entry.slice === slice &&
      !pieceChildren.has(entry.child) &&
      (armedAt === null || Date.parse(entry.time) >= Date.parse(armedAt)),
  );
  const newest = reports.slice(-BLOCKED_STREAK_TO_ESCALATE);
  return newest.length === BLOCKED_STREAK_TO_ESCALATE && newest.every((report) => report.outcome === "blocked");
}

export type IntegrationVerifierTier = "default" | "strong";

export function launchesOfWave(log: LaunchLog, wave: WaveRecord): LaunchRecord[] {
  const members = wave.slices.map(({ slice }) => slice);
  return log.filter((entry): entry is LaunchRecord => entry.kind === "launch" && members.includes(entry.slice) && Date.parse(entry.time) >= Date.parse(wave.time));
}

export function pieceLaunchRefusal(entries: readonly VerdictLogEntry[], slice: string, sinceTime: number): string | undefined {
  const judged = entries.some(
    (entry) =>
      entry.slice === slice &&
      (isVerifierRecord(entry) || isRecheckPass(entry) || isVerifyRecheckPass(entry)) &&
      Date.parse(entry.time) >= sinceTime,
  );
  if (!judged) return undefined;
  return `slice ${slice} already has a verdict since its wave start, and after a verdict a launch is a fix — launch it fresh or continued, never as a piece`;
}

export function openLaunches(log: LaunchLog, sinceTime: number): LaunchRecord[] {
  const open: LaunchRecord[] = [];
  for (const entry of log) {
    if (entry.kind === "launch") {
      if (entry.route !== "inline" && Date.parse(entry.time) >= sinceTime) open.push(entry);
      continue;
    }
    const closed = launchClosedBy(open, entry);
    if (closed !== undefined) open.splice(open.indexOf(closed), 1);
  }
  return open;
}

export function overlapCandidates(log: LaunchLog, sinceTime: number): LaunchRecord[] {
  const inline = log.filter((entry): entry is LaunchRecord => entry.kind === "launch" && entry.route === "inline" && Date.parse(entry.time) >= sinceTime);
  return [...openLaunches(log, sinceTime), ...inline];
}

function launchClosedBy(open: readonly LaunchRecord[], read: ApplierDoneRecord): LaunchRecord | undefined {
  const readable = open.filter(
    (launch) =>
      launch.slice === read.slice && (launch.change === null || read.change === null || launch.change === read.change),
  );
  const ownChild = readable.filter((launch) => launch.child === read.child).at(-1);
  return ownChild ?? readable.filter((launch) => launch.child === null).at(-1);
}

export function fileOverlapWarnings(open: readonly LaunchRecord[], wave: WaveRecord, files: readonly string[]): string[] {
  const members = wave.slices.map(({ slice }) => slice);
  return open
    .filter((launch) => members.includes(launch.slice))
    .flatMap((launch) =>
      files
        .filter((file) => launch.files.includes(file))
        .map((file) => `${file} is also named by the open ${launch.route} launch of ${launch.slice}${launch.child === null ? "" : ` (${launch.child})`}`),
    );
}
