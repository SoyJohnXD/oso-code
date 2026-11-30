import path from "node:path";
import { isoTimestamp, jsonObjectOf, readFileIfPresent, runsDirectoryOf } from "../state/store.ts";
import { appendJsonLine } from "./record.ts";

export const LAUNCH_RISKS = ["low", "high", "none"] as const;

export type LaunchRisk = (typeof LAUNCH_RISKS)[number];

export const LAUNCH_EFFORTS = ["low", "medium", "high", "xhigh", "max", "default"] as const;

export type LaunchEffort = (typeof LAUNCH_EFFORTS)[number];

export type LaunchRecord = Readonly<{
  kind: "launch";
  slice: string;
  model: string;
  effort: LaunchEffort;
  risk: LaunchRisk;
  change: string | null;
  session: string | null;
  time: string;
}>;

export function launchesFileFor(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "launches.jsonl");
}

export function appendLaunch(launchesFile: string, launch: Omit<LaunchRecord, "kind" | "time">): boolean {
  return appendJsonLine<LaunchRecord>(launchesFile, launch.session ?? "", () => ({ kind: "launch", ...launch, time: isoTimestamp() }));
}

export function readLaunches(launchesFile: string): readonly LaunchRecord[] {
  return (readFileIfPresent(launchesFile) ?? "")
    .split("\n")
    .filter((line) => line !== "")
    .flatMap((line) => {
      const entry = jsonObjectOf(line);
      const launch = entry === undefined ? undefined : launchOf(entry);
      return launch === undefined ? [] : [launch];
    });
}

function launchOf(fields: Record<string, unknown>): LaunchRecord | undefined {
  const { kind, slice, model, effort, risk, change, session, time } = fields;
  if (kind !== "launch" || typeof slice !== "string" || typeof model !== "string" || typeof time !== "string") return undefined;
  if (change !== null && typeof change !== "string") return undefined;
  const knownEffort = LAUNCH_EFFORTS.find((value) => value === effort);
  const knownRisk = LAUNCH_RISKS.find((value) => value === risk);
  if (knownEffort === undefined || knownRisk === undefined) return undefined;
  return { kind, slice, model, effort: knownEffort, risk: knownRisk, change, session: typeof session === "string" ? session : null, time };
}
