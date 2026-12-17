import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { answerToolCall, OPERATOR_KEY_FILE, OPERATOR_LOG_FILE, readOperatorKey, type OperatorExchange } from "./lib/operator.ts";
import { PLANNING_GRADER, PLANNING_GRADER_ENV } from "./lib/planning-grade.ts";
import { criteriaFromOutput, lastJsonObjectOf, type Criteria, type RunRecord } from "./lib/run-task.ts";
import { gradeScope, readScopeSpec, touchedFiles, type ScopeResult } from "./lib/scope.ts";
import { summarizeRuns, type MeasurementSummary, type Summary } from "./lib/summary.ts";
import { renderTable } from "./lib/table.ts";
import { assistantEntriesIn, blocksOf } from "./lib/transcript.ts";
import { CHECKS_DIRECTORY, commitFixture, GIT_IDENTITY, installChecks, OUTPUT_FILE, RESULT_TEXT_FILE, runChecked, runProcess } from "./lib/workspace.ts";

const EVALS_DIR = path.dirname(fileURLToPath(import.meta.url));
const TASKS_DIR = path.join(EVALS_DIR, "tasks");
const REGRADED_OUTCOMES = ["pass", "fail"];
const GIT_COMMIT = /\bgit\s+(?:-\S+\s+)*commit\b/;

type Measurement = Readonly<{ runs: readonly RunRecord[]; summary?: MeasurementSummary }> & Readonly<Record<string, unknown>>;

type Regraded = Readonly<{ scope: ScopeResult | null; criteria: Criteria | null; planning?: unknown }>;

function transcriptFilesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".jsonl"))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

function commitsInTranscripts(runDir: string): number {
  const commands = transcriptFilesUnder(path.join(runDir, "transcripts")).flatMap((file) =>
    assistantEntriesIn(readFileSync(file, "utf8")).flatMap((entry) =>
      blocksOf(entry.message).flatMap((block) => {
        const command = block.name === "Bash" ? block.input?.command : undefined;
        return typeof command === "string" && GIT_COMMIT.test(command) ? [`${entry.message.id ?? ""}:${command}`] : [];
      }),
    ),
  );
  return new Set(commands).size;
}

function gradedCopy(taskDir: string, work: string): string {
  const copy = mkdtempSync(path.join(tmpdir(), "oso-regrade-"));
  const env = { ...process.env, ...GIT_IDENTITY };
  const git = (...args: string[]) => runChecked("git", args, { cwd: copy, env });
  commitFixture(taskDir, copy, env);
  for (const entry of readdirSync(copy)) if (entry !== ".git") rmSync(path.join(copy, entry), { recursive: true, force: true });
  cpSync(work, copy, { recursive: true });
  rmSync(path.join(copy, CHECKS_DIRECTORY), { recursive: true, force: true });
  if (!existsSync(path.join(taskDir, OPERATOR_KEY_FILE))) {
    git("add", "-A");
    git("commit", "--quiet", "--allow-empty", "-m", "work");
  }
  installChecks(taskDir, copy);
  return copy;
}

function regradeLog(taskDir: string, runDir: string, state: string): string {
  const source = path.join(runDir, OPERATOR_LOG_FILE);
  const key = readOperatorKey(taskDir);
  if (!key || !existsSync(source)) return source;
  const lines = readFileSync(source, "utf8").split("\n").map((line) => {
    if (!line.trim()) return line;
    const entry = JSON.parse(line) as OperatorExchange;
    if (entry.tool !== "ExitPlanMode") return line;
    return JSON.stringify(answerToolCall(key, entry.tool, { plan: entry.plan }).exchanges[0]);
  });
  const file = path.join(state, OPERATOR_LOG_FILE);
  writeFileSync(file, lines.join("\n"));
  return file;
}

