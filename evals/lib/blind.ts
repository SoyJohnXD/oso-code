import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { EvalSetupError, type RunRecord } from "./run-task.ts";

const CRITERIA = ["naming", "readability", "separation", "abstraction_discipline", "errors", "tests", "comments", "overall"] as const;

const JUDGED_DIRECTORIES = ["src", "test"];
const RUN_FOLDER = /^([a-z]+)-\d+$/;
const MIN_SCORE = 1;
const MAX_SCORE = 5;

type Criterion = (typeof CRITERIA)[number];

export type BlindKeyEntry = Readonly<{ id: string; config: string; model: "opus" | "sonnet"; duplicate: boolean; of?: string }>;

export type BlindKey = Readonly<Record<string, BlindKeyEntry>>;

type Score = Readonly<Record<Criterion, number>> & Readonly<{ hard_blockers: readonly string[]; findings: readonly string[] }>;

export type JudgeScores = Readonly<Record<string, Score>>;

type Means = Readonly<Record<Criterion, number>>;

type ConfigSummary = Readonly<{ runs: number; means: Means }>;

type DuplicateAgreement = Readonly<{ task: string; label: string; of: string; identical: boolean; maxDifference: number }>;

type JudgePrompt = Readonly<{ path: string; sha256: string }>;

type Measurement = Readonly<{
  method: string;
  judge_prompt: JudgePrompt;
  tasks: Readonly<Record<string, { runs: Record<string, BlindKeyEntry & Score>; configs: Record<string, ConfigSummary> }>>;
  configs: Readonly<Record<string, ConfigSummary>>;
  duplicates: readonly DuplicateAgreement[];
}>;

type CandidateRun = Readonly<{ entry: BlindKeyEntry; work: string; files: readonly string[] }>;

type BundleRequest = Readonly<{
  resultsDirs: readonly string[];
  tasks?: readonly string[];
  tasksDir: string;
  out: string;
  random: (max: number) => number;
}>;

export type Exclusion = Readonly<{ id: string; reason: string }>;

type BundleResult = Readonly<{ skipped: readonly string[]; excluded: readonly Exclusion[]; counts: Readonly<Record<string, number>> }>;

type GradedRecord = Pick<RunRecord, "task" | "run" | "outcome" | "reason"> & Partial<Pick<RunRecord, "invalid">>;

const GRADABLE_OUTCOMES: readonly string[] = ["pass", "fail"];

const RESULTS_FILE = "results.json";

function modelOf(config: string): "opus" | "sonnet" {
  return config.startsWith("opus") ? "opus" : "sonnet";
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .sort();
}

function changedFiles(work: string, fixture: string): string[] {
  return JUDGED_DIRECTORIES.flatMap((directory) => filesUnder(path.join(work, directory)).map((file) => path.join(directory, file))).filter(
    (file) => !existsSync(path.join(fixture, file)) || !readFileSync(path.join(fixture, file)).equals(readFileSync(path.join(work, file))),
  );
}

function shuffled<T>(items: readonly T[], random: (max: number) => number): T[] {
  const result = [...items];
  for (let last = result.length - 1; last > 0; last--) {
    const pick = random(last + 1);
    [result[last], result[pick]] = [result[pick]!, result[last]!];
  }
  return result;
}

function labelRuns<T extends { duplicate: boolean }>(
  task: string,
  runs: readonly Omit<T, "duplicate">[],
  random: (max: number) => number,
): { label: string; run: T }[] {
  const copied = runs[random(runs.length)]!;
  const everything = [...runs.map((run) => ({ ...run, duplicate: false })), { ...copied, duplicate: true }] as T[];
  return shuffled(everything, random).map((run, index) => ({ label: `${task.toUpperCase()}${String(index + 1).padStart(2, "0")}`, run }));
}

