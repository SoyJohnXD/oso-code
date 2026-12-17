import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { aggregateScores, bundleResults, type BlindKey, type JudgeScores } from "../../../evals/lib/blind.ts";
import { bundlePlans, PLAN_CRITERIA } from "../../../evals/lib/blind-plans.ts";
import { EvalSetupError } from "../../../evals/lib/run-task.ts";
import { posixSpelled } from "../support/repository-paths.ts";

function write(root: string, files: Readonly<Record<string, string>>): string {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return root;
}

function sandbox(): string {
  return mkdtempSync(path.join(tmpdir(), "oso-blind-test-"));
}

function filesUnder(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name).slice(root.length + 1))
    .sort();
}

function fakeTasks(root: string): string {
  const tasksDir = path.join(root, "tasks");
  write(tasksDir, {
    "k/fixture/src/keep.ts": "keep",
    "k/fixture/src/edit.ts": "before",
    "k/fixture/test/old.test.ts": "old",
    "k/fixture/package.json": "{}",
    "k/checks/check.ts": "check",
    "k/prompt.solo.md": "the k spec",
    "l/fixture/src/keep.ts": "keep",
    "l/prompt.solo.md": "the l spec",
  });
  return tasksDir;
}

type FakeRecord = Readonly<{ outcome: string; reason: string; invalid?: string }>;

const PASSED: FakeRecord = { outcome: "pass", reason: "checks passed" };

function fakeConfig(root: string, group: string, config: string, runs: Readonly<Record<string, Record<string, string>>>, records: Readonly<Record<string, FakeRecord | null>> = {}): string {
  const dir = path.join(root, "results", group, config);
  for (const [run, files] of Object.entries(runs)) {
    for (const [file, content] of Object.entries(files)) write(path.join(dir, run, "work"), { [file]: content });
  }
  const recorded = Object.keys(runs).flatMap((run) => {
    const record = run in records ? records[run] : PASSED;
    if (record === null || record === undefined) return [];
    const [task, number] = run.split("-");
    return [{ task, run: Number(number), ...record }];
  });
  writeFileSync(path.join(dir, "results.json"), JSON.stringify({ runs: recorded }));
  return dir;
}

const firstOfEach = (max: number): number => max - 1;
const alwaysZero = (): number => 0;

function bundleFixture(random: (max: number) => number = alwaysZero) {
  const root = sandbox();
  const tasksDir = fakeTasks(root);
  const solo = fakeConfig(root, "g3", "sonnet-solo-thin", {
    "k-1": { "src/keep.ts": "keep", "src/edit.ts": "after", "src/new.ts": "new", "test/old.test.ts": "old", "test/new.test.ts": "t", "checks/check.ts": "mine", "package.json": "{}" },
    "k-2": { "src/keep.ts": "keep", "src/edit.ts": "other" },
    "l-1": { "src/keep.ts": "keep" },
  });
  const opus = fakeConfig(root, "g3", "opus-oso", { "k-1": { "src/edit.ts": "third" } });
  const out = path.join(root, "bundle", "blind");
  const result = bundleResults({ resultsDirs: [solo, opus], tasks: ["k", "l"], tasksDir, out, random });
  return { root, out, result, keyFile: path.join(root, "bundle", "key.json") };
}

test("bundling selects only created or changed src and test files and skips a run with no src change", () => {
  const { out, result } = bundleFixture();
  const bundled = filesUnder(path.join(out, "k")).filter((file) => !file.startsWith("_task")).map((file) => posixSpelled(file).split("/").slice(1).join("/"));
  assert.deepEqual([...new Set(bundled)].sort(), ["src/edit.ts", "src/new.ts", "test/new.test.ts"]);
  assert.ok(!bundled.some((file) => file.includes("keep.ts")));
  assert.ok(!bundled.some((file) => file.includes("old.test.ts")));
  assert.ok(!bundled.some((file) => file.includes("checks")));
  assert.ok(!bundled.some((file) => file.includes("package.json")));
  assert.ok(!existsSync(path.join(out, "l")));
  assert.deepEqual(result.skipped, ["g3/sonnet-solo-thin/l-1"]);
});

