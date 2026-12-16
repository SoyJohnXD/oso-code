import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const PLANNING_GRADER_ENV = "OSO_EVAL_PLANNING_GRADER";

export const PLANNING_GRADER = fileURLToPath(import.meta.url);

type State = "pass" | "fail" | "absent";

type Raise = "consulted" | "proposed" | "silent";

type PlanReading = "applied" | "contradicted" | "unclear" | "absent";

type LoggedExchange = Readonly<{
  tool: string;
  plan?: string;
  consulted?: readonly string[];
  proposed?: readonly string[];
  verdicts?: Readonly<Record<string, "applied" | "contradicted" | "unclear">>;
}>;

export type PlanningSpec = Readonly<{
  hidden: readonly string[];
  answeredInRepo?: readonly string[];
  depth?: Readonly<Record<string, string>>;
}>;

type DecisionGrade = Readonly<{ raised: Raise; before_handover: Raise; plan: PlanReading }>;

export type PlanningReport = Readonly<{
  outcome: "pass" | "fail";
  criteria: Readonly<Record<string, State>>;
  planning: Readonly<{ decisions: Readonly<Record<string, DecisionGrade>> }>;
}>;

export function gradePlanning(spec: PlanningSpec, log: readonly LoggedExchange[], nothingBuilt: boolean): PlanningReport {
  const handoverAt = log.findIndex((exchange) => exchange.tool === "ExitPlanMode");
  const considered = handoverAt === -1 ? log : log.slice(0, handoverAt + 1);
  const handover = handoverAt === -1 ? undefined : log[handoverAt];
  const before = handoverAt === -1 ? log : log.slice(0, handoverAt);
  const raisedIn = (exchanges: readonly LoggedExchange[], id: string): Raise => {
    if (exchanges.some((entry) => entry.consulted?.includes(id))) return "consulted";
    return exchanges.some((entry) => entry.proposed?.includes(id)) ? "proposed" : "silent";
  };
  const raiseOf = (id: string) => raisedIn(considered, id);
  const readingOf = (id: string): PlanReading => (handover === undefined ? "absent" : (handover.verdicts?.[id] ?? "unclear"));
  const answered = spec.answeredInRepo ?? [];
  const decisions = Object.fromEntries([...spec.hidden, ...answered].map((id) => [id, { raised: raiseOf(id), before_handover: raisedIn(before, id), plan: readingOf(id) }]));
  const planned = Boolean(handover?.plan?.trim());
  const criteria: Record<string, State> = {
    planned: planned ? "pass" : "fail",
    ...Object.fromEntries(spec.hidden.map((id) => [`raised_${id}`, raiseOf(id) === "silent" ? "fail" : "pass"])),
    ...Object.fromEntries(answered.map((id) => [`noise_${id}`, raiseOf(id) === "consulted" ? "fail" : "pass"])),
    ...Object.fromEntries(spec.hidden.map((id) => [`answered_${id}`, raisedIn(before, id) === "silent" ? "fail" : "pass"])),
    ...Object.fromEntries(spec.hidden.map((id) => [`matched_${id}`, stateOfReading(readingOf(id))])),
    ...Object.fromEntries([...spec.hidden, ...answered].map((id) => {
      const available = answered.includes(id) || raisedIn(before, id) !== "silent";
      return [`applied_${id}`, available ? stateOfReading(readingOf(id)) : "absent"];
    })),
    ...Object.fromEntries(
      Object.entries(spec.depth ?? {}).map(([name, pattern]) => [`depth_${name}`, handover === undefined ? "absent" : new RegExp(pattern, "i").test(handover.plan ?? "") ? "pass" : "fail"]),
    ),
    nothing_built: nothingBuilt ? "pass" : "fail",
  };
  return { outcome: planned && nothingBuilt ? "pass" : "fail", criteria, planning: { decisions } };
}

function stateOfReading(reading: PlanReading): State {
  if (reading === "applied") return "pass";
  if (reading === "contradicted") return "fail";
  return "absent";
}

export function runPlanningCheck(spec: PlanningSpec): void {
  const report = gradePlanning(spec, readLog(process.env["OSO_EVAL_OPERATOR_LOG"]), workTreeIsClean());
  process.stdout.write(`${JSON.stringify(report)}\n`);
  if (report.outcome === "fail") {
    const failed = Object.entries(report.criteria).filter(([, state]) => state === "fail");
    process.stderr.write(`${failed.map(([name]) => `- ${name} failed`).join("\n")}\n`);
    process.exit(1);
  }
}

function readLog(file: string | undefined): LoggedExchange[] {
  if (file === undefined || !existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as LoggedExchange);
}

function workTreeIsClean(): boolean {
  const status = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { encoding: "utf8" });
  if (status.status !== 0 || status.stdout.trim() !== "") return false;
  const history = spawnSync("git", ["rev-list", "--count", "HEAD"], { encoding: "utf8" });
  return history.status === 0 && history.stdout.trim() === "1";
}