export function bundleResults(request: BundleRequest): BundleResult {
  const { resultsDirs, tasks, tasksDir, out, random } = request;
  const skipped: string[] = [];
  const excluded: Exclusion[] = [];
  const byTask = new Map<string, CandidateRun[]>();
  for (const resultsDir of resultsDirs) collectRuns(resultsDir, tasks, tasksDir, { skipped, excluded }, byTask);
  if (byTask.size === 0 && skipped.length === 0 && excluded.length === 0) throw new EvalSetupError(`no run folders found for tasks ${tasks?.join(",") ?? "(any)"} in ${resultsDirs.join(", ")}`);
  rmSync(out, { recursive: true, force: true });
  const key: Record<string, BlindKeyEntry> = {};
  const counts: Record<string, number> = {};
  for (const [task, runs] of byTask) {
    for (const { label, run } of labelRuns<CandidateRun & { duplicate: boolean }>(task, runs, random)) {
      writeSubmission(path.join(out, task, label), run);
      key[label] = run.duplicate ? { ...run.entry, duplicate: true, of: run.entry.id } : run.entry;
    }
    writeTaskFiles(path.join(out, task, "_task"), path.join(tasksDir, task));
    counts[task] = runs.length;
  }
  writeFileSync(path.join(path.dirname(out), "key.json"), `${JSON.stringify(key, null, 2)}\n`);
  writeFileSync(path.join(path.dirname(out), "excluded.json"), `${JSON.stringify(excluded, null, 2)}\n`);
  return { skipped, excluded, counts };
}

type Leftovers = Readonly<{ skipped: string[]; excluded: Exclusion[] }>;

function collectRuns(resultsDir: string, tasks: readonly string[] | undefined, tasksDir: string, leftovers: Leftovers, byTask: Map<string, CandidateRun[]>): void {
  const config = path.basename(resultsDir);
  const group = path.basename(path.dirname(resultsDir));
  const records = gradedRecordsIn(resultsDir);
  const { skipped } = leftovers;
  for (const run of readdirSync(resultsDir).sort()) {
    const task = RUN_FOLDER.exec(run)?.[1];
    const work = path.join(resultsDir, run, "work");
    if (task === undefined || (tasks !== undefined && !tasks.includes(task)) || !existsSync(work)) continue;
    const id = `${group}/${config}/${run}`;
    const exclusion = exclusionOf(records.get(run));
    if (exclusion !== null) {
      leftovers.excluded.push({ id, reason: exclusion });
      continue;
    }
    const files = changedFiles(work, path.join(tasksDir, task, "fixture"));
    if (!files.some((file) => file.startsWith("src/"))) {
      skipped.push(id);
      continue;
    }
    const entry: BlindKeyEntry = { id, config, model: modelOf(config), duplicate: false };
    byTask.set(task, [...(byTask.get(task) ?? []), { entry, work, files }]);
  }
}

export function gradedRecordsIn(resultsDir: string): Map<string, GradedRecord> {
  const file = path.join(resultsDir, RESULTS_FILE);
  if (!existsSync(file)) return new Map();
  const { runs } = JSON.parse(readFileSync(file, "utf8")) as { runs?: readonly GradedRecord[] };
  return new Map((runs ?? []).map((record) => [`${record.task}-${record.run}`, record]));
}

export function exclusionOf(record: GradedRecord | undefined): string | null {
  if (record === undefined) return `no record in ${RESULTS_FILE}`;
  if (record.invalid !== undefined) return `invalid: ${record.invalid}`;
  if (!GRADABLE_OUTCOMES.includes(record.outcome)) return `${record.outcome}: ${record.reason}`;
  return null;
}

function writeSubmission(dir: string, run: CandidateRun): void {
  for (const file of run.files) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), readFileSync(path.join(run.work, file)));
  }
}