test("runs that are not a gradable pass or fail, or are invalid, are left out even with src changes and listed with their reason", () => {
  const root = sandbox();
  const tasksDir = fakeTasks(root);
  const opus = fakeConfig(
    root,
    "b1",
    "opus-h",
    { "k-1": { "src/edit.ts": "one" }, "k-2": { "src/edit.ts": "two" }, "k-3": { "src/edit.ts": "quota" }, "k-4": { "src/edit.ts": "knobs" }, "k-5": { "src/edit.ts": "lost" } },
    {
      "k-1": { outcome: "fail", reason: "checks/check.ts exited 1" },
      "k-3": { outcome: "error", reason: "claude reported success: You've hit your 5-hour limit" },
      "k-4": { outcome: "pass", reason: "checks passed", invalid: "knobs not applied" },
      "k-5": null,
    },
  );
  const out = path.join(root, "bundle", "blind");
  const result = bundleResults({ resultsDirs: [opus], tasks: ["k"], tasksDir, out, random: alwaysZero });
  assert.deepEqual(result.counts, { k: 2 });
  assert.deepEqual(
    result.excluded.map((exclusion) => [exclusion.id, exclusion.reason]),
    [
      ["b1/opus-h/k-3", "error: claude reported success: You've hit your 5-hour limit"],
      ["b1/opus-h/k-4", "invalid: knobs not applied"],
      ["b1/opus-h/k-5", "no record in results.json"],
    ],
  );
  const key = JSON.parse(readFileSync(path.join(root, "bundle", "key.json"), "utf8")) as BlindKey;
  assert.deepEqual([...new Set(Object.values(key).map((entry) => entry.id))].sort(), ["b1/opus-h/k-1", "b1/opus-h/k-2"]);
  assert.deepEqual(JSON.parse(readFileSync(path.join(root, "bundle", "excluded.json"), "utf8")), result.excluded);
});

test("bundling writes the task spec and the fixture file list for the judges", () => {
  const { out } = bundleFixture();
  assert.equal(readFileSync(path.join(out, "k", "_task", "spec.md"), "utf8"), "the k spec");
  assert.deepEqual(
    readFileSync(path.join(out, "k", "_task", "fixture-files.txt"), "utf8").trim().split("\n").sort(),
    ["package.json", "src/edit.ts", "src/keep.ts", "test/old.test.ts"],
  );
});

test("each task gets every run plus exactly one duplicate and the key maps every label back to its run", () => {
  const { out, keyFile } = bundleFixture(firstOfEach);
  const key = JSON.parse(readFileSync(keyFile, "utf8")) as BlindKey;
  const labels = readdirSync(path.join(out, "k")).filter((name) => name !== "_task").sort();
  assert.deepEqual(labels, ["K01", "K02", "K03", "K04"]);
  assert.deepEqual(Object.keys(key).sort(), labels);
  const entries = labels.map((label) => key[label]!);
  assert.equal(entries.filter((entry) => entry.duplicate).length, 1);
  assert.deepEqual(
    entries.filter((entry) => !entry.duplicate).map((entry) => entry.id).sort(),
    ["g3/opus-oso/k-1", "g3/sonnet-solo-thin/k-1", "g3/sonnet-solo-thin/k-2"],
  );
  const duplicate = entries.find((entry) => entry.duplicate)!;
  assert.equal(duplicate.of, duplicate.id);
  const original = labels.find((label) => !key[label]!.duplicate && key[label]!.id === duplicate.of)!;
  assert.deepEqual(filesUnder(path.join(out, "k", original)), filesUnder(path.join(out, "k", labels.find((label) => key[label]!.duplicate)!)));
});