function regradeRun(runDir: string, record: RunRecord): Regraded {
  const taskDir = path.join(TASKS_DIR, record.task);
  const copy = gradedCopy(taskDir, path.join(runDir, "work"));
  const state = mkdtempSync(path.join(tmpdir(), "oso-regrade-state-"));
  try {
    const spec = readScopeSpec(taskDir);
    const scope = spec === null ? null : gradeScope(spec, touchedFiles(copy), commitsInTranscripts(runDir));
    const output = readFileSync(path.join(runDir, OUTPUT_FILE), "utf8").trim();
    const claude = (output === "" ? {} : JSON.parse(output)) as { result?: string };
    const resultFile = path.join(state, RESULT_TEXT_FILE);
    writeFileSync(resultFile, claude.result ?? "");
    const check = runProcess(process.execPath, ["--experimental-strip-types", path.join(CHECKS_DIRECTORY, "check.ts")], {
      cwd: copy,
      env: { ...process.env, OSO_STATE_DIR: state, OSO_EVAL_RESULT_FILE: resultFile, OSO_EVAL_OPERATOR_LOG: regradeLog(taskDir, runDir, state), [PLANNING_GRADER_ENV]: PLANNING_GRADER },
    });
    const criteria = criteriaFromOutput(check.stdout);
    const planning = lastJsonObjectOf(check.stdout)?.planning;
    if (record.criteria?.["nothing_built"] === "fail" && criteria !== null) {
      return { scope, planning, criteria: { ...criteria, nothing_built: "fail" } };
    }
    return { scope, planning, criteria };
  } finally {
    rmSync(copy, { recursive: true, force: true });
    rmSync(state, { recursive: true, force: true });
  }
}

function regradeMeasurement(dir: string, measurement: Measurement): readonly RunRecord[] {
  return measurement.runs.map((record) => {
    const runDir = path.join(dir, `${record.task}-${record.run}`);
    const regraded = !REGRADED_OUTCOMES.includes(record.outcome) || !existsSync(path.join(runDir, "work")) ? null : regradeRun(runDir, record);
    return regraded === null ? record : { ...record, ...regraded };
  });
}

function renderRegraded(runs: readonly RunRecord[]): string {
  const rows = runs.map((record) => {
    const { scope, criteria } = record;
    return [
      record.task,
      String(record.run),
      record.outcome,
      scope?.scope ?? "-",
      scope === null ? "-" : String(scope.unplanned.length),
      scope === null ? "-" : `${scope.commits}/${scope.units}`,
      criteria === null ? "-" : Object.entries(criteria).map(([name, state]) => `${name}=${state}`).join(" "),
    ];
  });
  return renderTable(["task", "run", "outcome", "scope", "unplanned", "commits/units", "criteria"], rows);
}

function refreshGrades(original: MeasurementSummary, runs: readonly RunRecord[]): MeasurementSummary {
  const current = summarizeRuns(runs, 0);
  const update = (was: Summary, now: Summary) => ({ ...was, scope_passed: now.scope_passed, criteria_passed: now.criteria_passed });
  const tasks = Object.fromEntries(Object.entries(original.tasks).map(([task, was]) => [task, update(was, current.tasks[task] ?? was)]));
  return { ...update(original, current), tasks };
}

function writeRegraded(dir: string, measurement: Measurement, runs: readonly RunRecord[]): void {
  const summary = measurement.summary?.tasks ? refreshGrades(measurement.summary, runs) : measurement.summary;
  writeFileSync(path.join(dir, "regraded.json"), `${JSON.stringify({ ...measurement, runs, summary, regraded_at: new Date().toISOString() }, null, 2)}\n`);
}

const dirs = process.argv.slice(2);
if (dirs.length === 0) {
  process.stderr.write("usage: node --experimental-strip-types evals/regrade.ts <results-dir> [...]\n");
  process.exit(2);
}
for (const arg of dirs) {
  const dir = path.resolve(arg);
  const measurement = JSON.parse(readFileSync(path.join(dir, "results.json"), "utf8")) as Measurement;
  const runs = regradeMeasurement(dir, measurement);
  writeRegraded(dir, measurement, runs);
  process.stdout.write(`${dir}\n${renderRegraded(runs)}\n\n`);
}