function writeTaskFiles(dir: string, taskDir: string): void {
  const spec = path.join(taskDir, "prompt.solo.md");
  if (!existsSync(spec)) throw new EvalSetupError(`eval task ${path.basename(taskDir)} has no prompt.solo.md under ${path.dirname(taskDir)}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "spec.md"), readFileSync(spec));
  writeFileSync(path.join(dir, "fixture-files.txt"), `${filesUnder(path.join(taskDir, "fixture")).join("\n")}\n`);
}

export function aggregateScores(input: Readonly<{ key: BlindKey; scores: readonly JudgeScores[]; prompt: JudgePrompt; method: string }>): Measurement {
  const { key, scores, prompt, method } = input;
  const merged = mergeScores(scores);
  verifyLabels(key, merged);
  const labels = Object.keys(key).sort();
  const tasks: Record<string, { runs: Record<string, BlindKeyEntry & Score>; configs: Record<string, ConfigSummary> }> = {};
  for (const label of labels) {
    const task = taskOf(label);
    tasks[task] ??= { runs: {}, configs: {} };
    tasks[task].runs[label] = { ...key[label]!, ...merged[label]! };
  }
  const counted = labels.filter((label) => !key[label]!.duplicate);
  for (const [task, group] of Object.entries(tasks)) group.configs = summarizeByConfig(counted.filter((label) => taskOf(label) === task), key, merged);
  return { method, judge_prompt: prompt, tasks, configs: summarizeByConfig(counted, key, merged), duplicates: duplicateAgreements(key, merged) };
}

function taskOf(label: string): string {
  return label.replace(/\d+$/, "").toLowerCase();
}

function mergeScores(files: readonly JudgeScores[]): Record<string, Score> {
  const merged: Record<string, Score> = {};
  for (const file of files) {
    for (const [label, score] of Object.entries(file)) {
      if (label in merged) throw new EvalSetupError(`label ${label} is scored in more than one scores file`);
      merged[label] = score;
    }
  }
  return merged;
}

function verifyLabels(key: BlindKey, scores: Readonly<Record<string, Score>>): void {
  const unscored = Object.keys(key).find((label) => !(label in scores));
  if (unscored !== undefined) throw new EvalSetupError(`label ${unscored} is in the key but has no score`);
  const unknown = Object.keys(scores).find((label) => !(label in key));
  if (unknown !== undefined) throw new EvalSetupError(`label ${unknown} is scored but is not in the key`);
  for (const [label, score] of Object.entries(scores)) verifyCriteria(label, score);
}

function verifyCriteria(label: string, score: Score): void {
  for (const criterion of CRITERIA) {
    const value: unknown = score[criterion];
    if (typeof value !== "number" || !(value >= MIN_SCORE && value <= MAX_SCORE)) {
      throw new EvalSetupError(`label ${label} has no ${MIN_SCORE}-${MAX_SCORE} score for ${criterion}`);
    }
  }
}

function summarizeByConfig(labels: readonly string[], key: BlindKey, scores: Readonly<Record<string, Score>>): Record<string, ConfigSummary> {
  const byConfig: Record<string, string[]> = {};
  for (const label of labels) (byConfig[key[label]!.config] ??= []).push(label);
  return Object.fromEntries(Object.entries(byConfig).map(([config, members]) => [config, { runs: members.length, means: meanOf(members.map((label) => scores[label]!)) }]));
}

function meanOf(members: readonly Score[]): Means {
  return Object.fromEntries(
    CRITERIA.map((criterion) => [criterion, Math.round((members.reduce((sum, score) => sum + score[criterion], 0) / members.length) * 100) / 100]),
  ) as Means;
}

function duplicateAgreements(key: BlindKey, scores: Readonly<Record<string, Score>>): DuplicateAgreement[] {
  return Object.entries(key)
    .filter(([, entry]) => entry.duplicate)
    .map(([label, entry]) => {
      const original = Object.keys(key).find((candidate) => !key[candidate]!.duplicate && key[candidate]!.id === entry.of);
      if (original === undefined) throw new EvalSetupError(`duplicate ${label} names ${entry.of ?? "no run"}, which is not in the key`);
      const maxDifference = Math.max(...CRITERIA.map((criterion) => Math.abs(scores[label]![criterion] - scores[original]![criterion])));
      return { task: taskOf(label), label, of: original, identical: maxDifference === 0, maxDifference };
    })
    .sort((left, right) => left.label.localeCompare(right.label));
}
