import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { criteriaFromOutput, type Criteria, type RunRecord } from "./lib/run-task.ts";
import { gradeScope, readScopeSpec, touchedFiles, type ScopeResult } from "./lib/scope.ts";
import { assistantEntriesIn, blocksOf } from "./lib/transcript.ts";

const EVALS_DIR = path.dirname(fileURLToPath(import.meta.url));
const TASKS_DIR = path.join(EVALS_DIR, "tasks");
const REGRADED_OUTCOMES = ["pass", "fail"];
const GIT_COMMIT = /\bgit\s+(?:-\S+\s+)*commit\b/;
const GIT_IDENTITY = {
  GIT_AUTHOR_NAME: "oso eval",
  GIT_AUTHOR_EMAIL: "eval@oso.invalid",
  GIT_COMMITTER_NAME: "oso eval",
  GIT_COMMITTER_EMAIL: "eval@oso.invalid",
};

type Measurement = Readonly<{ runs: readonly RunRecord[] }> & Readonly<Record<string, unknown>>;

type Regraded = Readonly<{ scope: ScopeResult | null; criteria: Criteria | null }>;

function run(command: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv = process.env): ReturnType<typeof spawnSync> {
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8" });
  if (result.error !== undefined) throw new Error(`${command} ${args.join(" ")} could not start: ${result.error.message}`);
  return result;
}

function git(cwd: string, ...args: string[]): void {
  const result = run("git", args, cwd, { ...process.env, ...GIT_IDENTITY });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} exited ${result.status}: ${String(result.stderr)}`);
}

function transcriptFilesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".jsonl"))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

function commitsInTranscripts(runDir: string): number {
  const commands = new Set<string>();
  for (const file of transcriptFilesUnder(path.join(runDir, "transcripts"))) {
    for (const entry of assistantEntriesIn(readFileSync(file, "utf8"))) {
      for (const block of blocksOf(entry.message)) {
        const command = block.name === "Bash" ? block.input?.command : undefined;
        if (typeof command === "string" && GIT_COMMIT.test(command)) commands.add(`${entry.message.id ?? ""}:${command}`);
      }
    }
  }
  return commands.size;
}

function gradedCopy(taskDir: string, work: string): string {
  const copy = mkdtempSync(path.join(tmpdir(), "oso-regrade-"));
  cpSync(path.join(taskDir, "fixture"), copy, { recursive: true });
  cpSync(path.join(taskDir, "checks"), path.join(copy, "checks"), { recursive: true });
  git(copy, "init", "--quiet", "-b", "main");
  git(copy, "add", "-A");
  git(copy, "commit", "--quiet", "-m", "chore: fixture");
  for (const entry of readdirSync(copy)) if (entry !== ".git") rmSync(path.join(copy, entry), { recursive: true, force: true });
  cpSync(work, copy, { recursive: true });
  rmSync(path.join(copy, "checks"), { recursive: true, force: true });
  cpSync(path.join(taskDir, "checks"), path.join(copy, "checks"), { recursive: true });
  git(copy, "add", "-A");
  git(copy, "commit", "--quiet", "--allow-empty", "-m", "work");
  return copy;
}

function regradeRun(runDir: string, record: RunRecord): Regraded {
  const taskDir = path.join(TASKS_DIR, record.task);
  const copy = gradedCopy(taskDir, path.join(runDir, "work"));
  const state = mkdtempSync(path.join(tmpdir(), "oso-regrade-state-"));
  try {
    const spec = readScopeSpec(taskDir);
    const scope = spec === null ? null : gradeScope(spec, touchedFiles(copy), commitsInTranscripts(runDir));
    const output = readFileSync(path.join(runDir, "claude-output.json"), "utf8").trim();
    const claude = (output === "" ? {} : JSON.parse(output)) as { result?: string };
    const resultFile = path.join(state, "claude-result.txt");
    writeFileSync(resultFile, claude.result ?? "");
    const check = run(process.execPath, ["--experimental-strip-types", path.join("checks", "check.ts")], copy, {
      ...process.env,
      OSO_STATE_DIR: state,
      OSO_EVAL_RESULT_FILE: resultFile,
    });
    return { scope, criteria: criteriaFromOutput(String(check.stdout)) };
  } finally {
    rmSync(copy, { recursive: true, force: true });
    rmSync(state, { recursive: true, force: true });
  }
}

function regradeMeasurement(dir: string): void {
  const measurement = JSON.parse(readFileSync(path.join(dir, "results.json"), "utf8")) as Measurement;
  const rows: string[][] = [["task", "run", "outcome", "scope", "unplanned", "commits/units", "criteria"]];
  const runs = measurement.runs.map((record) => {
    const runDir = path.join(dir, `${record.task}-${record.run}`);
    const regraded = !REGRADED_OUTCOMES.includes(record.outcome) || !existsSync(path.join(runDir, "work")) ? null : regradeRun(runDir, record);
    const next = regraded === null ? record : { ...record, ...regraded };
    const scope = next.scope ?? null;
    const criteria = next.criteria ?? null;
    rows.push([
      next.task,
      String(next.run),
      next.outcome,
      scope?.scope ?? "-",
      scope === null ? "-" : String(scope.unplanned.length),
      scope === null ? "-" : `${scope.commits}/${scope.units}`,
      criteria === null ? "-" : Object.entries(criteria).map(([name, state]) => `${name}=${state}`).join(" "),
    ]);
    return next;
  });
  writeFileSync(path.join(dir, "regraded.json"), `${JSON.stringify({ ...measurement, runs, regraded_at: new Date().toISOString() }, null, 2)}\n`);
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)));
  process.stdout.write(`${dir}\n${rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd()).join("\n")}\n\n`);
}

const dirs = process.argv.slice(2);
if (dirs.length === 0) {
  process.stderr.write("usage: node --experimental-strip-types evals/regrade.ts <results-dir> [...]\n");
  process.exit(2);
}
for (const dir of dirs) regradeMeasurement(path.resolve(dir));