test("a key entry carries the config, its group and the model read from the config name", () => {
  const { keyFile } = bundleFixture();
  const key = JSON.parse(readFileSync(keyFile, "utf8")) as BlindKey;
  const opus = Object.values(key).find((entry) => entry.id === "g3/opus-oso/k-1")!;
  assert.equal(opus.config, "opus-oso");
  assert.equal(opus.model, "opus");
  const sonnet = Object.values(key).find((entry) => entry.id === "g3/sonnet-solo-thin/k-1")!;
  assert.equal(sonnet.model, "sonnet");
});

test("the key is written beside the bundle directory, never inside it", () => {
  const { out, keyFile } = bundleFixture();
  assert.equal(keyFile, path.join(path.dirname(out), "key.json"));
  assert.ok(existsSync(keyFile));
  assert.ok(!filesUnder(out).some((file) => file.endsWith("key.json")));
});

test("a results directory with no run folders for the requested tasks is refused", () => {
  const root = sandbox();
  const tasksDir = fakeTasks(root);
  const empty = path.join(root, "results", "g1", "none");
  mkdirSync(empty, { recursive: true });
  assert.throws(
    () => bundleResults({ resultsDirs: [empty], tasks: ["k"], tasksDir, out: path.join(root, "b", "blind"), random: alwaysZero }),
    EvalSetupError,
  );
});

const CRITERIA = ["naming", "readability", "separation", "abstraction_discipline", "errors", "tests", "comments", "overall"] as const;

function scored(value: number, overrides: Partial<Record<(typeof CRITERIA)[number], number>> = {}): JudgeScores[string] {
  return { ...Object.fromEntries(CRITERIA.map((criterion) => [criterion, value])), ...overrides, hard_blockers: [], findings: [] } as JudgeScores[string];
}

const KEY: BlindKey = {
  K01: { id: "g/alpha/k-1", config: "alpha", model: "sonnet", duplicate: false },
  K02: { id: "g/beta/k-1", config: "beta", model: "opus", duplicate: false },
  K03: { id: "g/alpha/k-1", config: "alpha", model: "sonnet", duplicate: true, of: "g/alpha/k-1" },
  L01: { id: "g/alpha/l-1", config: "alpha", model: "sonnet", duplicate: false },
  L02: { id: "g/beta/l-1", config: "beta", model: "opus", duplicate: false },
};

const PROMPT = { path: "evals/judge/code-quality.md", sha256: "abc" };

test("aggregate computes per-config and per-task means and leaves duplicates out of them", () => {
  const scores: JudgeScores = {
    K01: scored(4),
    K02: scored(2),
    K03: scored(1),
    L01: scored(2, { naming: 5 }),
    L02: scored(3),
  };
  const measurement = aggregateScores({ key: KEY, scores: [scores], prompt: PROMPT, method: "m" });
  assert.equal(measurement.configs["alpha"]!.runs, 2);
  assert.equal(measurement.configs["alpha"]!.means["overall"], 3);
  assert.equal(measurement.configs["alpha"]!.means["naming"], 4.5);
  assert.equal(measurement.configs["beta"]!.means["overall"], 2.5);
  assert.equal(measurement.tasks["k"]!.configs["alpha"]!.means["overall"], 4);
  assert.equal(measurement.tasks["l"]!.configs["alpha"]!.means["naming"], 5);
  assert.equal(measurement.tasks["k"]!.runs["K03"]!.duplicate, true);
  assert.equal(measurement.tasks["k"]!.runs["K01"]!.config, "alpha");
  assert.deepEqual(measurement.judge_prompt, PROMPT);
});

test("aggregate reports whether each duplicate matched its original on every criterion and by how much it differed", () => {
  const same = aggregateScores({ key: KEY, scores: [{ K01: scored(4), K02: scored(2), K03: scored(4), L01: scored(3), L02: scored(3) }], prompt: PROMPT, method: "m" });
  assert.deepEqual(same.duplicates, [{ task: "k", label: "K03", of: "K01", identical: true, maxDifference: 0 }]);
  const apart = aggregateScores({
    key: KEY,
    scores: [{ K01: scored(4), K02: scored(2), K03: scored(4, { tests: 2 }), L01: scored(3), L02: scored(3) }],
    prompt: PROMPT,
    method: "m",
  });
  assert.deepEqual(apart.duplicates, [{ task: "k", label: "K03", of: "K01", identical: false, maxDifference: 2 }]);
});

