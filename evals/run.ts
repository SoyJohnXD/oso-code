import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { OPERATOR_LIMIT } from "./lib/live-operator.ts";
import { readToken } from "./lib/eval-token.ts";
import type { Clarity } from "./lib/clarity.ts";
import { readInterrupt } from "./lib/interrupt.ts";
import { OPERATOR_KEY_FILE } from "./lib/operator.ts";
import { summarizeRuns, type MeasurementSummary, type SummarizedRun } from "./lib/summary.ts";
import { EvalSetupError, promptFileOf, runTask, SESSION_MODEL, type RunConfig, type RunRecord, type RunSettings } from "./lib/run-task.ts";
import { renderTable } from "./lib/table.ts";
import { assembleVariant, promptCommandOf, proposalsStand, soloAppendix, taskPromptsOf, wiresGitHooks } from "./lib/variant.ts";
import { KNOB_NAMES, KNOB_VOCABULARIES } from "../core/src/verdict/wave.ts";

const EVALS_DIR = path.dirname(fileURLToPath(import.meta.url));
const CHECKOUT_ROOT = path.dirname(EVALS_DIR);
const MEASURED_REPO_ROOT = process.env["OSO_EVAL_REPO_ROOT"] ?? CHECKOUT_ROOT;
const TASKS_DIR = path.join(EVALS_DIR, "tasks");
const VARIANTS_DIR = path.join(EVALS_DIR, "variants");
const VARIANT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const BASELINES_DIR = path.join(MEASURED_REPO_ROOT, "evals", "baselines");
const SMOKE_TASK = "smoke";
const SPEND_CEILING_USD = 80;
const CLARITY_COLUMNS: readonly Readonly<{ label: string; field: keyof Clarity }>[] = [
  { label: "codes", field: "bare_codes" },
  { label: "mech", field: "mechanics" },
  { label: "midrun", field: "midrun_words" },
  { label: "final", field: "final_words" },
];

type Measurement = Readonly<{
  model: string;
  config: RunConfig;
  cli_version: string;
  sha: string;
  partial: boolean;
  spent_usd: number;
  summary: MeasurementSummary;
  runs: readonly RunRecord[];
}>;

