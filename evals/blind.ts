import { createHash, randomInt } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { aggregateScores, bundleResults, type BlindKey, type JudgeScores } from "./lib/blind.ts";
import { bundlePlans, PLAN_CRITERIA } from "./lib/blind-plans.ts";
import { EvalSetupError } from "./lib/run-task.ts";
import { renderTable } from "./lib/table.ts";

const EVALS_DIR = path.dirname(fileURLToPath(import.meta.url));
const TASKS_DIR = path.join(EVALS_DIR, "tasks");
const CALIBRATION_DIR = path.join(EVALS_DIR, "judge", "calibration");
const JUDGINGS = {
  code: {
    prompt: "evals/judge/code-quality.md",
    method: "blind code-quality judging: fresh judges scored shuffled, relabelled submissions with one duplicate per task",
    criteria: undefined,
  },
  plan: {
    prompt: "evals/judge/plan-quality.md",
    method: "blind plan-quality judging: fresh judges scored shuffled, relabelled plans and their conversations with one duplicate and two calibration plans per task",
    criteria: PLAN_CRITERIA,
  },
} as const;
const USAGE = [
  "usage: node --experimental-strip-types evals/blind.ts bundle --out <dir> [--tasks k,l] <results-dir> [...]",
  "       node --experimental-strip-types evals/blind.ts bundle-plans --out <dir> [--tasks m,n,o] <results-dir> [...]",
  "       node --experimental-strip-types evals/blind.ts aggregate [--kind code|plan] --key <key.json> --out <measurement.json> <scores.json> [...]",
].join("\n");

function main(argv: readonly string[]): void {
  const [command, ...rest] = argv;
  if (command === "bundle") return bundle(rest);
  if (command === "bundle-plans") return bundle(rest, true);
  if (command === "aggregate") return aggregate(rest);
  throw new EvalSetupError(USAGE);
}

function bundle(args: readonly string[], plans = false): void {
  const { values, positionals } = parseArgs({ args: [...args], allowPositionals: true, options: { out: { type: "string" }, tasks: { type: "string" } } });
  if (values.out === undefined || positionals.length === 0) throw new EvalSetupError(USAGE);
  const tasks = values.tasks?.split(",").filter((task) => task !== "");
  const out = path.resolve(values.out);
  const request = { resultsDirs: positionals.map((dir) => path.resolve(dir)), ...(tasks !== undefined && { tasks }), tasksDir: TASKS_DIR, out, random: randomInt };
  const { skipped, excluded, counts } = plans ? bundlePlans({ ...request, calibrationDir: CALIBRATION_DIR }) : bundleResults(request);
  for (const id of skipped) process.stdout.write(`skip (no src change) ${id}\n`);
  for (const { id, reason } of excluded) process.stdout.write(`exclude ${id}: ${reason}\n`);
  const rows = Object.entries(counts).map(([task, runs]) => {
    const submissions = readdirSync(path.join(out, task)).filter((entry) => entry !== "_task");
    return [task, String(runs), String(submissions.length)];
  });
  process.stdout.write(`${renderTable(["task", "runs", "submissions"], rows)}\nkey: ${path.join(path.dirname(out), "key.json")}\n`);
}

function aggregate(args: readonly string[]): void {
  const { values, positionals } = parseArgs({ args: [...args], allowPositionals: true, options: { key: { type: "string" }, out: { type: "string" }, kind: { type: "string", default: "code" } } });
  if (values.key === undefined || values.out === undefined || positionals.length === 0) throw new EvalSetupError(USAGE);
  if (values.kind !== "code" && values.kind !== "plan") throw new EvalSetupError(USAGE);
  const judging = JUDGINGS[values.kind];
  const measurement = aggregateScores({
    key: readJson<BlindKey>(values.key),
    scores: positionals.map((file) => readJson<JudgeScores>(file)),
    prompt: { path: judging.prompt, sha256: createHash("sha256").update(readFileSync(path.join(path.dirname(EVALS_DIR), judging.prompt))).digest("hex") },
    method: judging.method,
    ...(judging.criteria !== undefined && { criteria: judging.criteria }),
  });
  writeFileSync(path.resolve(values.out), `${JSON.stringify(measurement, null, 2)}\n`);
  const rows = Object.entries(measurement.configs).map(([config, summary]) => [config, String(summary.runs), String(summary.means.overall)]);
  process.stdout.write(`${renderTable(["config", "runs", "overall"], rows)}\n`);
  for (const check of measurement.calibration) process.stdout.write(`calibration ${check.task}: high ${check.high}, low ${check.low}${check.ordered ? "" : " — NOT ORDERED, the judging is not calibrated"}\n`);
}

function readJson<T>(file: string): T {
  try {
    return JSON.parse(readFileSync(path.resolve(file), "utf8")) as T;
  } catch (error) {
    throw new EvalSetupError(`${file} could not be read as JSON: ${(error as Error).message}`);
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof EvalSetupError)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
}
