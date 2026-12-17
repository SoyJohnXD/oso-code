import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type BlindKeyEntry, type BundleRequest, type BundleResult, type Exclusion, exclusionOf, filesUnder, gradedRecordsIn, labelRuns } from "./blind.ts";
import { OPERATOR_LOG_FILE } from "./operator.ts";
import { EvalSetupError } from "./run-task.ts";

export const PLAN_CRITERIA = ["intent", "depth", "questions", "evidence", "contracts", "scope", "assumptions", "verification", "overall"] as const;

const RUN_FOLDER = /^([a-z]+)-\d+$/;
const CALIBRATION_LEVELS = ["high", "low"] as const;
const PLAN_FILE = "plan.md";
const CONVERSATION_FILE = "conversation.md";

type LoggedExchange = Readonly<{ tool: string; question?: string; answer?: string; text?: string; reply?: string; plan?: string }>;

type PlanSubmission = Readonly<{ entry: BlindKeyEntry; plan: string; conversation: string }>;

type PlanBundleRequest = BundleRequest & Readonly<{ calibrationDir: string }>;

export function bundlePlans(request: PlanBundleRequest): BundleResult {
  const { resultsDirs, tasks, tasksDir, out, random, calibrationDir } = request;
  const excluded: Exclusion[] = [];
  const byTask = new Map<string, PlanSubmission[]>();
  for (const resultsDir of resultsDirs) collectPlans(resultsDir, tasks, excluded, byTask);
  if (byTask.size === 0 && excluded.length === 0) throw new EvalSetupError(`no planning run folders found for tasks ${tasks?.join(",") ?? "(any)"} in ${resultsDirs.join(", ")}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const key: Record<string, BlindKeyEntry> = {};
  const counts: Record<string, number> = {};
  for (const [task, runs] of byTask) {
    counts[task] = runs.length;
    const calibration = calibrationPlans(calibrationDir, task);
    for (const { label, run } of labelRuns<PlanSubmission & { duplicate: boolean }>(task, runs, random, calibration)) {
      writePlan(path.join(out, task, label), run);
      key[label] = run.duplicate ? { ...run.entry, duplicate: true, of: run.entry.id } : run.entry;
    }
    writePlanningTask(path.join(out, task, "_task"), path.join(tasksDir, task));
  }
  writeFileSync(path.join(path.dirname(out), "key.json"), `${JSON.stringify(key, null, 2)}\n`);
  writeFileSync(path.join(path.dirname(out), "excluded.json"), `${JSON.stringify(excluded, null, 2)}\n`);
  return { skipped: [], excluded, counts };
}

function collectPlans(resultsDir: string, tasks: readonly string[] | undefined, excluded: Exclusion[], byTask: Map<string, PlanSubmission[]>): void {
  const config = path.basename(resultsDir);
  const group = path.basename(path.dirname(resultsDir));
  const records = gradedRecordsIn(resultsDir);
  for (const run of readdirSync(resultsDir).sort()) {
    const task = RUN_FOLDER.exec(run)?.[1];
    if (task === undefined || (tasks !== undefined && !tasks.includes(task))) continue;
    const id = `${group}/${config}/${run}`;
    const exclusion = exclusionOf(records.get(run));
    const log = readLog(path.join(resultsDir, run, OPERATOR_LOG_FILE));
    const handoverAt = log.findIndex((exchange) => exchange.tool === "ExitPlanMode");
    if (exclusion !== null || !log[handoverAt]?.plan?.trim()) {
      excluded.push({ id, reason: exclusion ?? "no plan was handed over" });
      continue;
    }
    const entry: BlindKeyEntry = { id, config, model: config.startsWith("opus") ? "opus" : "sonnet", duplicate: false };
    const plan = { entry, plan: log[handoverAt]!.plan ?? "", conversation: conversationOf(log.slice(0, handoverAt)) };
    byTask.set(task, [...(byTask.get(task) ?? []), plan]);
  }
}

function calibrationPlans(calibrationDir: string, task: string): PlanSubmission[] {
  return CALIBRATION_LEVELS.flatMap((level) => {
    const dir = path.join(calibrationDir, task, level);
    if (!existsSync(path.join(dir, PLAN_FILE))) return [];
    const conversation = path.join(dir, CONVERSATION_FILE);
    const entry: BlindKeyEntry = { id: `calibration/${task}/${level}`, config: `calibration-${level}`, model: "none", duplicate: false, calibration: level };
    return [{ entry, plan: readFileSync(path.join(dir, PLAN_FILE), "utf8"), conversation: existsSync(conversation) ? readFileSync(conversation, "utf8") : "" }];
  });
}

function conversationOf(exchanges: readonly LoggedExchange[]): string {
  const turns = exchanges.flatMap((exchange) => {
    if (exchange.tool === "AskUserQuestion") return [`**Planner asked:** ${exchange.question ?? ""}\n\n**Operator:** ${exchange.answer ?? ""}`];
    if (exchange.tool === "turn-end") return [`**Planner wrote:**\n\n${exchange.text ?? ""}\n\n**Operator:** ${exchange.reply ?? ""}`];
    return [];
  });
  return turns.length === 0 ? "The planner asked the operator nothing before handing the plan over.\n" : `${turns.join("\n\n---\n\n")}\n`;
}

function readLog(file: string): LoggedExchange[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as LoggedExchange);
}

function writePlan(dir: string, submission: PlanSubmission): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, PLAN_FILE), submission.plan);
  writeFileSync(path.join(dir, CONVERSATION_FILE), submission.conversation);
}

function writePlanningTask(dir: string, taskDir: string): void {
  const request = path.join(taskDir, "prompt.solo.md");
  if (!existsSync(request)) throw new EvalSetupError(`planning task ${path.basename(taskDir)} has no prompt.solo.md under ${path.dirname(taskDir)}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "request.md"), readFileSync(request));
  cpSync(path.join(taskDir, "fixture"), path.join(dir, "repo"), { recursive: true });
  writeFileSync(path.join(dir, "repo-files.txt"), `${filesUnder(path.join(taskDir, "fixture")).join("\n")}\n`);
}