type ComparedRun = Readonly<Partial<Omit<SummarizedRun, "task">> & { task: string; clarity?: Clarity | null }>;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      runs: { type: "string", default: "2" },
      "max-budget-usd": { type: "string", default: "3.5" },
      "orchestrator-model": { type: "string", default: SESSION_MODEL },
      "timeout-ms": { type: "string", default: String(45 * 60_000) },
      out: { type: "string", default: path.join(EVALS_DIR, "results-local", new Date().toISOString().replace(/[:.]/g, "-")) },
      baseline: { type: "boolean", default: false },
      compare: { type: "string" },
      "plugin-dir": { type: "string" },
      solo: { type: "boolean", default: false },
      "semantic-operator": { type: "boolean", default: false },
      variant: { type: "string" },
      knob: { type: "string", multiple: true },
    },
  });
  const config = runConfigFrom(values.solo, values.variant, values.knob ?? []);
  const promptAppendix = config.kind === "solo" && config.variant !== undefined ? soloAppendix(CHECKOUT_ROOT, path.join(VARIANTS_DIR, config.variant)) : undefined;
  const promptCommand = config.kind === "variant" ? promptCommandOf(path.join(VARIANTS_DIR, config.variant)) : undefined;
  const wireGitHooks = config.kind === "variant" && wiresGitHooks(path.join(VARIANTS_DIR, config.variant));
  const taskPromptsDir = config.kind === "variant" ? taskPromptsOf(path.join(VARIANTS_DIR, config.variant)) : undefined;
  const standing = config.kind === "variant" && proposalsStand(path.join(VARIANTS_DIR, config.variant));
  const comparison = values.compare === undefined ? undefined : readComparison(values.compare);
  if (values.baseline) refuseDirtyTree();
  const tasks = positionals.length > 0 ? positionals : defaultTasks(values.baseline);
  const missingTask = tasks.find((task) => !existsSync(path.join(TASKS_DIR, task, "prompt.md")));
  if (missingTask !== undefined) throw new EvalSetupError(`no eval task named ${missingTask} under ${TASKS_DIR}`);
  const withoutPrompt = tasks.find((task) => !existsSync(path.join(TASKS_DIR, task, promptFileOf(config))));
  if (withoutPrompt !== undefined) {
    throw new EvalSetupError(`eval task ${withoutPrompt} has no ${promptFileOf(config)} under ${TASKS_DIR}; no run was launched`);
  }
  const semanticOperator = values["semantic-operator"];
  if (semanticOperator && (tasks.length !== 1 || !["m", "n", "o"].includes(tasks[0]!) || values.runs !== "1" || values.baseline)) {
    throw new EvalSetupError("--semantic-operator is limited to one planning task (m, n or o) with --runs 1");
  }
  const claudeBin = process.env["OSO_EVAL_CLAUDE_BIN"] ?? "claude";
  const basePluginDir = pluginDirectory(values["plugin-dir"]);
  const settings: RunSettings = {
    repoRoot: CHECKOUT_ROOT,
    semanticOperator,
    pluginDir: basePluginDir,
    config,
    claudeBin,
    orchestratorModel: modelToken(values["orchestrator-model"]),
    token: readToken(),
    ...(promptAppendix !== undefined && { promptAppendix }),
    ...(promptCommand !== undefined && { promptCommand }),
    ...(wireGitHooks && { wireGitHooks }),
    ...(taskPromptsDir !== undefined && { taskPromptsDir }),
    ...(standing && { proposalsStand: true }),
    maxBudgetUsd: positiveNumber("--max-budget-usd", values["max-budget-usd"]),
    timeoutMs: positiveNumber("--timeout-ms", values["timeout-ms"]),
  };
  const runs = positiveNumber("--runs", values.runs);
  const measurement = await measureConfigured(tasks, runs, settings, values.out);
  writeMeasurement(path.join(values.out, "results.json"), measurement);
  if (values.baseline) {
    const baselineFile = path.join(BASELINES_DIR, `${new Date().toISOString().slice(0, 10)}-${measurement.sha.slice(0, 7)}.json`);
    mkdirSync(BASELINES_DIR, { recursive: true });
    writeMeasurement(baselineFile, measurement);
    process.stdout.write(`baseline written to ${baselineFile}\n`);
  }
  process.stdout.write(summaryTable(measurement));
  if (comparison !== undefined) process.stdout.write(`\n${comparisonTable(measurement.runs, comparison)}\n`);
}

function runConfigFrom(solo: boolean, variant: string | undefined, rawKnobs: readonly string[]): RunConfig {
  const knobs = rawKnobs.length === 0 ? undefined : knobsFrom(rawKnobs);
  if (solo && knobs !== undefined) throw new EvalSetupError("--solo runs without the plugin and excludes --knob; no run was launched");
  if (variant !== undefined && !VARIANT_NAME.test(variant)) throw new EvalSetupError(`--variant ${variant} is not a variant name; no run was launched`);
  if (solo) return { kind: "solo", ...(variant !== undefined && { variant }) };
  if (variant === undefined) return { kind: "current", ...(knobs && { knobs }) };
  return { kind: "variant", variant, ...(knobs && { knobs }) };
}

function knobsFrom(raw: readonly string[]): Record<string, string> {
  const knobs: Record<string, string> = {};
  for (const assignment of raw) {
    const [name = "", value = ""] = assignment.split(/=(.*)/s);
    const knob = KNOB_NAMES.find((candidate) => candidate === name);
    if (knob === undefined) throw new EvalSetupError(`--knob ${assignment} names no knob; the knobs are ${KNOB_NAMES.join(", ")}; no run was launched`);
    const vocabulary = KNOB_VOCABULARIES[knob].map(String);
    if (!vocabulary.includes(value)) {
      throw new EvalSetupError(`--knob ${assignment} is not a value of ${knob}; the values are ${vocabulary.join(", ")}; no run was launched`);
    }
    if (knob in knobs) throw new EvalSetupError(`--knob ${knob} was given twice; no run was launched`);
    knobs[knob] = value;
  }
  return knobs;
}

