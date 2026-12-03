import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { runTask, SESSION_MODEL, type RunRecord, type RunSettings } from "./lib/run-task.ts";

const EVALS_DIR = path.dirname(fileURLToPath(import.meta.url));
const CHECKOUT_ROOT = path.dirname(EVALS_DIR);
const MEASURED_REPO_ROOT = process.env["OSO_EVAL_REPO_ROOT"] ?? CHECKOUT_ROOT;
const TASKS_DIR = path.join(EVALS_DIR, "tasks");
const BASELINES_DIR = path.join(MEASURED_REPO_ROOT, "evals", "baselines");
const SMOKE_TASK = "smoke";
const SPEND_CEILING_USD = 30;

type Measurement = Readonly<{
  model: string;
  cli_version: string;
  sha: string;
  partial: boolean;
  spent_usd: number;
  runs: readonly RunRecord[];
}>;

class EvalSetupError extends Error {}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      runs: { type: "string", default: "2" },
      "max-budget-usd": { type: "string", default: "3.5" },
      "timeout-ms": { type: "string", default: String(45 * 60_000) },
      out: { type: "string", default: path.join(EVALS_DIR, "results-local", new Date().toISOString().replace(/[:.]/g, "-")) },
      baseline: { type: "boolean", default: false },
    },
  });
  if (values.baseline) refuseDirtyTree();
  const tasks = positionals.length > 0 ? positionals : defaultTasks(values.baseline);
  const missingTask = tasks.find((task) => !existsSync(path.join(TASKS_DIR, task, "prompt.md")));
  if (missingTask !== undefined) throw new EvalSetupError(`no eval task named ${missingTask} under ${TASKS_DIR}`);
  const claudeBin = process.env["OSO_EVAL_CLAUDE_BIN"] ?? "claude";
  const settings: RunSettings = {
    repoRoot: CHECKOUT_ROOT,
    claudeBin,
    token: readToken(),
    maxBudgetUsd: positiveNumber("--max-budget-usd", values["max-budget-usd"]),
    timeoutMs: positiveNumber("--timeout-ms", values["timeout-ms"]),
  };
  const measurement = await measure(tasks, positiveNumber("--runs", values.runs), settings, values.out);
  writeMeasurement(path.join(values.out, "results.json"), measurement);
  if (values.baseline) {
    const baselineFile = path.join(BASELINES_DIR, `${new Date().toISOString().slice(0, 10)}-${measurement.sha.slice(0, 7)}.json`);
    mkdirSync(BASELINES_DIR, { recursive: true });
    writeMeasurement(baselineFile, measurement);
    process.stdout.write(`baseline written to ${baselineFile}\n`);
  }
  process.stdout.write(summaryTable(measurement));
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
  return baseline ? all.filter((task) => task !== SMOKE_TASK) : all;
}

function writeMeasurement(file: string, measurement: Measurement): void {
  writeFileSync(file, `${JSON.stringify(measurement, null, 2)}\n`);
}

function readToken(): string {
  const tokenFile = process.env["OSO_EVAL_TOKEN_FILE"] ?? path.join(homedir(), ".config", "oso-code", "eval-token");
  if (process.platform !== "win32" && existsSync(tokenFile) && (statSync(tokenFile).mode & 0o077) !== 0) {
    throw new EvalSetupError(`eval token file ${tokenFile} is readable by group or others: run \`chmod 600 ${tokenFile}\`; no run was launched or counted`);
  }
  const token = existsSync(tokenFile) ? readFileSync(tokenFile, "utf8").trim() : "";
  if (token === "") {
    throw new EvalSetupError(
      `eval token file ${tokenFile} is missing or empty: create it (mode 600) from \`claude setup-token\` or point OSO_EVAL_TOKEN_FILE at one; no run was launched or counted`,
    );
  }
  return token;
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
      if (spentUsd + settings.maxBudgetUsd > SPEND_CEILING_USD) {
        partial = true;
        process.stderr.write(`spend ceiling ${SPEND_CEILING_USD} USD would be exceeded; measurement aborted as partial\n`);
        break measuring;
      }
      const taskRun = { task, run, taskDir: path.join(TASKS_DIR, task), outDir: path.join(outDir, `${task}-${run}`) };
      const record = await runTask(taskRun, settings);
      spentUsd += record.cost_usd ?? settings.maxBudgetUsd;
      runs.push(record);
    }
  }
  return {
    model: SESSION_MODEL,
    cli_version: commandOutput(settings.claudeBin, ["--version"]),
    sha: commandOutput("git", ["-C", MEASURED_REPO_ROOT, "rev-parse", "HEAD"]),
    partial,
    spent_usd: spentUsd,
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
  const header = ["task", "run", "outcome", "wall", "turns", "waits", "tokens", "cost", "rounds", "reason"];
  const rows = measurement.runs.map((record) => [
    record.task,
    String(record.run),
    record.outcome,
    `${Math.round(record.wall_ms / 1000)}s`,
    shown(record.turns, String),
    shown(record.timed_waits, String),
    shown(record.tokens, String),
    shown(record.cost_usd, (cost) => `$${cost.toFixed(2)}`),
    record.rounds === null ? "—" : `max ${record.rounds.max} / median ${record.rounds.median}`,
    record.reason,
  ]);
  const widths = header.map((_, column) => Math.max(...[header, ...rows].map((row) => row[column]!.length)));
  const lines = [header, ...rows].map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd());
  const footer = `${measurement.model} · ${measurement.cli_version} · spent $${measurement.spent_usd.toFixed(2)}${measurement.partial ? " · PARTIAL" : ""}`;
  return `${[...lines, footer].join("\n")}\n`;
}

main().catch((error: unknown) => {
  if (!(error instanceof EvalSetupError)) throw error;
  process.stderr.write(`evals: ${error.message}\n`);
  process.exitCode = 1;
});
