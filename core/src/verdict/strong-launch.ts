import path from "node:path";
import { isoTimestamp, readJsonLines, runsDirectoryOf } from "../state/store.ts";
import { appendJsonLine } from "./record.ts";

export type StrongClass = "opus" | "fable" | "fork";

type StrongModelClass = Exclude<StrongClass, "fork">;

const STRONG_MODEL_TOKEN = /(?:^|[^a-z])(opus|fable)(?:[^a-z]|$)/i;

export const FORK_AGENT = "fork";

type StrongLaunchRecord = Readonly<{ kind: "reason" | "used"; session: string; model: string; reason: string; time: string }>;

export type StrongLaunchReason = Readonly<{ session: string; model: string; reason: string }>;

export function strongModelClassOf(model: string): StrongModelClass | undefined {
  const token = STRONG_MODEL_TOKEN.exec(model)?.[1]?.toLowerCase();
  return token === "opus" || token === "fable" ? token : undefined;
}

export function strongClassOfReason(model: string): StrongClass | undefined {
  return model === FORK_AGENT ? FORK_AGENT : strongModelClassOf(model);
}

export function strongLaunchesFileFor(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "strong-launches.jsonl");
}

export function recordStrongLaunchReason(file: string, reason: StrongLaunchReason): boolean {
  return appendJsonLine<StrongLaunchRecord>(file, reason.session, () => ({ kind: "reason", ...reason, time: isoTimestamp() }));
}

export function consumeStrongLaunchReason(file: string, session: string, strongClass: StrongClass): boolean {
  const unused = unusedReasonsIn(readJsonLines(file).flatMap((fields) => strongLaunchRecordOf(fields) ?? []));
  const reason = unused.find((open) => open.session === session && strongClassOfReason(open.model) === strongClass);
  if (reason === undefined) return false;
  const used = (): StrongLaunchRecord => ({ kind: "used", session, model: reason.model, reason: reason.reason, time: isoTimestamp() });
  if (!appendJsonLine(file, session, used)) {
    throw new Error(`the strong-launch reason "${reason.reason}" could not be marked used in ${file}`);
  }
  return true;
}

function unusedReasonsIn(records: readonly StrongLaunchRecord[]): StrongLaunchRecord[] {
  const unused: StrongLaunchRecord[] = [];
  for (const record of records) {
    if (record.kind === "reason") {
      unused.push(record);
      continue;
    }
    const used = unused.findIndex(
      (open) => open.session === record.session && open.model === record.model && open.reason === record.reason,
    );
    if (used !== -1) unused.splice(used, 1);
  }
  return unused;
}

function strongLaunchRecordOf(fields: Record<string, unknown>): StrongLaunchRecord | undefined {
  const { kind, session, model, reason, time } = fields;
  if (kind !== "reason" && kind !== "used") return undefined;
  if (typeof session !== "string" || typeof model !== "string" || typeof reason !== "string" || typeof time !== "string") return undefined;
  return { kind, session, model, reason, time };
}