async function measureConfigured(tasks: readonly string[], runsPerTask: number, settings: RunSettings, outDir: string): Promise<Measurement> {
  const { config } = settings;
  if (config.kind !== "variant") return measure(tasks, runsPerTask, settings, outDir);
  const assembled = assembleVariant(settings.pluginDir, path.join(VARIANTS_DIR, config.variant));
  try {
    return await measure(tasks, runsPerTask, { ...settings, pluginDir: assembled }, outDir);
  } finally {
    rmSync(assembled, { recursive: true, force: true });
  }
}

function pluginDirectory(raw: string | undefined): string {
  if (raw === undefined) return path.join(CHECKOUT_ROOT, "plugin");
  const dir = path.resolve(raw);
  if (!existsSync(path.join(dir, "bin", "oso-state"))) throw new EvalSetupError(`--plugin-dir ${raw} has no bin/oso-state; no run was launched`);
  return dir;
}

function readComparison(file: string): readonly ComparedRun[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new EvalSetupError(`--compare ${file} cannot be read as a results or baseline file: ${(error as Error).message}; no run was launched`);
  }
  const runs = typeof parsed === "object" && parsed !== null && "runs" in parsed ? parsed.runs : undefined;
  if (!Array.isArray(runs)) throw new EvalSetupError(`--compare ${file} has no runs array; no run was launched`);
  return runs as ComparedRun[];
}

function refuseDirtyTree(): void {
  const status = commandOutput("git", ["-C", MEASURED_REPO_ROOT, "status", "--porcelain"]);
  if (status !== "") {
    throw new EvalSetupError(
      `git tree ${MEASURED_REPO_ROOT} is dirty; --baseline needs a clean tree so the sha names what was measured: commit or stash first; no run was launched`,
    );
  }
}

function defaultTasks(baseline: boolean): string[] {
  const all = readdirSync(TASKS_DIR);
  return baseline ? all.filter((task) => task !== SMOKE_TASK && !existsSync(path.join(TASKS_DIR, task, OPERATOR_KEY_FILE))) : all;
}

function writeMeasurement(file: string, measurement: Measurement): void {
  writeFileSync(file, `${JSON.stringify(measurement, null, 2)}\n`);
}

function modelToken(raw: string): string {
  if (raw.trim() === "" || raw.startsWith("-")) throw new EvalSetupError(`--orchestrator-model ${raw} is not a model id`);
  return raw;
}

function positiveNumber(flag: string, raw: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new EvalSetupError(`${flag} ${raw} is not a positive number`);
  return value;
}

async function measure(tasks: readonly string[], runsPerTask: number, settings: RunSettings, outDir: string): Promise<Measurement> {
  mkdirSync(outDir, { recursive: true });
  const runs: RunRecord[] = [];
  let spentUsd = 0;
  let partial = false;
  measuring: for (const task of tasks) {
    for (let run = 1; run <= runsPerTask; run += 1) {
      const runCapUsd = settings.maxBudgetUsd * (readInterrupt(path.join(TASKS_DIR, task)) === null ? 1 : 2) + (settings.semanticOperator ? OPERATOR_LIMIT : 0);
      if (spentUsd + runCapUsd > SPEND_CEILING_USD) {
        partial = true;
        process.stderr.write(`spend ceiling ${SPEND_CEILING_USD} USD would be exceeded; measurement aborted as partial\n`);
        break measuring;
      }
      const taskRun = { task, run, taskDir: path.join(TASKS_DIR, task), outDir: path.join(outDir, `${task}-${run}`) };
      const record = await runTask(taskRun, settings);
      spentUsd += record.spend_bound_usd ?? runCapUsd;
      runs.push(record);
    }
  }
  return {
    model: settings.orchestratorModel,
    config: settings.config,
    cli_version: commandOutput(settings.claudeBin, ["--version"]),
    sha: commandOutput("git", ["-C", MEASURED_REPO_ROOT, "rev-parse", "HEAD"]),
    partial,
    spent_usd: spentUsd,
    summary: summarizeRuns(runs, settings.maxBudgetUsd),
    runs,
  };
}

