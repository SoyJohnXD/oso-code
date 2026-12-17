import { spawnSync } from "node:child_process";
import path from "node:path";
import { heldPlanOf, sliceFieldOf, sliceRepositoryOf, sliceTextsOf } from "../state/plan.ts";
import { gitTopLevelOf, isoTimestamp, readFileIfPresent, runsDirectoryOf } from "../state/store.ts";
import { verifyExceptionsOf } from "./green-receipt.ts";
import { appendJsonLine } from "./record.ts";

const OUT_OF_PLAN = "out-of-plan";
const BACKTICKED = /`([^`]+)`/gu;

type OutOfPlanRecord = Readonly<{ kind: typeof OUT_OF_PLAN; slice: string; session: string; plan_digest: string; files: readonly string[]; time: string }>;

export type ThinFindings = Readonly<{
  verify_exceptions: readonly Readonly<{ slice: string; reason: string }>[];
  out_of_plan: readonly Readonly<{ slice: string; files: readonly string[] }>[];
}>;

function scopeFileFor(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "scope.jsonl");
}

export function plannedFilesOf(document: string, belongs: (sliceText: string) => boolean = () => true): readonly string[] {
  return sliceTextsOf(document).filter(belongs).flatMap((text) => [...(sliceFieldOf(text, "Files") ?? "").matchAll(BACKTICKED)].map((match) => match[1]!.trim()));
}

function isPlanned(file: string, planned: readonly string[]): boolean {
  return planned.some((entry) => file === entry || file.startsWith(entry.endsWith("/") ? entry : `${entry}/`) || globMatches(entry, file));
}

const GLOB_PIECE = /\*\*\/|\*\*|\*|\?|[^*?]+/gu;

function globMatches(entry: string, file: string): boolean {
  if (!/[*?]/u.test(entry)) return false;
  const pattern = (entry.match(GLOB_PIECE) ?? []).map(globPieceAsRegExp).join("");
  return new RegExp(`^${pattern}$`, "u").test(file);
}

function globPieceAsRegExp(piece: string): string {
  if (piece === "**/") return "(?:.*/)?";
  if (piece === "**") return ".*";
  if (piece === "*") return "[^/]*";
  if (piece === "?") return "[^/]";
  return piece.replace(/[.+^${}()|[\]\\]/gu, "\\$&");
}

function stagedFilesOf(cwd: string): readonly string[] | undefined {
  const run = spawnSync("git", ["-C", cwd, "diff", "--cached", "--name-only", "--no-renames", "-z"], { encoding: "utf8" });
  return run.status === 0 ? run.stdout.split("\0").filter((file) => file !== "") : undefined;
}

export function outOfPlanWarning(cwd: string, stateFile: string, session: string, slice: string): string | undefined {
  const held = heldPlanOf(cwd);
  if (held.kind === "none") return undefined;
  const staged = stagedFilesOf(cwd);
  if (staged === undefined) return `oso-code: slice ${slice}'s staged files could not be listed, so this commit's scope was not checked`;
  const here = gitTopLevelOf(cwd);
  const planned = plannedFilesOf(held.current, (text) => here !== undefined && sliceRepositoryOf(held.root, text, here).kind === "here");
  const outside = staged.filter((file) => !isPlanned(file, planned));
  if (outside.length === 0) return undefined;
  const record: OutOfPlanRecord = { kind: OUT_OF_PLAN, slice, session, plan_digest: held.identity, files: outside, time: isoTimestamp() };
  const recorded = appendJsonLine(scopeFileFor(stateFile), session, () => record);
  const fate = recorded ? "recorded for the final review" : "NOT recorded, so the final review will not see them unless you report them";
  return `oso-code: slice ${slice} commits files outside the approved plan, ${fate}: ${outside.join(", ")}`;
}

export function thinFindingsOf(stateFile: string, planDigest: string | undefined): ThinFindings {
  if (planDigest === undefined) return { verify_exceptions: [], out_of_plan: [] };
  const content = readFileIfPresent(scopeFileFor(stateFile), "skip") ?? "";
  const bySlice = new Map<string, Set<string>>();
  for (const line of content.split("\n")) {
    const record = parsedOutOfPlan(line);
    if (record === undefined || record.plan_digest !== planDigest) continue;
    const files = bySlice.get(record.slice) ?? new Set<string>();
    record.files.forEach((file) => files.add(file));
    bySlice.set(record.slice, files);
  }
  return {
    verify_exceptions: verifyExceptionsOf(stateFile, planDigest),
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
