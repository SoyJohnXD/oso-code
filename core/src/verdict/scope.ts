import { spawnSync } from "node:child_process";
import path from "node:path";
import { heldPlanOf, sliceFieldOf, sliceTextsOf } from "../state/plan.ts";
import { isoTimestamp, readFileIfPresent, runsDirectoryOf } from "../state/store.ts";
import { verifyExceptionsOf } from "./green-receipt.ts";
import { appendJsonLine } from "./record.ts";

const OUT_OF_PLAN = "out-of-plan";
const BACKTICKED = /`([^`]+)`/gu;

type OutOfPlanRecord = Readonly<{ kind: typeof OUT_OF_PLAN; slice: string; session: string; files: readonly string[]; time: string }>;

export type ThinFindings = Readonly<{
  verify_exceptions: readonly Readonly<{ slice: string; reason: string }>[];
  out_of_plan: readonly Readonly<{ slice: string; files: readonly string[] }>[];
}>;

function scopeFileFor(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "scope.jsonl");
}

export function plannedFilesOf(document: string): readonly string[] {
  return sliceTextsOf(document).flatMap((text) => [...(sliceFieldOf(text, "Files") ?? "").matchAll(BACKTICKED)].map((match) => match[1]!.trim()));
}

function isPlanned(file: string, planned: readonly string[]): boolean {
  return planned.some((entry) => file === entry || file.startsWith(entry.endsWith("/") ? entry : `${entry}/`) || globMatches(entry, file));
}

function globMatches(entry: string, file: string): boolean {
  if (!entry.includes("*")) return false;
  const pattern = entry.split("**").map((part) => part.split("*").map(escapeRegExp).join("[^/]*")).join(".*");
  return new RegExp(`^${pattern}$`, "u").test(file);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.+?^${}()|[\]\\]/gu, "\\$&");
}

function stagedFilesOf(cwd: string): readonly string[] {
  const run = spawnSync("git", ["-C", cwd, "diff", "--cached", "--name-only", "--no-renames", "-z"], { encoding: "utf8" });
  return run.status === 0 ? run.stdout.split("\0").filter((file) => file !== "") : [];
}

export function outOfPlanWarning(cwd: string, stateFile: string, session: string, slice: string): string | undefined {
  const held = heldPlanOf(cwd);
  if (held.kind === "none") return undefined;
  const planned = plannedFilesOf(held.document);
  const outside = stagedFilesOf(cwd).filter((file) => !isPlanned(file, planned));
  if (outside.length === 0) return undefined;
  const record: OutOfPlanRecord = { kind: OUT_OF_PLAN, slice, session, files: outside, time: isoTimestamp() };
  appendJsonLine(scopeFileFor(stateFile), session, () => record);
  return `oso-code: slice ${slice} commits files outside the approved plan, recorded for the final review: ${outside.join(", ")}`;
}

export function thinFindingsOf(stateFile: string): ThinFindings {
  const content = readFileIfPresent(scopeFileFor(stateFile), "skip") ?? "";
  const bySlice = new Map<string, Set<string>>();
  for (const line of content.split("\n")) {
    const record = parsedOutOfPlan(line);
    if (record === undefined) continue;
    const files = bySlice.get(record.slice) ?? new Set<string>();
    record.files.forEach((file) => files.add(file));
    bySlice.set(record.slice, files);
  }
  return {
    verify_exceptions: verifyExceptionsOf(stateFile),
    out_of_plan: [...bySlice].map(([slice, files]) => ({ slice, files: [...files] })),
  };
}

function parsedOutOfPlan(line: string): OutOfPlanRecord | undefined {
  if (line.trim() === "") return undefined;
  try {
    const value = JSON.parse(line) as Partial<OutOfPlanRecord>;
    return value.kind === OUT_OF_PLAN && typeof value.slice === "string" && Array.isArray(value.files) ? (value as OutOfPlanRecord) : undefined;
  } catch {
    return undefined;
  }
}

export function renderThinFindings({ verify_exceptions, out_of_plan }: ThinFindings): string {
  const rows = [
    ...verify_exceptions.map(({ slice, reason }) => `verify exception    ${slice}: ${reason}`),
    ...out_of_plan.map(({ slice, files }) => `out-of-plan files   ${slice}: ${files.join(", ")}`),
  ];
  return rows.length === 0 ? "" : `\nthin execution\n${rows.map((row) => `  ${row}`).join("\n")}\n`;
}
