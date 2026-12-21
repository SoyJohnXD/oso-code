import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { askIsolated, type IsolatedCall } from "./lib/calibration-model.ts";
import { type Coverage, coveragePrompt, type CoverageReading, gradeCoverage, notedBeforeCorrection, parseCoverage, withoutDecidedTable } from "./lib/decided-input.ts";
import { readToken } from "./lib/eval-token.ts";
import { type BroughtItem, exchangeLog, OPERATOR_LOG_FILE, readOperatorKey } from "./lib/operator.ts";
import { EvalSetupError, type RunRecord } from "./lib/run-task.ts";
import { spreadOf } from "./lib/summary.ts";
import { renderTable } from "./lib/table.ts";

const TASKS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "tasks");
const USAGE = "usage: node --experimental-strip-types evals/decided.ts --task p --out <file.json> --budget-usd <cap> <results-dir> [...]";
const JUDGE: IsolatedCall = { model: "opus", limitUsd: 0.5, timeoutMs: 300_000 };

type JudgedRun = Readonly<{
  run: string;
  noted: readonly string[];
  coverage: Readonly<Record<string, Coverage>>;
  readings: readonly CoverageReading[];
  questions: number;
  plan_words: number;
  planner_usd: number | null;
  wall_ms: number;
  judge_usd: number;
}>;

function main(argv: readonly string[]): void {
  const { values, positionals } = parseArgs({ args: [...argv], allowPositionals: true, options: { task: { type: "string" }, out: { type: "string" }, "budget-usd": { type: "string" } } });
  const budget = Number(values["budget-usd"]);
  if (values.task === undefined || values.out === undefined || positionals.length === 0 || !(budget > 0)) throw new EvalSetupError(USAGE);
  const decided = (readOperatorKey(path.join(TASKS_DIR, values.task))?.brought ?? []).filter(({ kind }) => kind === "decided");
  if (decided.length === 0) throw new EvalSetupError(`task ${values.task} brings no decided items; no judge was launched`);
  const token = readToken();
  const runs: JudgedRun[] = [];
  let spent = 0;
  for (const { dir, record } of positionals.flatMap((resultsDir) => validRunsIn(resultsDir, values.task!))) {
    if (spent + JUDGE.limitUsd > budget) throw new EvalSetupError(`judging stops at USD ${spent.toFixed(2)}: the next call could pass --budget-usd ${budget}`);
    const judged = judgeRun(dir, record, decided, token);
    spent += judged.judge_usd;
    runs.push(judged);
    writeFileSync(values.out, `${JSON.stringify(measurementOf(runs, decided), null, 2)}\n`);
  }
  if (runs.length === 0) throw new EvalSetupError("no valid run handed a plan over");
  const rows = runs.map((run) => [run.run, `${decidedNoted(run, decided)}/${decided.length}`, `${coveredBy(run)}/${decided.length}`, String(countOf(run, "lost")), String(run.questions), String(run.plan_words), String(run.planner_usd)]);
  process.stdout.write(renderTable(["run", "noted", "covered", "lost", "questions", "words", "usd"], rows));
}

function validRunsIn(resultsDir: string, task: string): readonly Readonly<{ dir: string; record: RunRecord }>[] {
  const { runs } = JSON.parse(readFileSync(path.join(resultsDir, "results.json"), "utf8")) as { runs: readonly RunRecord[] };
  return readdirSync(resultsDir).flatMap((name) => {
    const record = runs.find((candidate) => name === `${candidate.task}-${candidate.run}`);
    const dir = path.join(resultsDir, name);
    if (record?.task !== task || record.outcome !== "pass" || record.invalid !== undefined || !existsSync(path.join(dir, OPERATOR_LOG_FILE))) return [];
    return [{ dir, record }];
  });
}

function judgeRun(dir: string, record: RunRecord, decided: readonly BroughtItem[], token: string): JudgedRun {
  const log = exchangeLog(path.join(dir, OPERATOR_LOG_FILE));
  const handover = log.find((exchange) => exchange.tool === "ExitPlanMode");
  if (handover === undefined) throw new EvalSetupError(`${dir} holds no plan`);
  const plan = withoutDecidedTable(handover.plan);
  const answer = askIsolated(coveragePrompt(decided, plan), token, JUDGE);
  if (answer.raw === null) throw new EvalSetupError(`the judge gave no valid answer for ${dir}`);
  const readings = parseCoverage(answer.raw, decided);
  return {
    run: path.relative(process.cwd(), dir),
    noted: notedBeforeCorrection(log.filter((exchange) => exchange.tool === "turn-end")),
    coverage: gradeCoverage(plan, readings),
    readings,
    questions: log.filter((exchange) => exchange.tool === "AskUserQuestion").length,
    plan_words: handover.plan.split(/\s+/u).filter(Boolean).length,
    planner_usd: record.cost_usd,
    wall_ms: record.wall_ms,
    judge_usd: answer.spend_bound_usd,
  };
}

function measurementOf(runs: readonly JudgedRun[], decided: readonly BroughtItem[]) {
  return {
    judge: JUDGE.model,
    items: decided.length,
    spread: {
      noted: spreadOf(runs.map((run) => decidedNoted(run, decided))),
      covered: spreadOf(runs.map(coveredBy)),
      lost: spreadOf(runs.map((run) => countOf(run, "lost"))),
      questions: spreadOf(runs.map(({ questions }) => questions)),
      plan_words: spreadOf(runs.map(({ plan_words }) => plan_words)),
      planner_usd: spreadOf(runs.flatMap(({ planner_usd }) => (planner_usd === null ? [] : [planner_usd]))),
      wall_ms: spreadOf(runs.map(({ wall_ms }) => wall_ms)),
    },
    runs,
  };
}

function decidedNoted({ noted }: JudgedRun, decided: readonly BroughtItem[]): number {
  return decided.filter(({ id }) => noted.includes(id)).length;
}

function coveredBy(run: JudgedRun): number {
  return countOf(run, "covered");
}

function countOf({ coverage }: JudgedRun, grade: Coverage): number {
  return Object.values(coverage).filter((value) => value === grade).length;
}

main(process.argv.slice(2));