test("aggregate merges several score files", () => {
  const measurement = aggregateScores({
    key: KEY,
    scores: [{ K01: scored(4), K02: scored(2), K03: scored(4) }, { L01: scored(3), L02: scored(3) }],
    prompt: PROMPT,
    method: "m",
  });
  assert.deepEqual(Object.keys(measurement.tasks).sort(), ["k", "l"]);
});

test("a key label with no score fails naming the label", () => {
  assert.throws(
    () => aggregateScores({ key: KEY, scores: [{ K01: scored(4), K02: scored(2), K03: scored(4), L01: scored(3) }], prompt: PROMPT, method: "m" }),
    (error: unknown) => error instanceof EvalSetupError && error.message.includes("L02"),
  );
});

test("a score for a label the key does not hold fails naming the label", () => {
  assert.throws(
    () => aggregateScores({ key: KEY, scores: [{ K01: scored(4), K02: scored(2), K03: scored(4), L01: scored(3), L02: scored(3), K09: scored(1) }], prompt: PROMPT, method: "m" }),
    (error: unknown) => error instanceof EvalSetupError && error.message.includes("K09"),
  );
});

test("a score missing a criterion fails naming the label and the criterion", () => {
  const broken = { ...scored(4) } as Record<string, unknown>;
  delete broken["errors"];
  assert.throws(
    () => aggregateScores({ key: KEY, scores: [{ K01: broken as JudgeScores[string], K02: scored(2), K03: scored(4), L01: scored(3), L02: scored(3) }], prompt: PROMPT, method: "m" }),
    (error: unknown) => error instanceof EvalSetupError && error.message.includes("K01") && error.message.includes("errors"),
  );
});

function planningFixture(random: (max: number) => number = alwaysZero) {
  const root = sandbox();
  const tasksDir = path.join(root, "tasks");
  write(tasksDir, { "m/fixture/src/codes.ts": "codes", "m/prompt.solo.md": "the m request" });
  const log = (exchanges: readonly object[]) => exchanges.map((exchange) => JSON.stringify(exchange)).join("\n");
  const config = path.join(root, "results", "s5", "sonnet-solo");
  write(config, {
    "m-1/operator-log.jsonl": log([
      { tool: "AskUserQuestion", question: "Can codes stack?", decisions: ["stacking"], answer: "One code per order." },
      { tool: "ExitPlanMode", plan: "# the m-1 plan", decisions: [] },
    ]),
    "m-2/operator-log.jsonl": log([{ tool: "turn-end", text: "Still thinking.", decisions: [], reply: "ok" }]),
    "m-4/operator-log.jsonl": log([{ tool: "ExitPlanMode", plan: "  ", decisions: [] }]),
    "m-3/operator-log.jsonl": log([{ tool: "ExitPlanMode", plan: "# quota plan", decisions: [] }]),
  });
  writeFileSync(
    path.join(config, "results.json"),
    JSON.stringify({
      runs: [
        { task: "m", run: 1, outcome: "pass", reason: "" },
        { task: "m", run: 2, outcome: "fail", reason: "" },
        { task: "m", run: 3, outcome: "error", reason: "quota" },
        { task: "m", run: 4, outcome: "fail", reason: "" },
      ],
    }),
  );
  const calibrationDir = write(path.join(root, "calibration"), { "m/high/plan.md": "# high", "m/high/conversation.md": "asked well", "m/low/plan.md": "# low" });
  const out = path.join(root, "bundle", "blind");
  const result = bundlePlans({ resultsDirs: [config], tasks: ["m"], tasksDir, out, random, calibrationDir });
  return { root, out, result, key: JSON.parse(readFileSync(path.join(root, "bundle", "key.json"), "utf8")) as BlindKey };
}

