import path from "node:path";
import { isoTimestamp, jsonObjectOf, readFileIfPresent, runsDirectoryOf } from "../state/store.ts";
import { isSliceId } from "./grammar.ts";
import { appendJsonLine } from "./record.ts";
import { knobRecord, type ProfileKnobs } from "./wave.ts";

export const LAUNCH_RISKS = ["low", "high", "none"] as const;

export type LaunchRisk = (typeof LAUNCH_RISKS)[number];

export const LAUNCH_EFFORTS = ["low", "medium", "high", "xhigh", "max", "default"] as const;

export type LaunchEffort = (typeof LAUNCH_EFFORTS)[number];

export const LAUNCH_ROUTES = ["inline", "fresh", "continued"] as const;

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
  return (readFileIfPresent(launchesFile) ?? "")
    .split("\n")
    .filter((line) => line !== "")
    .flatMap((line) => {
      const fields = jsonObjectOf(line);
      const entry = fields === undefined ? undefined : (launchOf(fields) ?? applierDoneOf(fields));
      return entry === undefined ? [] : [entry];
    });
}

function launchOf(fields: Record<string, unknown>): LaunchRecord | undefined {
  const { kind, slice, model, effort, risk, change, session, route, child, time } = fields;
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
  return { kind, slice, model, effort: knownEffort, risk: knownRisk, change, session: recordedSession, ...launchPath, time };
}

function applierDoneOf(fields: Record<string, unknown>): ApplierDoneRecord | undefined {
  const { kind, slice, child, outcome, change, session, time } = fields;
  if (kind !== "applier-done" || typeof slice !== "string" || typeof child !== "string" || typeof time !== "string") return undefined;
  if (change !== null && typeof change !== "string") return undefined;
  const knownOutcome = APPLIER_OUTCOMES.find((value) => value === outcome);
  if (knownOutcome === undefined) return undefined;
  return { kind, slice, child, outcome: knownOutcome, change, session: typeof session === "string" ? session : null, time };
}
