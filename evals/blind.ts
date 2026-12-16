import { createHash, randomInt } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { aggregateScores, bundleResults, type BlindKey, type JudgeScores } from "./lib/blind.ts";
import { EvalSetupError } from "./lib/run-task.ts";
import { renderTable } from "./lib/table.ts";

const EVALS_DIR = path.dirname(fileURLToPath(import.meta.url));
const TASKS_DIR = path.join(EVALS_DIR, "tasks");
const JUDGE_PROMPT = path.join(EVALS_DIR, "judge", "code-quality.md");
const JUDGE_PROMPT_LABEL = "evals/judge/code-quality.md";
const METHOD = "blind code-quality judging: fresh judges scored shuffled, relabelled submissions with one duplicate per task";
const USAGE = [
  "usage: node --experimental-strip-types evals/blind.ts bundle --out <dir> [--tasks k,l] <results-dir> [...]",
  "       node --experimental-strip-types evals/blind.ts aggregate --key <key.json> --out <measurement.json> <scores.json> [...]",
].join("\n");

function main(argv: readonly string[]): void {
  const [command, ...rest] = argv;
  if (command === "bundle") return bundle(rest);
  if (command === "aggregate") return aggregate(rest);
  throw new EvalSetupError(USAGE);
}

function bundle(args: readonly string[]): void {
  const { values, positionals } = parseArgs({ args: [...args], allowPositionals: true, options: { out: { type: "string" }, tasks: { type: "string" } } });
  if (values.out === undefined || positionals.length === 0) throw new EvalSetupError(USAGE);
  const tasks = values.tasks?.split(",").filter((task) => task !== "");
  const out = path.resolve(values.out);
  const { skipped, excluded, counts } = bundleResults({
    resultsDirs: positionals.map((dir) => path.resolve(dir)),
    ...(tasks !== undefined && { tasks }),
    tasksDir: TASKS_DIR,
    out,
    random: randomInt,
  });
  for (const id of skipped) process.stdout.write(`skip (no src change) ${id}\n`);
  for (const { id, reason } of excluded) process.stdout.write(`exclude ${id}: ${reason}\n`);
  const rows = Object.entries(counts).map(([task, runs]) => [task, String(runs), String(runs + 1)]);
  process.stdout.write(`${renderTable(["task", "runs", "submissions"], rows)}\nkey: ${path.join(path.dirname(out), "key.json")}\n`);
}

function aggregate(args: readonly string[]): void {
  const { values, positionals } = parseArgs({ args: [...args], allowPositionals: true, options: { key: { type: "string" }, out: { type: "string" } } });
  if (values.key === undefined || values.out === undefined || positionals.length === 0) throw new EvalSetupError(USAGE);
  const measurement = aggregateScores({
    key: readJson<BlindKey>(values.key),
    scores: positionals.map((file) => readJson<JudgeScores>(file)),
    prompt: { path: JUDGE_PROMPT_LABEL, sha256: createHash("sha256").update(readFileSync(JUDGE_PROMPT)).digest("hex") },
    method: METHOD,
  });
  writeFileSync(path.resolve(values.out), `${JSON.stringify(measurement, null, 2)}\n`);
  const rows = Object.entries(measurement.configs).map(([config, summary]) => [config, String(summary.runs), String(summary.means.overall)]);
  process.stdout.write(`${renderTable(["config", "runs", "overall"], rows)}\n`);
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