function commandOutput(command: string, args: readonly string[]): string {
  const run = spawnSync(command, args, { encoding: "utf8" });
  if (run.status !== 0) throw new EvalSetupError(`${command} ${args.join(" ")} failed: ${run.error?.message ?? run.stderr.trim()}`);
  return run.stdout.trim();
}

function summaryTable(measurement: Measurement): string {
  const shown = (value: number | null, render: (present: number) => string) => (value === null ? "—" : render(value));
  const header = ["task", "run", "outcome", "wall", "turns", "waits", "tokens", "agents", "cost", "rounds", "codes", "mech", "midrun", "reason"];
  const rows = measurement.runs.map((record) => [
    record.task,
    String(record.run),
    record.outcome,
    `${Math.round(record.wall_ms / 1000)}s`,
    shown(record.turns, String),
    shown(record.timed_waits, String),
    shown(record.tokens, String),
    record.agent_tokens === null ? "—" : `${record.agent_tokens.main}/${record.agent_tokens.subagents}`,
    shown(record.cost_usd, (cost) => `$${cost.toFixed(2)}`),
    record.rounds === null ? "—" : `max ${record.rounds.max} / median ${record.rounds.median}`,
    shown(record.clarity?.bare_codes ?? null, String),
    shown(record.clarity?.mechanics ?? null, String),
    shown(record.clarity?.midrun_words ?? null, String),
    record.reason,
  ]);
  const footer = `${measurement.model} · ${measurement.cli_version} · spent $${measurement.spent_usd.toFixed(2)}${measurement.partial ? " · PARTIAL" : ""}`;
  return `${[renderTable(header, rows), footer].join("\n")}\n`;
}

function comparisonTable(runs: readonly RunRecord[], compared: readonly ComparedRun[]): string {
  const tasks = [...new Set(runs.map((record) => record.task))];
  const header = ["task", ...CLARITY_COLUMNS.map((column) => column.label)];
  const rows = tasks.map((task) => [
    task,
    ...CLARITY_COLUMNS.map(({ field }) => `${meanClarity(compared, task, field)} vs ${meanClarity(runs, task, field)}`),
  ]);
  return `clarity, mean per run: compared file vs this measurement\n${renderTable(header, rows)}\n\n${costTable(runs, compared, tasks)}`;
}

function costTable(runs: readonly RunRecord[], compared: readonly ComparedRun[], tasks: readonly string[]): string {
  const was = summarizeRuns(compared.map(comparedAsSummarized), 0);
  const now = summarizeRuns(runs, 0);
  const share = (value: number) => `${(value * 100).toFixed(0)}%`;
  const cost = (value: number) => `$${value.toFixed(2)}`;
  const pair = (before: number | null | undefined, after: number | null | undefined, render: (value: number) => string) =>
    `${before == null ? "—" : render(before)} vs ${after == null ? "—" : render(after)}`;
  const rows = ["all", ...tasks].map((task) => {
    const [before, after] = task === "all" ? [was, now] : [was.tasks[task], now.tasks[task]];
    return [
      task,
      pair(before?.tokens_per_run, after?.tokens_per_run, (value) => String(Math.round(value))),
      pair(before?.opus_share, after?.opus_share, share),
      pair(before?.cost_per_pass, after?.cost_per_pass, cost),
    ];
  });
  return `tokens per run, opus share, cost per pass: compared file vs this measurement\n${renderTable(["task", "tokens", "opus", "cost/pass"], rows)}`;
}

function comparedAsSummarized(record: ComparedRun): SummarizedRun {
  return { task: record.task, outcome: record.outcome ?? "error", tokens: record.tokens ?? null, cost_usd: record.cost_usd ?? null, tokens_by_model: record.tokens_by_model };
}

function meanClarity(records: readonly ComparedRun[], task: string, field: keyof Clarity): string {
  const values = records.flatMap((record) => (record.task === task && record.clarity ? [record.clarity[field]] : []));
  if (values.length === 0) return "—";
  return (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1);
}

main().catch((error: unknown) => {
  if (!(error instanceof EvalSetupError)) throw error;
  process.stderr.write(`evals: ${error.message}\n`);
  process.exitCode = 1;
});