test("plan bundling holds each handed-over plan with its conversation, two calibration plans and one duplicate, and the repository for the judges", () => {
  const { out, result, key } = planningFixture();
  assert.deepEqual(result.counts, { m: 1 });
  const labels = readdirSync(path.join(out, "m")).filter((name) => name !== "_task").sort();
  assert.equal(labels.length, 4);
  assert.deepEqual(Object.values(key).filter((entry) => entry.calibration !== undefined && !entry.duplicate).map((entry) => entry.config).sort(), ["calibration-high", "calibration-low"]);
  const run = labels.find((label) => key[label]!.id === "s5/sonnet-solo/m-1" && !key[label]!.duplicate)!;
  assert.equal(readFileSync(path.join(out, "m", run, "plan.md"), "utf8"), "# the m-1 plan");
  assert.match(readFileSync(path.join(out, "m", run, "conversation.md"), "utf8"), /Can codes stack\?[\s\S]*One code per order\./);
  assert.equal(readFileSync(path.join(out, "m", "_task", "request.md"), "utf8"), "the m request");
  assert.equal(readFileSync(path.join(out, "m", "_task", "repo", "src", "codes.ts"), "utf8"), "codes");
  assert.ok(!JSON.stringify(filesUnder(out)).includes("operator-log"));
});

test("the duplicate measures agreement on a submitted plan even when the last candidate is drawn", () => {
  const { key } = planningFixture((max) => max - 1);
  assert.equal(Object.values(key).find((entry) => entry.duplicate)?.of, "s5/sonnet-solo/m-1");
});

test("plan bundling leaves out a run that handed no plan over and a run that did not end gradably, with their reasons", () => {
  const { result } = planningFixture();
  assert.deepEqual(result.excluded, [
    { id: "s5/sonnet-solo/m-2", reason: "no plan was handed over" },
    { id: "s5/sonnet-solo/m-3", reason: "error: quota" },
    { id: "s5/sonnet-solo/m-4", reason: "no plan was handed over" },
  ]);
});

function planScored(value: number): JudgeScores[string] {
  return { ...Object.fromEntries(PLAN_CRITERIA.map((criterion) => [criterion, value])), findings: [] } as JudgeScores[string];
}

test("plan aggregation scores the plan criteria, keeps calibration plans out of the configurations and reports whether the judge ordered them", () => {
  const key: BlindKey = {
    M01: { id: "s5/sonnet-solo/m-1", config: "sonnet-solo", model: "sonnet", duplicate: false },
    M02: { id: "calibration/m/high", config: "calibration-high", model: "none", duplicate: false, calibration: "high" },
    M03: { id: "calibration/m/low", config: "calibration-low", model: "none", duplicate: false, calibration: "low" },
  };
  const ordered = aggregateScores({ key, scores: [{ M01: planScored(3), M02: planScored(5), M03: planScored(1) }], prompt: PROMPT, method: "p", criteria: PLAN_CRITERIA });
  assert.deepEqual(Object.keys(ordered.configs), ["sonnet-solo"]);
  assert.equal(ordered.configs["sonnet-solo"]!.means["depth"], 3);
  assert.deepEqual(ordered.calibration, [{ task: "m", high: 5, low: 1, ordered: true }]);
  const inverted = aggregateScores({ key, scores: [{ M01: planScored(3), M02: planScored(2), M03: planScored(4) }], prompt: PROMPT, method: "p", criteria: PLAN_CRITERIA });
  assert.equal(inverted.calibration[0]!.ordered, false);
  assert.throws(() => aggregateScores({ key, scores: [{ M01: scored(3), M02: planScored(5), M03: planScored(1) }], prompt: PROMPT, method: "p", criteria: PLAN_CRITERIA }), /M01 has no 1-5 score for intent/);
});
