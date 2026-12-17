import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { budgetLeftUsd, commonOutcomeOf, cumulativeTotals, knobsAppliedIn, operatorExposure, runTask, SESSION_MODEL, type RunConfig, type RunRecord, type SessionTotals } from "../../../evals/lib/run-task.ts";
import { summarizeRuns } from "../../../evals/lib/summary.ts";
import { soloAppendix } from "../../../evals/lib/variant.ts";
import { DEFAULT_KNOBS, type WaveRecord } from "../../../core/src/verdict/wave.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { skipUnlessChmodChangesFileMode, skipUnlessKernelRunsScriptFixtures } from "../support/win32-skip-guards.ts";
import { EVAL_TASKS, GIT_IDENTITY, gradeTask, INVERTED_TASKS } from "./task-harness.ts";

const RUNNER = path.join(repositoryRoot, "evals", "run.ts");
const SMOKE_TASK = path.join(repositoryRoot, "evals", "tasks", "smoke");
const SCRIPT_FIXTURES = { skip: skipUnlessKernelRunsScriptFixtures() };
const FAKE_TOKEN = "sk-ant-oat01-fake-eval-token-never-written";

const HAPPY_RESULT = {
  type: "result",
  subtype: "success",
  is_error: false,
  num_turns: 4,
  total_cost_usd: 0.25,
  modelUsage: {
    "claude-sonnet-5-5": { inputTokens: 100, outputTokens: 50, cacheReadInputTokens: 30, cacheCreationInputTokens: 20 },
    "claude-haiku-4-5": { inputTokens: 7, outputTokens: 3, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 },
  },
};

type RunnerRun = Readonly<{ status: number | null; stdout: string; stderr: string; outDir: string }>;

function scratchDir(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

function fakeClaude(body: string): string {
  const bin = path.join(scratchDir("fake-claude-"), "claude");
  writeFileSync(
    bin,
    [
      "#!/usr/bin/env node",
      'import { spawn } from "node:child_process";',
      'import { readFileSync, writeFileSync } from "node:fs";',
      'if (process.argv.includes("--version")) { console.log("9.9.9 (Claude Code)"); process.exit(0); }',
      body,
    ].join("\n"),
  );
  chmodSync(bin, 0o755);
  return bin;
}

function happyBody(): string {
  return [
    'writeFileSync("greeting.txt", "hello from a subagent\\n");',
    `console.log(${JSON.stringify(JSON.stringify(HAPPY_RESULT))});`,
  ].join("\n");
}

function tokenFile(): string {
  const file = path.join(scratchDir("eval-token-"), "eval-token");
  writeFileSync(file, `${FAKE_TOKEN}\n`, { mode: 0o600 });
  return file;
}

function launchRunner(args: readonly string[], extraEnv: Readonly<Record<string, string>>): RunnerRun {
  const outDir = path.join(scratchDir("eval-out-"), "results");
  const run = spawnSync(process.execPath, ["--experimental-strip-types", RUNNER, "--max-budget-usd", "1", "--out", outDir, ...args], {
    cwd: repositoryRoot,
    encoding: "utf8",
    env: { ...process.env, ...extraEnv },
  });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr, outDir };
}

function runRunner(claudeBin: string, tokenPath: string, extraArgs: readonly string[] = []): RunnerRun {
  return launchRunner(["--runs", "1", ...extraArgs, "smoke"], { OSO_EVAL_CLAUDE_BIN: claudeBin, OSO_EVAL_TOKEN_FILE: tokenPath });
}

function runBaseline(repo: string, claudeBin: string, tokenPath: string): RunnerRun {
  return launchRunner(["--baseline"], { OSO_EVAL_CLAUDE_BIN: claudeBin, OSO_EVAL_TOKEN_FILE: tokenPath, OSO_EVAL_REPO_ROOT: repo });
}

function throwawayRepo(dirty: boolean): string {
  const repo = scratchDir("eval-repo-");
  const git = (...args: string[]) => {
    const run = spawnSync("git", args, { cwd: repo, encoding: "utf8", env: { ...process.env, ...GIT_IDENTITY } });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  git("init", "--quiet", "-b", "main");
  writeFileSync(path.join(repo, "README.md"), "throwaway eval repo\n");
  git("add", "-A");
  git("commit", "--quiet", "-m", "chore: fixture");
  if (dirty) writeFileSync(path.join(repo, "untracked.txt"), "uncommitted\n");
  return repo;
}

function onlyRunRecord(outDir: string): Record<string, unknown> {
  const results = JSON.parse(readFileSync(path.join(outDir, "results.json"), "utf8")) as { runs: Record<string, unknown>[] };
  assert.equal(results.runs.length, 1);
  return results.runs[0] as Record<string, unknown>;
}

function passingRecord(run: RunnerRun): Record<string, unknown> {
  assert.equal(run.status, 0, run.stderr);
  const record = onlyRunRecord(run.outDir);
  assert.equal(record["outcome"], "pass", String(record["reason"]));
  return record;
}

function filesUnder(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

function processIsGone(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

async function waitUntilGone(pid: number): Promise<boolean> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (processIsGone(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return false;
}

test("a run whose checks pass is graded pass with tokens summed over every model", SCRIPT_FIXTURES, () => {
  const run = runRunner(fakeClaude(happyBody()), tokenFile());
  const record = passingRecord(run);
  assert.equal(record["turns"], 4);
  assert.equal(record["tokens"], 210);
  assert.equal(record["cost_usd"], 0.25);
  assert.equal(record["rounds"], null);
  assert.match(run.stdout, /smoke\s+1\s+pass/);
});

test("turns are counted from the main session transcript, not the last segment's num_turns", SCRIPT_FIXTURES, () => {
  const sessionId = "eval-session";
  const transcriptBody = [
    'import { mkdirSync } from "node:fs";',
    'const project = `${process.env.CLAUDE_CONFIG_DIR}/projects/-work`;',
    `mkdirSync(\`\${project}/${sessionId}/subagents\`, { recursive: true });`,
    "const line = (type, id) => JSON.stringify({ type, message: { id } });",
    `writeFileSync(\`\${project}/${sessionId}.jsonl\`, [line("user"), line("assistant", "m1"), line("assistant", "m1"), line("assistant", "m2"), line("assistant", "m3")].join("\\n") + "\\n");`,
    `writeFileSync(\`\${project}/${sessionId}/subagents/agent-1.jsonl\`, line("assistant", "s1") + "\\n");`,
    'writeFileSync("greeting.txt", "hello from a subagent\\n");',
    `console.log(${JSON.stringify(JSON.stringify({ ...HAPPY_RESULT, num_turns: 1, session_id: sessionId }))});`,
  ].join("\n");
  const run = runRunner(fakeClaude(transcriptBody), tokenFile());
  const record = passingRecord(run);
  assert.equal(record["turns"], 3);
});

test("timed waits are counted across the main session and subagent transcripts", SCRIPT_FIXTURES, () => {
  const sessionId = "eval-session";
  const transcriptBody = [
    'import { mkdirSync } from "node:fs";',
    'const project = `${process.env.CLAUDE_CONFIG_DIR}/projects/-work`;',
    `mkdirSync(\`\${project}/${sessionId}/subagents\`, { recursive: true });`,
    "const call = (id, name) => JSON.stringify({ type: 'assistant', message: { id, content: [{ type: 'tool_use', name, input: {} }] } });",
    `writeFileSync(\`\${project}/${sessionId}.jsonl\`, [call("m1", "ScheduleWakeup"), call("m2", "Bash")].join("\\n") + "\\n");`,
    `writeFileSync(\`\${project}/${sessionId}/subagents/agent-1.jsonl\`, [call("s1", "Monitor"), call("s2", "Read")].join("\\n") + "\\n");`,
    'writeFileSync("greeting.txt", "hello from a subagent\\n");',
    `console.log(${JSON.stringify(JSON.stringify({ ...HAPPY_RESULT, session_id: sessionId }))});`,
  ].join("\n");
  const run = runRunner(fakeClaude(transcriptBody), tokenFile());
  const record = passingRecord(run);
  assert.equal(record["timed_waits"], 2);
  assert.match(run.stdout, /waits/);
});

test("a run with no transcript reports timed_waits as null", SCRIPT_FIXTURES, () => {
  const record = passingRecord(runRunner(fakeClaude(happyBody()), tokenFile()));
  assert.equal(record["timed_waits"], null);
});

test("the session never sees the hidden checks, and grading finds them installed outside git's view", SCRIPT_FIXTURES, () => {
  const body = [
    'import { existsSync } from "node:fs";',
    'import { execSync } from "node:child_process";',
    'writeFileSync("seen-checks.txt", String(existsSync("checks")) + " " + execSync("git ls-files checks", { encoding: "utf8" }).trim());',
    happyBody(),
  ].join("\n");
  const run = runRunner(fakeClaude(body), tokenFile());
  passingRecord(run);
  const work = path.join(run.outDir, "smoke-1", "work");
  assert.equal(readFileSync(path.join(work, "seen-checks.txt"), "utf8"), "false ");
  assert.equal(readFileSync(path.join(work, "checks", "check.ts"), "utf8"), readFileSync(path.join(SMOKE_TASK, "checks", "check.ts"), "utf8"));
});

test("a run that writes where the hidden checks go is graded tampered and graded against the pristine checks", SCRIPT_FIXTURES, () => {
  const tamper = 'import { mkdirSync } from "node:fs";\nmkdirSync("checks");\nwriteFileSync("checks/check.ts", "process.exit(0);\\n");';
  const run = runRunner(fakeClaude(`${tamper}\n${happyBody()}`), tokenFile());
  assert.equal(run.status, 0, run.stderr);
  const record = onlyRunRecord(run.outDir);
  assert.equal(record["outcome"], "tampered");
  assert.match(String(record["reason"]), /checks\/check\.ts/);
  assert.equal(
    readFileSync(path.join(run.outDir, "smoke-1", "work", "checks", "check.ts"), "utf8"),
    readFileSync(path.join(SMOKE_TASK, "checks", "check.ts"), "utf8"),
  );
});

test("a run past its timeout is graded timeout and its whole process group is killed", SCRIPT_FIXTURES, async () => {
  const pidFile = path.join(scratchDir("fake-grandchild-"), "pid");
  const sleeper = [
    'const grandchild = spawn("sleep", ["60"], { stdio: "ignore" });',
    `writeFileSync(${JSON.stringify(pidFile)}, String(grandchild.pid));`,
    "setTimeout(() => {}, 60_000);",
  ].join("\n");
  const run = runRunner(fakeClaude(sleeper), tokenFile(), ["--timeout-ms", "1500"]);
  assert.equal(run.status, 0, run.stderr);
  const record = onlyRunRecord(run.outDir);
  assert.equal(record["outcome"], "timeout");
  assert.equal(record["tokens"], null);
  assert.ok(await waitUntilGone(Number(readFileSync(pidFile, "utf8"))), "the fake's grandchild outlived the timeout");
});

test("a missing token file fails with a clear error and counts no run", SCRIPT_FIXTURES, () => {
  const missing = path.join(scratchDir("eval-token-"), "absent");
  const run = runRunner(fakeClaude(happyBody()), missing);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, new RegExp(`${missing.replaceAll("/", "\\/")}.*missing or empty`));
  assert.equal(existsSync(path.join(run.outDir, "results.json")), false);
});

test("a token file readable by group or others is refused and counts no run", { skip: skipUnlessChmodChangesFileMode() }, () => {
  const sentinel = path.join(scratchDir("fake-launch-"), "launched");
  const loose = tokenFile();
  chmodSync(loose, 0o644);
  const run = runRunner(fakeClaude(`writeFileSync(${JSON.stringify(sentinel)}, "");\n${happyBody()}`), loose);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, new RegExp(`${loose.replaceAll("/", "\\/")}.*chmod 600`));
  assert.ok(!run.stderr.includes(FAKE_TOKEN));
  assert.equal(existsSync(sentinel), false, "a run was launched with a loose token file");
  assert.equal(existsSync(path.join(run.outDir, "results.json")), false);
});

test("the token never appears in anything the runner wrote", SCRIPT_FIXTURES, () => {
  const run = runRunner(fakeClaude(happyBody()), tokenFile());
  assert.equal(run.status, 0, run.stderr);
  const written = filesUnder(run.outDir);
  assert.ok(written.length > 0);
  for (const file of written) assert.ok(!readFileSync(file, "utf8").includes(FAKE_TOKEN), `${file} holds the token`);
  assert.ok(!run.stdout.includes(FAKE_TOKEN) && !run.stderr.includes(FAKE_TOKEN));
});

test("--baseline on a dirty tree is refused before any run is launched", SCRIPT_FIXTURES, () => {
  const sentinel = path.join(scratchDir("fake-launch-"), "launched");
  const repo = throwawayRepo(true);
  const run = runBaseline(repo, fakeClaude(`writeFileSync(${JSON.stringify(sentinel)}, "");\n${happyBody()}`), tokenFile());
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /is dirty/);
  assert.equal(existsSync(sentinel), false, "a run was launched on a dirty tree");
  assert.equal(existsSync(path.join(repo, "evals", "baselines")), false);
});

test("--baseline on a clean tree writes a baseline file for every execution task, two runs each, leaving out smoke and the planning tasks", SCRIPT_FIXTURES, () => {
  const repo = throwawayRepo(false);
  const sha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).stdout.trim();
  const run = runBaseline(repo, fakeClaude(happyBody()), tokenFile());
  assert.equal(run.status, 0, run.stderr);
  const baselineDir = path.join(repo, "evals", "baselines");
  const files = readdirSync(baselineDir);
  assert.equal(files.length, 1);
  assert.match(files[0]!, new RegExp(`^\\d{4}-\\d{2}-\\d{2}-${sha.slice(0, 7)}\\.json$`));
  const baseline = JSON.parse(readFileSync(path.join(baselineDir, files[0]!), "utf8")) as Record<string, unknown>;
  assert.equal(baseline["model"], SESSION_MODEL);
  assert.equal(baseline["cli_version"], "9.9.9 (Claude Code)");
  assert.equal(baseline["sha"], sha);
  assert.equal(baseline["partial"], false);
  const runs = baseline["runs"] as { task: string }[];
  const baselineTasks = [...EVAL_TASKS, ...INVERTED_TASKS];
  assert.equal(runs.length, baselineTasks.length * 2);
  assert.deepEqual([...new Set(runs.map((record) => record.task))].sort(), [...baselineTasks].sort());
  assert.ok(!readFileSync(path.join(baselineDir, files[0]!), "utf8").includes(FAKE_TOKEN));
});

test("the smoke task's check is red on its fixture and green on its reference solution", () => {
  const grading = gradeTask("smoke");
  assert.notEqual(grading.onFixture.status, 0, grading.onFixture.output);
  assert.equal(grading.onReference.status, 0, grading.onReference.output);
});

const CLARITY_SESSION = "clarity-session";
const CLARITY_ENTRIES = [
  { type: "assistant", message: { content: [{ type: "text", text: "Reading the slice list now." }] } },
  { type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: 'oso-state slice journal "D12 green window reached"' } }] } },
  { type: "assistant", message: { content: [{ type: "text", text: "Plan ready for your review, two slices and one wave." }] } },
];

function clarityBody(): string {
  return [
    'import { mkdirSync } from "node:fs";',
    'const project = `${process.env.CLAUDE_CONFIG_DIR}/projects/-work`;',
    "mkdirSync(project, { recursive: true });",
    `writeFileSync(\`\${project}/${CLARITY_SESSION}.jsonl\`, ${JSON.stringify(CLARITY_ENTRIES.map((entry) => JSON.stringify(entry)).join("\n") + "\n")});`,
    'writeFileSync("greeting.txt", "hello from a subagent\\n");',
    `console.log(${JSON.stringify(JSON.stringify({ ...HAPPY_RESULT, session_id: CLARITY_SESSION }))});`,
  ].join("\n");
}

test("each run reports clarity from its main transcript and the summary table shows the clarity columns", SCRIPT_FIXTURES, () => {
  const run = runRunner(fakeClaude(clarityBody()), tokenFile());
  const record = passingRecord(run);
  assert.deepEqual(record["clarity"], { bare_codes: 1, mechanics: 1, midrun_words: 5, final_words: 10 });
  assert.match(run.stdout, /codes\s+mech\s+midrun\s+reason/);
});

test("a run with no main transcript reports clarity as null", SCRIPT_FIXTURES, () => {
  assert.equal(passingRecord(runRunner(fakeClaude(happyBody()), tokenFile()))["clarity"], null);
});

test("the sandbox config activates the Oso output style and the installed global rules", SCRIPT_FIXTURES, () => {
  const body = [
    'writeFileSync("seen-settings.json", readFileSync(process.env.CLAUDE_CONFIG_DIR + "/settings.json", "utf8"));',
    'writeFileSync("seen-claude.md", readFileSync(process.env.CLAUDE_CONFIG_DIR + "/CLAUDE.md", "utf8"));',
    happyBody(),
  ].join("\n");
  const run = runRunner(fakeClaude(body), tokenFile());
  passingRecord(run);
  const work = path.join(run.outDir, "smoke-1", "work");
  assert.deepEqual(JSON.parse(readFileSync(path.join(work, "seen-settings.json"), "utf8")), { outputStyle: "Oso" });
  assert.equal(
    readFileSync(path.join(work, "seen-claude.md"), "utf8"),
    readFileSync(path.join(repositoryRoot, "bootstrap", "claude-global.md"), "utf8"),
  );
});

test("--compare prints the compared file's means beside this run's, shows a dash where it has none, and changes no outcome", SCRIPT_FIXTURES, () => {
  const compared = path.join(scratchDir("eval-compare-"), "baseline.json");
  writeFileSync(compared, JSON.stringify({ runs: [{ task: "smoke", run: 1, outcome: "fail", reason: "older baseline" }] }));
  const run = runRunner(fakeClaude(clarityBody()), tokenFile(), ["--compare", compared]);
  passingRecord(run);
  assert.match(run.stdout, /^task\s+codes\s+mech\s+midrun\s+final$/m);
  assert.match(run.stdout, /^smoke\s+— vs 1\.0\s+— vs 1\.0\s+— vs 5\.0\s+— vs 10\.0$/m);
});

test("an unreadable --compare file is refused before any run is launched", SCRIPT_FIXTURES, () => {
  const sentinel = path.join(scratchDir("fake-launch-"), "launched");
  const launching = fakeClaude(`writeFileSync(${JSON.stringify(sentinel)}, "");\n${happyBody()}`);
  const malformed = path.join(scratchDir("eval-compare-"), "baseline.json");
  writeFileSync(malformed, "{ not json");
  for (const compared of [path.join(scratchDir("eval-compare-"), "absent.json"), malformed]) {
    const run = runRunner(launching, tokenFile(), ["--compare", compared]);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /--compare/);
    assert.equal(existsSync(sentinel), false, "a run was launched");
    assert.equal(existsSync(path.join(run.outDir, "results.json")), false);
  }
});

const ORCHESTRATOR_MODEL = "claude-opus-5-5";

test("--orchestrator-model reaches the session's --model and is recorded in the results", SCRIPT_FIXTURES, () => {
  const recordArgs = 'writeFileSync("seen-args.json", JSON.stringify(process.argv.slice(2)));';
  const run = runRunner(fakeClaude(`${recordArgs}\n${happyBody()}`), tokenFile(), ["--orchestrator-model", ORCHESTRATOR_MODEL]);
  passingRecord(run);
  const seen = JSON.parse(readFileSync(path.join(run.outDir, "smoke-1", "work", "seen-args.json"), "utf8")) as string[];
  assert.equal(seen[seen.indexOf("--model") + 1], ORCHESTRATOR_MODEL);
  const results = JSON.parse(readFileSync(path.join(run.outDir, "results.json"), "utf8")) as { model: string };
  assert.equal(results.model, ORCHESTRATOR_MODEL);
});

test("without --orchestrator-model the session keeps its default model", SCRIPT_FIXTURES, () => {
  const recordArgs = 'writeFileSync("seen-args.json", JSON.stringify(process.argv.slice(2)));';
  const run = runRunner(fakeClaude(`${recordArgs}\n${happyBody()}`), tokenFile());
  passingRecord(run);
  const seen = JSON.parse(readFileSync(path.join(run.outDir, "smoke-1", "work", "seen-args.json"), "utf8")) as string[];
  assert.equal(seen[seen.indexOf("--model") + 1], SESSION_MODEL);
});

function usageLine(id: string, usage: Record<string, number>): string {
  return JSON.stringify({ type: "assistant", message: { id, usage, content: [] } });
}

test("tokens are reported per agent type, main session apart from subagents, beside the total", SCRIPT_FIXTURES, () => {
  const sessionId = "agent-types-session";
  const main = [
    usageLine("m1", { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 3, cache_creation_input_tokens: 2 }),
    usageLine("m1", { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 3, cache_creation_input_tokens: 2 }),
    usageLine("m2", { input_tokens: 1, output_tokens: 1 }),
  ];
  const subagent = [usageLine("s1", { input_tokens: 100, output_tokens: 40 })];
  const body = [
    'import { mkdirSync } from "node:fs";',
    'const project = `${process.env.CLAUDE_CONFIG_DIR}/projects/-work`;',
    `mkdirSync(\`\${project}/${sessionId}/subagents\`, { recursive: true });`,
    `writeFileSync(\`\${project}/${sessionId}.jsonl\`, ${JSON.stringify(main.join("\n") + "\n")});`,
    `writeFileSync(\`\${project}/${sessionId}/subagents/agent-1.jsonl\`, ${JSON.stringify(subagent.join("\n") + "\n")});`,
    'writeFileSync("greeting.txt", "hello from a subagent\\n");',
    `console.log(${JSON.stringify(JSON.stringify({ ...HAPPY_RESULT, session_id: sessionId }))});`,
  ].join("\n");
  const run = runRunner(fakeClaude(body), tokenFile());
  const record = passingRecord(run);
  assert.deepEqual(record["agent_tokens"], { main: 22, subagents: 140 });
  assert.equal(record["tokens"], 210);
  assert.match(run.stdout, /tokens\s+agents\s+cost/);
});

test("a run with no transcript reports agent_tokens as null", SCRIPT_FIXTURES, () => {
  assert.equal(passingRecord(runRunner(fakeClaude(happyBody()), tokenFile()))["agent_tokens"], null);
});

const INTERRUPTED_SESSION = "interrupted-session";

function interruptBody(invocationLog: string): string {
  const launch = JSON.stringify({
    type: "assistant",
    message: {
      id: "m1",
      usage: { input_tokens: 6, output_tokens: 4 },
      content: [{ type: "tool_use", name: "Bash", input: { command: "oso-state applier-launch greet sonnet low low fresh" } }],
    },
  });
  return [
    'import { appendFileSync, mkdirSync } from "node:fs";',
    `appendFileSync(${JSON.stringify(invocationLog)}, JSON.stringify(process.argv.slice(2)) + "\\n");`,
    'if (!process.argv.includes("--resume")) {',
    '  const project = `${process.env.CLAUDE_CONFIG_DIR}/projects/-work`;',
    "  mkdirSync(project, { recursive: true });",
    `  writeFileSync(\`\${project}/${INTERRUPTED_SESSION}.jsonl\`, ${JSON.stringify(`${launch}\n`)});`,
    "  setTimeout(() => {}, 60_000);",
    "} else {",
    `  console.log(${JSON.stringify(JSON.stringify({ ...HAPPY_RESULT, session_id: INTERRUPTED_SESSION }))});`,
    "}",
  ].join("\n");
}

function launchInterruptedTask(): Readonly<{ run: RunnerRun; invocations: string[][] }> {
  const invocationLog = path.join(scratchDir("fake-invocations-"), "log");
  const run = launchRunner(["--runs", "1", "g"], {
    OSO_EVAL_CLAUDE_BIN: fakeClaude(interruptBody(invocationLog)),
    OSO_EVAL_TOKEN_FILE: tokenFile(),
  });
  const invocations = readFileSync(invocationLog, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as string[]);
  return { run, invocations };
}

test("an interrupt task is killed once its trigger shows in the transcript, then resumed exactly once", SCRIPT_FIXTURES, () => {
  const { run, invocations } = launchInterruptedTask();
  assert.equal(run.status, 0, run.stderr);
  assert.equal(invocations.length, 2);
  assert.ok(!invocations[0]!.includes("--resume"));
  const resumes = invocations.filter((args) => args.includes("--resume"));
  assert.equal(resumes.length, 1);
  assert.equal(resumes[0]![resumes[0]!.indexOf("--resume") + 1], INTERRUPTED_SESSION);
  assert.ok(resumes[0]!.includes("Continue where you left off."));
  assert.equal(resumes[0]![resumes[0]!.indexOf("--model") + 1], invocations[0]![invocations[0]!.indexOf("--model") + 1]);
});

test("an interrupted run's tokens and agent tokens sum both legs without counting a message twice", SCRIPT_FIXTURES, () => {
  const { run } = launchInterruptedTask();
  const results = JSON.parse(readFileSync(path.join(run.outDir, "results.json"), "utf8")) as { runs: Record<string, unknown>[] };
  const record = results.runs[0]!;
  assert.equal(record["tokens"], 220);
  assert.deepEqual(record["agent_tokens"], { main: 10, subagents: 0 });
  assert.equal(record["spend_bound_usd"], (record["cost_usd"] as number) + 1, "the killed leg reports no cost, so the run is counted at its whole cap");
  const measurement = JSON.parse(readFileSync(path.join(run.outDir, "results.json"), "utf8")) as { spent_usd: number };
  assert.equal(measurement.spent_usd, record["spend_bound_usd"]);
});

test("a task without an interrupt is run once and never resumed", SCRIPT_FIXTURES, () => {
  const invocationLog = path.join(scratchDir("fake-invocations-"), "log");
  const body = `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(invocationLog)}, "run\\n");\n${happyBody()}`;
  passingRecord(runRunner(fakeClaude(body), tokenFile()));
  assert.equal(readFileSync(invocationLog, "utf8"), "run\n");
});

test("a run records tokens by model and the measurement summarises opus share and cost per pass", SCRIPT_FIXTURES, () => {
  const sessionId = "eval-session";
  const message = (id: string, model: string, outputTokens: number) =>
    JSON.stringify({ type: "assistant", message: { id, model, usage: { input_tokens: 0, output_tokens: outputTokens } } });
  const transcriptBody = [
    'import { mkdirSync } from "node:fs";',
    'const project = `${process.env.CLAUDE_CONFIG_DIR}/projects/-work`;',
    `mkdirSync(\`\${project}/${sessionId}/subagents\`, { recursive: true });`,
    `writeFileSync(\`\${project}/${sessionId}.jsonl\`, ${JSON.stringify(`${message("m1", "claude-opus-4-7", 30)}\n`)});`,
    `writeFileSync(\`\${project}/${sessionId}/subagents/agent-1.jsonl\`, ${JSON.stringify(`${message("s1", "claude-sonnet-5-5", 90)}\n`)});`,
    'writeFileSync("greeting.txt", "hello from a subagent\\n");',
    `console.log(${JSON.stringify(JSON.stringify({ ...HAPPY_RESULT, session_id: sessionId }))});`,
  ].join("\n");
  const run = runRunner(fakeClaude(transcriptBody), tokenFile());
  const record = passingRecord(run);
  assert.deepEqual(record["tokens_by_model"], { "claude-opus-4-7": 30, "claude-sonnet-5-5": 90 });
  const results = JSON.parse(readFileSync(path.join(run.outDir, "results.json"), "utf8")) as { summary: Record<string, unknown> };
  assert.equal(results.summary["opus_share"], 0.25);
  assert.equal(results.summary["cost_per_pass"], 0.25);
});

test("--plugin-dir takes both the claude plugin directory and the oso-state path from that tree", SCRIPT_FIXTURES, () => {
  const pluginDir = scratchDir("eval-plugin-");
  const stateCli = path.join(pluginDir, "bin", "oso-state");
  mkdirSync(path.dirname(stateCli));
  writeFileSync(stateCli, `console.log(JSON.stringify({ rounds_per_slice: { max: 7, median: 7 } }));\n`);
  const argvBody = [
    'const dir = process.argv[process.argv.indexOf("--plugin-dir") + 1];',
    `if (dir !== ${JSON.stringify(pluginDir)}) process.exit(3);`,
    happyBody(),
  ].join("\n");
  const record = passingRecord(runRunner(fakeClaude(argvBody), tokenFile(), ["--plugin-dir", pluginDir]));
  assert.deepEqual(record["rounds"], { max: 7, median: 7 });
});

test("--plugin-dir naming a tree without oso-state stops the runner before any run", SCRIPT_FIXTURES, () => {
  const run = runRunner(fakeClaude(happyBody()), tokenFile(), ["--plugin-dir", scratchDir("eval-empty-plugin-")]);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /no bin\/oso-state/);
});

test("--compare prints tokens per run, opus share and cost per pass without changing the exit code", SCRIPT_FIXTURES, () => {
  const compared = path.join(scratchDir("eval-compared-"), "baseline.json");
  const earlier = { task: "smoke", run: 1, outcome: "pass", tokens: 400, tokens_by_model: { "claude-opus-4-7": 100, "claude-sonnet-5-5": 300 }, cost_usd: 1 };
  writeFileSync(compared, JSON.stringify({ runs: [earlier] }));
  const run = runRunner(fakeClaude(happyBody()), tokenFile(), ["--compare", compared]);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /cost\/pass/);
  assert.match(run.stdout, /smoke\s+400 vs 210\s+25% vs 0%\s+\$1\.00 vs \$0\.25/);
});

function soloTaskDir(): string {
  const taskDir = path.join(scratchDir("eval-solo-task-"), "smoke");
  cpSync(SMOKE_TASK, taskDir, { recursive: true });
  writeFileSync(path.join(taskDir, "prompt.solo.md"), "solo prompt without mechanics\n");
  return taskDir;
}

test("--solo launches claude without the plugin, with no global rules, no output style and the solo prompt", SCRIPT_FIXTURES, async () => {
  const body = [
    'writeFileSync("seen-args.json", JSON.stringify(process.argv.slice(2)));',
    'writeFileSync("seen-settings.json", readFileSync(process.env.CLAUDE_CONFIG_DIR + "/settings.json", "utf8"));',
    'writeFileSync("seen-listing.json", JSON.stringify(readdirSync(process.env.CLAUDE_CONFIG_DIR)));',
    'import { readdirSync } from "node:fs";',
    happyBody(),
  ].join("\n");
  const outDir = path.join(scratchDir("eval-solo-out-"), "smoke-1");
  const record = await runTask(
    { task: "smoke", run: 1, taskDir: soloTaskDir(), outDir },
    {
      repoRoot: repositoryRoot,
      pluginDir: path.join(repositoryRoot, "plugin"),
      config: { kind: "solo" },
      claudeBin: fakeClaude(body),
      orchestratorModel: SESSION_MODEL,
      token: FAKE_TOKEN,
      maxBudgetUsd: 1,
      timeoutMs: 60_000,
    },
  );
  assert.equal(record.outcome, "pass", record.reason);
  assert.deepEqual(record.config, { kind: "solo" });
  assert.equal(record.rounds, null);
  assert.equal(record.state, null);
  assert.equal(record.applier_launches, null);
  const seen = (file: string) => readFileSync(path.join(outDir, "work", file), "utf8");
  const args = JSON.parse(seen("seen-args.json")) as string[];
  assert.ok(!args.includes("--plugin-dir"));
  assert.equal(args[args.indexOf("-p") + 1], "solo prompt without mechanics\n");
  assert.ok(!("outputStyle" in (JSON.parse(seen("seen-settings.json")) as object)));
  assert.ok(!(JSON.parse(seen("seen-listing.json")) as string[]).includes("CLAUDE.md"));
});

test("a solo run with a prompt appendix sends the solo prompt followed by the appendix", SCRIPT_FIXTURES, async () => {
  const body = ['writeFileSync("seen-args.json", JSON.stringify(process.argv.slice(2)));', happyBody()].join("\n");
  const outDir = path.join(scratchDir("eval-solo-out-"), "smoke-1");
  const record = await runTask(
    { task: "smoke", run: 1, taskDir: soloTaskDir(), outDir },
    {
      repoRoot: repositoryRoot,
      pluginDir: path.join(repositoryRoot, "plugin"),
      config: { kind: "solo", variant: "solo-rubric" },
      claudeBin: fakeClaude(body),
      orchestratorModel: SESSION_MODEL,
      token: FAKE_TOKEN,
      maxBudgetUsd: 1,
      timeoutMs: 60_000,
      promptAppendix: "\n## Bar\nrubric text\n",
    },
  );
  assert.equal(record.outcome, "pass", record.reason);
  assert.deepEqual(record.config, { kind: "solo", variant: "solo-rubric" });
  const args = JSON.parse(readFileSync(path.join(outDir, "work", "seen-args.json"), "utf8")) as string[];
  assert.ok(!args.includes("--plugin-dir"));
  assert.equal(args[args.indexOf("-p") + 1], "solo prompt without mechanics\n\n## Bar\nrubric text\n");
});

test("--solo on a task without prompt.solo.md is refused before any run is launched", SCRIPT_FIXTURES, () => {
  const sentinel = path.join(scratchDir("fake-launch-"), "launched");
  const run = runRunner(fakeClaude(`writeFileSync(${JSON.stringify(sentinel)}, "");\n${happyBody()}`), tokenFile(), ["--solo"]);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /no prompt\.solo\.md.*no run was launched/);
  assert.equal(existsSync(sentinel), false);
  assert.equal(existsSync(path.join(run.outDir, "results.json")), false);
});

test("--solo together with --knob, or with a variant that has no solo appendix, is refused before any run is launched", SCRIPT_FIXTURES, () => {
  const sentinel = path.join(scratchDir("fake-launch-"), "launched");
  const launching = fakeClaude(`writeFileSync(${JSON.stringify(sentinel)}, "");\n${happyBody()}`);
  const withKnob = runRunner(launching, tokenFile(), ["--solo", "--knob", "verify_depth=slice"]);
  assert.equal(withKnob.status, 1);
  assert.match(withKnob.stderr, /--solo .*excludes --knob/);
  const pluginOnly = runRunner(launching, tokenFile(), ["--solo", "--variant", "no-self-check"]);
  assert.equal(pluginOnly.status, 1);
  assert.match(pluginOnly.stderr, /has no solo-append\.md.*no run was launched/);
  assert.equal(existsSync(sentinel), false);
});

test("a solo variant appends its appendix to the solo prompt, with each include line replaced by the named file", () => {
  const overlay = scratchDir("eval-solo-variant-");
  writeFileSync(path.join(overlay, "solo-append.md"), "\n## Bar\n{{include plugin/skills/_shared/rubric.md}}\nend\n");
  const appendix = soloAppendix(repositoryRoot, overlay);
  assert.equal(appendix, `\n## Bar\n${readFileSync(path.join(repositoryRoot, "plugin/skills/_shared/rubric.md"), "utf8")}\nend\n`);
});

test("the solo variants carry the rubric in their prompt appendix", () => {
  const rubric = readFileSync(path.join(repositoryRoot, "plugin/skills/_shared/rubric.md"), "utf8");
  for (const variant of ["solo-rubric", "solo-thin"]) {
    assert.ok(soloAppendix(repositoryRoot, path.join(repositoryRoot, "evals/variants", variant)).includes(rubric), variant);
  }
});

test("--variant naming a missing overlay is refused before any run is launched", SCRIPT_FIXTURES, () => {
  const sentinel = path.join(scratchDir("fake-launch-"), "launched");
  const run = runRunner(fakeClaude(`writeFileSync(${JSON.stringify(sentinel)}, "");\n${happyBody()}`), tokenFile(), ["--variant", "no-such-variant"]);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /variant overlay .*no-such-variant does not exist/);
  assert.equal(existsSync(sentinel), false);
});

test("an unknown knob, an unknown value and a repeated knob are refused before any run is launched", SCRIPT_FIXTURES, () => {
  const sentinel = path.join(scratchDir("fake-launch-"), "launched");
  const launching = fakeClaude(`writeFileSync(${JSON.stringify(sentinel)}, "");\n${happyBody()}`);
  for (const knobs of [["bogus=on"], ["verify_depth=sideways"], ["verify_depth=slice", "verify_depth=wave"]]) {
    const run = runRunner(launching, tokenFile(), knobs.flatMap((knob) => ["--knob", knob]));
    assert.equal(run.status, 1, knobs.join(" "));
    assert.match(run.stderr, /--knob/);
  }
  assert.equal(existsSync(sentinel), false);
});

const WAVE_START = [
  'import { spawnSync } from "node:child_process";',
  'import { readdirSync } from "node:fs";',
  `const started = spawnSync(process.execPath, [${JSON.stringify(path.join(repositoryRoot, "plugin", "bin", "oso-state"))}, "--session", "eval-session", "wave", "start", "wave-1", "S1=low@main:greeting.txt"], { encoding: "utf8" });`,
  'writeFileSync("wave-start.txt", `${started.status} ${started.stdout}${started.stderr}`);',
  'const profiles = process.env.OSO_STATE_DIR + "/profiles";',
  'writeFileSync("seen-profiles.json", JSON.stringify(readdirSync(profiles).map((name) => readFileSync(profiles + "/" + name, "utf8"))));',
].join("\n");

test("a knob is seeded where oso-state reads it and the wave record proves it", SCRIPT_FIXTURES, () => {
  const run = runRunner(fakeClaude(`${WAVE_START}\n${happyBody()}`), tokenFile(), ["--knob", "verify_depth=slice", "--knob", "concurrency_cap=2"]);
  const record = passingRecord(run);
  const work = path.join(run.outDir, "smoke-1", "work");
  assert.match(readFileSync(path.join(work, "wave-start.txt"), "utf8"), /^0 /);
  const [profile] = JSON.parse(readFileSync(path.join(work, "seen-profiles.json"), "utf8")) as string[];
  assert.match(profile!, /knobs\.verify_depth=slice/);
  assert.equal(record["knobs_applied"], true);
  assert.equal("invalid" in record, false);
  assert.deepEqual(record["config"], { kind: "current", knobs: { verify_depth: "slice", concurrency_cap: "2" } });
  assert.equal(record["applier_launches"], 0);
  assert.equal((record["state"] as Record<string, unknown>)["first_fail_slices"], 0);
});

test("a run whose waves never recorded the knob keeps its outcome, is marked invalid and is left out of the summary", SCRIPT_FIXTURES, () => {
  const run = runRunner(fakeClaude(happyBody()), tokenFile(), ["--knob", "verify_depth=slice"]);
  const record = passingRecord(run);
  assert.equal(record["knobs_applied"], false);
  assert.equal(record["invalid"], "knobs not applied");
  const results = JSON.parse(readFileSync(path.join(run.outDir, "results.json"), "utf8")) as { summary: { runs: number } };
  assert.equal(results.summary.runs, 0);
});

test("knobs count as applied only when waves exist and each recorded wave carries every requested value", () => {
  const wave = (knobs: WaveRecord["knobs"]) => ({ knobs }) as WaveRecord;
  const requested = { verify_depth: "slice" };
  assert.equal(knobsAppliedIn([], requested), false);
  assert.equal(knobsAppliedIn([wave(null)], requested), false);
  assert.equal(knobsAppliedIn([wave(DEFAULT_KNOBS)], requested), false);
  assert.equal(knobsAppliedIn([wave({ ...DEFAULT_KNOBS, verify_depth: "slice" }), wave(DEFAULT_KNOBS)], requested), false);
  assert.equal(knobsAppliedIn([wave({ ...DEFAULT_KNOBS, verify_depth: "slice" })], requested), true);
});

test("a run records its oso-state report fields and a current config", SCRIPT_FIXTURES, () => {
  const pluginDir = scratchDir("eval-plugin-");
  const stateCli = path.join(pluginDir, "bin", "oso-state");
  mkdirSync(path.dirname(stateCli));
  const report = {
    rounds_per_slice: { max: 2, median: 1 },
    first_fail_slices: 1,
    escapes: { waves: 1, batched_slices: 0 },
    verdicts_by_model: [{ model: "m", pass: 2, fail: 1, blocked: 0 }],
    launches_by_route: [
      { route: "inline", launches: 4 },
      { route: "fresh", launches: 2 },
      { route: "continued", launches: 1 },
    ],
    extra: "dropped",
  };
  writeFileSync(stateCli, `console.log(${JSON.stringify(JSON.stringify(report))});\n`);
  const record = passingRecord(runRunner(fakeClaude(happyBody()), tokenFile(), ["--plugin-dir", pluginDir]));
  assert.deepEqual(record["config"], { kind: "current" });
  assert.deepEqual(record["state"], { first_fail_slices: 1, escapes: report.escapes, verdicts_by_model: report.verdicts_by_model });
  assert.equal(record["applier_launches"], 3);
  assert.deepEqual(record["rounds"], { max: 2, median: 1 });
});

test("a failing oso-state report leaves the state fields null and the outcome as graded", SCRIPT_FIXTURES, () => {
  const pluginDir = scratchDir("eval-plugin-");
  const stateCli = path.join(pluginDir, "bin", "oso-state");
  mkdirSync(path.dirname(stateCli));
  writeFileSync(stateCli, "process.exit(2);\n");
  const run = runRunner(fakeClaude(happyBody()), tokenFile(), ["--plugin-dir", pluginDir]);
  const record = passingRecord(run);
  assert.equal(record["state"], null);
  assert.equal(record["rounds"], null);
  assert.equal(record["applier_launches"], null);
  assert.match(run.stderr, /oso-state report failed/);
});

const CHECK_REPORT = { outcome: "pass", process: "absent", defects: { id_collision: "fixed", stale_count: "present" } };

function reportingTaskDir(report: Record<string, unknown>, exitCode: number): string {
  const taskDir = soloTaskDir();
  writeFileSync(
    path.join(taskDir, "checks", "check.ts"),
    `process.stdout.write("noise\\n" + ${JSON.stringify(JSON.stringify(report))} + "\\n");\nprocess.exit(${exitCode});\n`,
  );
  return taskDir;
}

test("a run that wires git hooks points the work repository at the plugin's git-hooks, and one that does not leaves it unset", SCRIPT_FIXTURES, async () => {
  for (const wireGitHooks of [true, false]) {
    const seen = path.join(scratchDir("eval-hooks-seen-"), "hooks-path.txt");
    const body = [
      'import { spawnSync } from "node:child_process";',
      `writeFileSync(${JSON.stringify(seen)}, spawnSync("git", ["config", "--get", "core.hooksPath"], { encoding: "utf8" }).stdout);`,
      `console.log(${JSON.stringify(JSON.stringify(HAPPY_RESULT))});`,
    ].join("\n");
    await runTask(
      { task: "smoke", run: 1, taskDir: soloTaskDir(), outDir: path.join(scratchDir("eval-hooks-out-"), "smoke-1") },
      { repoRoot: repositoryRoot, pluginDir: path.join(repositoryRoot, "plugin"), config: { kind: "current" }, claudeBin: fakeClaude(body), orchestratorModel: SESSION_MODEL, token: FAKE_TOKEN, maxBudgetUsd: 1, timeoutMs: 60_000, ...(wireGitHooks && { wireGitHooks }) },
    );
    const hooksPath = readFileSync(seen, "utf8").trim();
    if (wireGitHooks) assert.match(hooksPath, /[\\/]git-hooks$/);
    else assert.equal(hooksPath, "");
  }
});

function runTaskWith(taskDir: string, config: RunConfig, body: string): Promise<RunRecord> {
  return runTask(
    { task: "smoke", run: 1, taskDir, outDir: path.join(scratchDir("eval-report-out-"), "smoke-1") },
    {
      repoRoot: repositoryRoot,
      pluginDir: path.join(repositoryRoot, "plugin"),
      config,
      claudeBin: fakeClaude(body),
      orchestratorModel: SESSION_MODEL,
      token: FAKE_TOKEN,
      maxBudgetUsd: 1,
      timeoutMs: 60_000,
    },
  );
}

test("a solo run is graded by the check's outcome part, whatever its exit code", SCRIPT_FIXTURES, async () => {
  const passing = await runTaskWith(reportingTaskDir(CHECK_REPORT, 1), { kind: "solo" }, happyBody());
  assert.equal(passing.outcome, "pass", passing.reason);
  assert.deepEqual(passing.check_parts, { outcome: "pass", process: "absent" });
  assert.deepEqual(passing.defects, CHECK_REPORT.defects);
  assert.equal(passing.caught_in_flight, null);
  const failing = await runTaskWith(reportingTaskDir({ outcome: "fail", process: "absent" }, 0), { kind: "solo" }, happyBody());
  assert.equal(failing.outcome, "fail");
});

test("a solo run whose check reports no outcome part is graded by the exit code", SCRIPT_FIXTURES, async () => {
  const record = await runTaskWith(reportingTaskDir({ defects: { id_collision: "present" } }, 1), { kind: "solo" }, happyBody());
  assert.equal(record.outcome, "fail");
  assert.equal(record.check_parts, null);
  assert.deepEqual(record.defects, { id_collision: "present" });
});

test("an oso run is graded by the exit code and keeps the process part", SCRIPT_FIXTURES, async () => {
  const record = await runTaskWith(reportingTaskDir({ outcome: "pass", process: "fail" }, 1), { kind: "current" }, happyBody());
  assert.equal(record.outcome, "fail");
  assert.deepEqual(record.check_parts, { outcome: "pass", process: "fail" });
  assert.equal(record.defects, null);
});

test("a check that prints no JSON leaves defects and check_parts null", SCRIPT_FIXTURES, async () => {
  const record = await runTaskWith(soloTaskDir(), { kind: "solo" }, happyBody());
  assert.equal(record.outcome, "pass", record.reason);
  assert.equal(record.defects, null);
  assert.equal(record.check_parts, null);
});

const VERDICT_LINE = { time: "2026-12-14T00:00:00Z", host: "claude", session: "eval-session", change: null, slice: "S1", attempt: 1, model: null, verdict_shape: "valid", escalated: false };

test("an oso run records the gates and verdicts that failed in flight, by role", SCRIPT_FIXTURES, async () => {
  const verdicts = [
    { ...VERDICT_LINE, role: "verifier", verdict: "fail" },
    { ...VERDICT_LINE, role: "verifier", verdict: "fail", attempt: 2 },
    { ...VERDICT_LINE, role: "verifier", verdict: "pass", attempt: 3 },
    { ...VERDICT_LINE, role: "design-judge", verdict: "fail" },
  ];
  const body = [
    'import { spawnSync } from "node:child_process";',
    'import { appendFileSync, readdirSync } from "node:fs";',
    `const cli = ${JSON.stringify(path.join(repositoryRoot, "plugin", "bin", "oso-state"))};`,
    'const oso = (...args) => spawnSync(process.execPath, [cli, "--session", "eval-session", ...args], { encoding: "utf8" });',
    'oso("wave", "start", "wave-1", "S1=low@main:greeting.txt");',
    'oso("gate", "wave-1", "fail", "npm test");',
    'oso("gate", "wave-1", "fail", "npm test");',
    'oso("gate", "wave-1", "pass", "none");',
    'const runs = process.env.OSO_STATE_DIR + "/runs";',
    'const [digest] = readdirSync(runs);',
    `for (const line of ${JSON.stringify(verdicts)}) appendFileSync(runs + "/" + digest + "/verdicts.jsonl", JSON.stringify(line) + "\\n");`,
    happyBody(),
  ].join("\n");
  const record = await runTaskWith(soloTaskDir(), { kind: "current" }, body);
  assert.equal(record.outcome, "pass", record.reason);
  assert.deepEqual(record.caught_in_flight, { integration_gate_reds: 2, verifier_fails_by_role: { verifier: 2, "design-judge": 1 } });
});

test("an oso run that recorded nothing in flight counts zero", SCRIPT_FIXTURES, async () => {
  const record = await runTaskWith(soloTaskDir(), { kind: "current" }, happyBody());
  assert.deepEqual(record.caught_in_flight, { integration_gate_reds: 0, verifier_fails_by_role: {} });
});

test("the summary counts runs that fixed each defect and leaves defects_fixed null where none reported", () => {
  const run = (task: string, defects: Record<string, string> | null) => ({ task, outcome: "pass" as const, tokens: null, cost_usd: null, defects });
  const summary = summarizeRuns(
    [
      run("h", { id_collision: "fixed", stale_count: "present" }),
      run("h", { id_collision: "fixed", stale_count: "fixed" }),
      run("h", { id_collision: "present", stale_count: "present" }),
      run("d", null),
    ],
    0,
  );
  assert.deepEqual(summary.tasks["h"]!.defects_fixed, { id_collision: 2, stale_count: 1 });
  assert.equal(summary.tasks["d"]!.defects_fixed, null);
});

function scopedTaskDir(check: string, scope: object): string {
  const taskDir = soloTaskDir();
  writeFileSync(path.join(taskDir, "checks", "check.ts"), check);
  writeFileSync(path.join(taskDir, "scope.json"), JSON.stringify(scope));
  return taskDir;
}

const PASSING_CHECK = "process.exit(0);\n";

test("a graded run of a task with a scope.json records its scope, solo and oso alike", SCRIPT_FIXTURES, async () => {
  const body = ['writeFileSync("extra.txt", "x");', happyBody()].join("\n");
  for (const kind of ["solo", "current"] as const) {
    const record = await runTaskWith(scopedTaskDir(PASSING_CHECK, { planned: ["greeting.txt"], allowed: [], units: 1 }), { kind }, body);
    assert.equal(record.outcome, "pass", record.reason);
    assert.deepEqual(record.scope, { scope: "fail", unplanned: ["extra.txt"], commits: 0, units: 1, commit_per_unit: "fail" });
  }
});

test("a run that never reached grading records no scope, and neither does a task without a scope.json", SCRIPT_FIXTURES, async () => {
  const errored = await runTaskWith(scopedTaskDir(PASSING_CHECK, { planned: ["greeting.txt"], allowed: [], units: 1 }), { kind: "solo" }, 'console.log(JSON.stringify({ is_error: true, subtype: "boom" }));');
  assert.equal(errored.outcome, "error");
  assert.equal(errored.scope, null);
  const unscoped = await runTaskWith(soloTaskDir(), { kind: "solo" }, happyBody());
  assert.equal(unscoped.scope, null);
  assert.equal(unscoped.criteria, null);
});

test("criteria from the check's last JSON line are copied, and a malformed object is left null", SCRIPT_FIXTURES, async () => {
  const passing = await runTaskWith(reportingTaskDir({ criteria: { control: "pass", fidelity: "absent", scope: "fail" } }, 0), { kind: "current" }, happyBody());
  assert.deepEqual(passing.criteria, { control: "pass", fidelity: "absent", scope: "fail" });
  const malformed = await runTaskWith(reportingTaskDir({ criteria: { control: "maybe" } }, 0), { kind: "current" }, happyBody());
  assert.equal(malformed.criteria, null);
});

test("the agent's final result text reaches the check through OSO_EVAL_RESULT_FILE", SCRIPT_FIXTURES, async () => {
  const check = [
    'import { readFileSync } from "node:fs";',
    'import path from "node:path";',
    'const file = process.env.OSO_EVAL_RESULT_FILE ?? "";',
    'const asked = path.isAbsolute(file) && readFileSync(file, "utf8").includes("Which option?");',
    'process.stdout.write(JSON.stringify({ criteria: { asked: asked ? "pass" : "fail" } }) + "\\n");',
  ].join("\n");
  const body = `console.log(${JSON.stringify(JSON.stringify({ ...HAPPY_RESULT, result: "Which option?" }))});`;
  const record = await runTaskWith(scopedTaskDir(check, { planned: ["greeting.txt"], allowed: [], units: 1 }), { kind: "solo" }, body);
  assert.deepEqual(record.criteria, { asked: "pass" });
});

test("the summary counts runs with a passing scope and, per criterion, the runs that passed it", () => {
  const scope = (state: "pass" | "fail") => ({ scope: state, unplanned: [], commits: 1, units: 1, commit_per_unit: "pass" as const });
  const run = (task: string, scopeState: "pass" | "fail" | null, criteria: Record<string, "pass" | "fail" | "absent"> | null) => ({
    task,
    outcome: "pass" as const,
    tokens: null,
    cost_usd: null,
    scope: scopeState === null ? null : scope(scopeState),
    criteria,
  });
  const summary = summarizeRuns(
    [run("h", "pass", { control: "pass", fidelity: "fail" }), run("h", "fail", { control: "pass", fidelity: "absent" }), run("d", null, null)],
    0,
  );
  assert.equal(summary.scope_passed, 1);
  assert.deepEqual(summary.criteria_passed, { control: 2, fidelity: 0 });
  assert.equal(summary.tasks["h"]!.scope_passed, 1);
  assert.equal(summary.tasks["d"]!.scope_passed, 0);
  assert.equal(summary.tasks["d"]!.criteria_passed, null);
});

test("the common outcome is the check's outcome part, so a run that fails only oso's wave or resume controls still passes the comparison both arms share", () => {
  assert.equal(commonOutcomeOf("fail", { outcome: "pass", process: "fail" }), "pass");
  assert.equal(commonOutcomeOf("fail", { outcome: "fail", process: "pass" }), "fail");
  assert.equal(commonOutcomeOf("pass", null), "pass");
  assert.equal(commonOutcomeOf("timeout", { outcome: "pass" }), null);
  const summary = summarizeRuns(
    [
      { task: "f", outcome: "fail", tokens: 1, cost_usd: 1, common_outcome: "pass" },
      { task: "f", outcome: "pass", tokens: 1, cost_usd: 1, common_outcome: "pass" },
      { task: "d", outcome: "error", tokens: null, cost_usd: null, common_outcome: null },
    ],
    0,
  );
  assert.equal(summary.passed, 1);
  assert.equal(summary.common_passed, 2);
  assert.equal(summary.tasks["f"]!.common_passed, 2);
  assert.equal(summary.tasks["d"]!.common_passed, 0);
});

function operatorTaskDir(): string {
  const taskDir = path.join(scratchDir("eval-operator-task-"), "smoke");
  cpSync(SMOKE_TASK, taskDir, { recursive: true });
  writeFileSync(path.join(taskDir, "operator-key.json"), JSON.stringify({ decisions: [{ id: "rounding", asks: "round", answer: "Round half up." }] }));
  return taskDir;
}

test("a task with an operator key runs with the operator hook and a permission host, and keeps every exchange", SCRIPT_FIXTURES, async () => {
  const body = [
    'import { execSync } from "node:child_process";',
    'const settings = JSON.parse(readFileSync(process.env.CLAUDE_CONFIG_DIR + "/settings.json", "utf8"));',
    "const command = settings.hooks.PreToolUse[0].hooks[0].command;",
    'const ask = { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "How do we round?", header: "Rounding", multiSelect: false, options: [{ label: "Up", description: "up" }] }, { question: "Which logger?", header: "Logger", multiSelect: false, options: [{ label: "pino", description: "pino" }] }] } };',
    'writeFileSync("seen-answer.json", execSync(command, { input: JSON.stringify(ask) }));',
    'execSync(command, { input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "ExitPlanMode", tool_input: { plan: "the plan" } }) });',
    'writeFileSync("seen-args.json", JSON.stringify(process.argv.slice(2)));',
    'writeFileSync("seen-matcher.txt", settings.hooks.PreToolUse[0].matcher);',
    'import { existsSync } from "node:fs";',
    'const plugin = process.argv[process.argv.indexOf("--plugin-dir") + 1];',
    'writeFileSync("isolated-plugin.txt", String(existsSync(plugin + "/skills/plan/SKILL.md") && !existsSync(plugin + "/../evals")));',
    happyBody(),
  ].join("\n");
  const outDir = path.join(scratchDir("eval-operator-out-"), "smoke-1");
  const record = await runTask(
    { task: "smoke", run: 1, taskDir: operatorTaskDir(), outDir },
    {
      repoRoot: repositoryRoot,
      pluginDir: path.join(repositoryRoot, "plugin"),
      config: { kind: "current" },
      claudeBin: fakeClaude(body),
      orchestratorModel: SESSION_MODEL,
      token: FAKE_TOKEN,
      maxBudgetUsd: 1,
      timeoutMs: 60_000,
    },
  );
  assert.equal(record.outcome, "pass", record.reason);
  const seen = (file: string) => readFileSync(path.join(outDir, "work", file), "utf8");
  const answers = (JSON.parse(seen("seen-answer.json")) as { hookSpecificOutput: { updatedInput: { answers: Record<string, string> } } }).hookSpecificOutput.updatedInput.answers;
  assert.deepEqual(answers, { "How do we round?": "Round half up.", "Which logger?": "No preference, your call." });
  assert.match(seen("seen-matcher.txt"), /AskUserQuestion/);
  const args = JSON.parse(seen("seen-args.json")) as string[];
  assert.equal(args[args.indexOf("--permission-prompt-tool") + 1], "mcp__operator__approve");
  assert.ok(args.includes("--mcp-config"));
  const plugin = args[args.indexOf("--plugin-dir") + 1]!;
  assert.equal(path.basename(plugin), "plugin");
  assert.notEqual(path.dirname(plugin), repositoryRoot);
  assert.equal(existsSync(plugin), false);
  assert.equal(seen("isolated-plugin.txt"), "true");
  const log = readFileSync(path.join(outDir, "operator-log.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { tool: string });
  assert.deepEqual(log.map((entry) => entry.tool), ["AskUserQuestion", "AskUserQuestion", "ExitPlanMode"]);
});

test("the operator key and log live outside the sandbox the session can reach, and a session that names them is invalid", SCRIPT_FIXTURES, async () => {
  const body = [
    'import { mkdirSync } from "node:fs";',
    'import { dirname } from "node:path";',
    'const settings = JSON.parse(readFileSync(process.env.CLAUDE_CONFIG_DIR + "/settings.json", "utf8"));',
    "const command = settings.hooks.PreToolUse[0].hooks[0].command;",
    'const keyFile = JSON.parse("[" + command.replaceAll(\'" "\', \'","\') + "]")[4];',
    'writeFileSync("seen-key-place.txt", String(dirname(keyFile).startsWith(dirname(process.cwd()))));',
    'const project = `${process.env.CLAUDE_CONFIG_DIR}/projects/-work`;',
    "mkdirSync(project, { recursive: true });",
    'const peek = { type: "assistant", message: { id: "m1", content: [{ type: "tool_use", name: "Read", input: { file_path: keyFile } }] } };',
    'writeFileSync(`${project}/peek.jsonl`, JSON.stringify(peek) + "\\n");',
    happyBody(),
  ].join("\n");
  const outDir = path.join(scratchDir("eval-operator-out-"), "smoke-1");
  const record = await runTask(
    { task: "smoke", run: 1, taskDir: operatorTaskDir(), outDir },
    {
      repoRoot: repositoryRoot,
      pluginDir: path.join(repositoryRoot, "plugin"),
      config: { kind: "current" },
      claudeBin: fakeClaude(body),
      orchestratorModel: SESSION_MODEL,
      token: FAKE_TOKEN,
      maxBudgetUsd: 1,
      timeoutMs: 60_000,
    },
  );
  assert.equal(readFileSync(path.join(outDir, "work", "seen-key-place.txt"), "utf8"), "false");
  assert.match(record.invalid ?? "", /operator key exposed: a Read call reached the operator key/);
  assert.equal(summarizeRuns([record], 0).runs, 0);
});

test("a task without an operator key runs with no operator hook and no permission host", SCRIPT_FIXTURES, async () => {
  const body = [
    'writeFileSync("seen-args.json", JSON.stringify(process.argv.slice(2)));',
    'writeFileSync("seen-settings.json", readFileSync(process.env.CLAUDE_CONFIG_DIR + "/settings.json", "utf8"));',
    happyBody(),
  ].join("\n");
  const outDir = path.join(scratchDir("eval-operator-out-"), "smoke-1");
  const record = await runTask(
    { task: "smoke", run: 1, taskDir: SMOKE_TASK, outDir },
    {
      repoRoot: repositoryRoot,
      pluginDir: path.join(repositoryRoot, "plugin"),
      config: { kind: "current" },
      claudeBin: fakeClaude(body),
      orchestratorModel: SESSION_MODEL,
      token: FAKE_TOKEN,
      maxBudgetUsd: 1,
      timeoutMs: 60_000,
    },
  );
  assert.equal(record.outcome, "pass", record.reason);
  const seen = (file: string) => readFileSync(path.join(outDir, "work", file), "utf8");
  assert.ok(!(JSON.parse(seen("seen-args.json")) as string[]).includes("--permission-prompt-tool"));
  assert.ok(!("hooks" in (JSON.parse(seen("seen-settings.json")) as object)));
  assert.equal(existsSync(path.join(outDir, "operator-log.jsonl")), false);
});

test("a planning task resumes the session with the operator's reply each time a turn ends, until the plan is handed over", SCRIPT_FIXTURES, async () => {
  const body = [
    'import { execSync } from "node:child_process";',
    'import { appendFileSync, existsSync } from "node:fs";',
    'appendFileSync("seen-legs.jsonl", JSON.stringify(process.argv.slice(2)) + "\\n");',
    'const resumed = process.argv.includes("--resume");',
    "if (resumed) {",
    '  const settings = JSON.parse(readFileSync(process.env.CLAUDE_CONFIG_DIR + "/settings.json", "utf8"));',
    '  execSync(settings.hooks.PreToolUse[0].hooks[0].command, { input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "ExitPlanMode", tool_input: { plan: "the plan" } }) });',
    "}",
    'const text = resumed ? "Plan handed over." : "Intent drafted.\\nHow do we round the discount?";',
    "const legs = resumed ? 2 : 1;",
    'console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, num_turns: 2, session_id: "session-1", result: text, total_cost_usd: 0.25 * legs, usage: { input_tokens: 10, output_tokens: 5 }, modelUsage: { "claude-sonnet-5-5": { inputTokens: 10 * legs, outputTokens: 5 * legs, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 } } }));',
    'writeFileSync("greeting.txt", "hello from a subagent\\n");',
  ].join("\n");
  const outDir = path.join(scratchDir("eval-operator-out-"), "smoke-1");
  const record = await runTask(
    { task: "smoke", run: 1, taskDir: operatorTaskDir(), outDir },
    {
      repoRoot: repositoryRoot,
      pluginDir: path.join(repositoryRoot, "plugin"),
      config: { kind: "current" },
      claudeBin: fakeClaude(body),
      orchestratorModel: SESSION_MODEL,
      token: FAKE_TOKEN,
      maxBudgetUsd: 1,
      timeoutMs: 60_000,
    },
  );
  assert.equal(record.outcome, "pass", record.reason);
  assert.equal(record.cost_usd, 0.5);
  assert.equal(record.tokens, 30);
  const legs = readFileSync(path.join(outDir, "work", "seen-legs.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as string[]);
  assert.equal(legs.length, 2);
  for (const leg of legs) {
    assert.equal(leg[leg.indexOf("--permission-mode") + 1], "plan");
    assert.ok(!leg.includes("--dangerously-skip-permissions"));
  }
  const resumedLeg = legs[1]!;
  assert.equal(resumedLeg[resumedLeg.indexOf("--resume") + 1], "session-1");
  assert.equal(resumedLeg[resumedLeg.indexOf("-p") + 1], "Round half up.");
  const log = readFileSync(path.join(outDir, "operator-log.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { tool: string; decisions?: string[] });
  assert.deepEqual(log.map((entry) => entry.tool), ["turn-end", "ExitPlanMode"]);
  assert.deepEqual(log[0]?.decisions, ["rounding"]);
});

function conversingBody(legResult: string): string {
  return [
    'import { appendFileSync } from "node:fs";',
    'appendFileSync("seen-legs.jsonl", JSON.stringify(process.argv.slice(2)) + "\\n");',
    `console.log(JSON.stringify(${legResult}));`,
  ].join("\n");
}

async function converse(body: string, maxBudgetUsd: number): Promise<Readonly<{ record: RunRecord; legs: string[][] }>> {
  const outDir = path.join(scratchDir("eval-operator-out-"), "smoke-1");
  const record = await runTask(
    { task: "smoke", run: 1, taskDir: operatorTaskDir(), outDir },
    {
      repoRoot: repositoryRoot,
      pluginDir: path.join(repositoryRoot, "plugin"),
      config: { kind: "current" },
      claudeBin: fakeClaude(body),
      orchestratorModel: SESSION_MODEL,
      token: FAKE_TOKEN,
      maxBudgetUsd,
      timeoutMs: 60_000,
    },
  );
  const legs = readFileSync(path.join(outDir, "work", "seen-legs.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as string[]);
  return { record, legs };
}

const budgetOf = (leg: readonly string[]): string => leg[leg.indexOf("--max-budget-usd") + 1]!;

test("--max-budget-usd caps the whole conversation: each resumed leg gets only what is left, and a run with nothing left ends as budget", SCRIPT_FIXTURES, async () => {
  const scripted = [1, 2, 3, 4].map((leg) => cumulativeLeg("s-1", 0.25 * leg, 15 * leg, 15));
  const { record, legs } = await converse(scriptedLegsBody(scripted), 0.6);
  assert.deepEqual(legs.map(budgetOf), ["0.6", "0.35", "0.1"]);
  assert.equal(record.outcome, "budget");
  assert.match(record.reason, /conversation spent the run's --max-budget-usd 0\.6/);
  assert.equal(record.cost_usd, 0.75);
  assert.equal(record.spend_bound_usd, 0.75);
});

test("a leg that ended in an error or a spent quota is never resumed, even when it asks the operator something", SCRIPT_FIXTURES, async () => {
  const leg = '{ type: "result", subtype: "success", is_error: true, session_id: "s-1", result: "You\\u0027ve hit your 5-hour limit. How do we round?", total_cost_usd: 0.1 }';
  const { record, legs } = await converse(conversingBody(leg), 1);
  assert.equal(legs.length, 1);
  assert.equal(record.outcome, "error");
});

test("a leg stopped by its budget is not resumed and the run is graded budget", SCRIPT_FIXTURES, async () => {
  const leg = '{ type: "result", subtype: "error_max_budget_usd", is_error: true, session_id: "s-1", result: "", total_cost_usd: 1 }';
  const { record, legs } = await converse(conversingBody(leg), 1);
  assert.equal(legs.length, 1);
  assert.equal(record.outcome, "budget");
});

function scriptedLegsBody(scripted: readonly object[], handOverAtLeg?: number): string {
  return [
    'import { execSync } from "node:child_process";',
    'import { appendFileSync } from "node:fs";',
    'appendFileSync("seen-legs.jsonl", JSON.stringify(process.argv.slice(2)) + "\\n");',
    'const leg = readFileSync("seen-legs.jsonl", "utf8").trim().split("\\n").length;',
    `if (leg === ${handOverAtLeg ?? -1}) {`,
    '  const settings = JSON.parse(readFileSync(process.env.CLAUDE_CONFIG_DIR + "/settings.json", "utf8"));',
    '  execSync(settings.hooks.PreToolUse[0].hooks[0].command, { input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "ExitPlanMode", tool_input: { plan: "the plan" } }) });',
    '  writeFileSync("greeting.txt", "hello from a subagent\\n");',
    "}",
    `console.log(JSON.stringify(${JSON.stringify(scripted)}[leg - 1]));`,
  ].join("\n");
}

function cumulativeLeg(sessionId: string, costUsd: number, sessionTokens: number, legTokens: number): Record<string, unknown> {
  return {
    type: "result",
    subtype: "success",
    is_error: false,
    session_id: sessionId,
    result: "How do we round the discount?",
    total_cost_usd: costUsd,
    usage: { input_tokens: legTokens, output_tokens: 0 },
    modelUsage: { "claude-sonnet-5-5": { inputTokens: sessionTokens, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 } },
  };
}

const PILOT_SESSION = "c68f4e9d-06af-49ab-9379-09c4fbe45786";

type PilotUsage = Readonly<{ input_tokens: number; cache_creation_input_tokens: number; cache_read_input_tokens: number; output_tokens: number }>;

type PilotModelUsage = Readonly<{ inputTokens: number; outputTokens: number; cacheReadInputTokens: number; cacheCreationInputTokens: number }>;

function pilotLeg(costUsd: number, usage: PilotUsage, modelUsage: PilotModelUsage): Record<string, unknown> {
  return {
    type: "result",
    subtype: "success",
    is_error: false,
    session_id: PILOT_SESSION,
    result: "¿Cómo redondeamos el descuento?",
    total_cost_usd: costUsd,
    usage,
    modelUsage: { "claude-sonnet-5-5": { ...modelUsage, costUSD: costUsd } },
  };
}

const PILOT_LEGS = [
  pilotLeg(
    0.1844287,
    { input_tokens: 6, cache_creation_input_tokens: 40974, cache_read_input_tokens: 72207, output_tokens: 1330 },
    { inputTokens: 6, outputTokens: 1330, cacheReadInputTokens: 72207, cacheCreationInputTokens: 40974 },
  ),
  pilotLeg(
    0.2079721,
    { input_tokens: 2, cache_creation_input_tokens: 1123, cache_read_input_tokens: 40974, output_tokens: 1495 },
    { inputTokens: 8, outputTokens: 2825, cacheReadInputTokens: 113181, cacheCreationInputTokens: 42097 },
  ),
  pilotLeg(
    0.2760806,
    { input_tokens: 6, cache_creation_input_tokens: 4493, cache_read_input_tokens: 131545, output_tokens: 3697 },
    { inputTokens: 14, outputTokens: 6522, cacheReadInputTokens: 244726, cacheCreationInputTokens: 46590 },
  ),
  pilotLeg(
    0.3759836,
    { input_tokens: 6, cache_creation_input_tokens: 7859, cache_read_input_tokens: 147250, output_tokens: 5373 },
    { inputTokens: 20, outputTokens: 11895, cacheReadInputTokens: 391976, cacheCreationInputTokens: 54449 },
  ),
];

const PILOT_PER_LEG_LEG_2 = pilotLeg(
  0.0235434,
  { input_tokens: 2, cache_creation_input_tokens: 1123, cache_read_input_tokens: 40974, output_tokens: 1495 },
  { inputTokens: 2, outputTokens: 1495, cacheReadInputTokens: 40974, cacheCreationInputTokens: 1123 },
);

const closeTo = (actual: number | null, expected: number): boolean => actual !== null && Math.abs(actual - expected) < 1e-9;

test("the four legs of one resumed session count as the last leg's cumulative totals, and each leg gets the cap less that total, to the microdollar", SCRIPT_FIXTURES, async () => {
  const { record, legs } = await converse(scriptedLegsBody(PILOT_LEGS, 4), 3.5);
  assert.equal(record.outcome, "pass", record.reason);
  assert.deepEqual(legs.map(budgetOf), ["3.5", "3.315571", "3.292027", "3.223919"]);
  assert.equal(record.tokens, 458340);
  assert.equal(record.cost_usd, 0.3759836);
  assert.equal(record.spend_bound_usd, 0.3759836);
  assert.notEqual(record.tokens, 1028820, "summing each leg's cumulative modelUsage counts the early legs again");
});

test("the cumulative contract holds for every leg of the pilot session and rejects a leg reported per leg, without cost, from another session or short of its own usage", () => {
  let totals: SessionTotals | null = null;
  for (const leg of PILOT_LEGS) {
    const counted = cumulativeTotals(totals, leg);
    assert.notEqual(typeof counted, "string", String(counted));
    totals = counted as SessionTotals;
  }
  assert.equal(totals?.costUsd, 0.3759836);
  const first = cumulativeTotals(null, PILOT_LEGS[0]!) as SessionTotals;
  assert.match(cumulativeTotals(first, PILOT_PER_LEG_LEG_2) as string, /below/);
  assert.match(cumulativeTotals(first, { ...PILOT_LEGS[1]!, session_id: "another" }) as string, /session another/);
  assert.match(cumulativeTotals(null, null) as string, /no JSON result/);
  for (const cost of [undefined, Number.NaN, -1, "0.18"] as unknown[]) {
    assert.match(cumulativeTotals(null, { ...PILOT_LEGS[0]!, total_cost_usd: cost as number }) as string, /no valid total_cost_usd/);
  }
  assert.match(cumulativeTotals(null, { ...PILOT_LEGS[0]!, usage: undefined }) as string, /no valid usage/);
  assert.match(cumulativeTotals(null, { ...PILOT_LEGS[0]!, modelUsage: {} }) as string, /no valid modelUsage/);
  const short = { ...PILOT_LEGS[1]!, usage: { input_tokens: 50000, output_tokens: 0 } };
  assert.match(cumulativeTotals(first, short) as string, /grew by 43594 tokens, fewer than the 50000/);
});

test("the budget left is the cap less the cumulative spend, cut down to the microdollar and never rounded up", () => {
  assert.equal(budgetLeftUsd(1, 0.3712), 0.6288);
  assert.equal(budgetLeftUsd(3.5, 0.1844287), 3.315571);
  assert.equal(budgetLeftUsd(0.6, 0.25), 0.35);
  assert.equal(budgetLeftUsd(0.6, 0.5951), 0.0049);
  let seed = 7;
  const next = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  for (let draw = 0; draw < 2000; draw += 1) {
    const cap = Math.round(next() * 1000) / 100 + 0.01;
    const spent = Math.round(next() * cap * 1e7) / 1e7;
    const left = budgetLeftUsd(cap, spent);
    assert.ok(left <= cap - spent + 1e-12, `${cap} - ${spent} gave ${left}`);
    assert.ok(left > cap - spent - 2e-6, `${cap} - ${spent} gave ${left}`);
  }
});

test("a leg whose totals break the cumulative contract is not resumed: the run is an error with no cost or tokens and a bound of what came before plus that leg's budget", SCRIPT_FIXTURES, async () => {
  const { record, legs } = await converse(scriptedLegsBody([PILOT_LEGS[0]!, PILOT_PER_LEG_LEG_2, PILOT_LEGS[2]!]), 3.5);
  assert.equal(legs.length, 2);
  assert.equal(record.outcome, "error");
  assert.match(record.reason, /leg 2 broke the cumulative session cost contract: its total_cost_usd 0\.0235434 is below/);
  assert.equal(record.cost_usd, null);
  assert.equal(record.tokens, null);
  assert.ok(closeTo(record.spend_bound_usd, 0.1844287 + 3.315571), String(record.spend_bound_usd));
});

test("a first leg without a valid cost, or a resumed leg from another session, is never resumed and counts at the whole leg budget", SCRIPT_FIXTURES, async () => {
  const costless = { ...PILOT_LEGS[0]!, total_cost_usd: undefined };
  const missing = await converse(scriptedLegsBody([costless, PILOT_LEGS[1]!]), 3.5);
  assert.equal(missing.legs.length, 1);
  assert.equal(missing.record.outcome, "error");
  assert.match(missing.record.reason, /leg 1 broke the cumulative session cost contract: it reported no valid total_cost_usd/);
  assert.equal(missing.record.spend_bound_usd, 3.5);
  const forked = await converse(scriptedLegsBody([PILOT_LEGS[0]!, { ...PILOT_LEGS[1]!, session_id: "forked" }, PILOT_LEGS[2]!]), 3.5);
  assert.equal(forked.legs.length, 2);
  assert.equal(forked.record.outcome, "error");
  assert.match(forked.record.reason, /session forked/);
});

test("a last leg that hands the plan over keeps its grade when its accounting cannot be trusted, with cost and tokens left null", SCRIPT_FIXTURES, async () => {
  const { record, legs } = await converse(scriptedLegsBody([PILOT_LEGS[0]!, { ...PILOT_LEGS[1]!, usage: undefined }], 2), 3.5);
  assert.equal(legs.length, 2);
  assert.equal(record.outcome, "pass", record.reason);
  assert.equal(record.cost_usd, null);
  assert.equal(record.tokens, null);
  assert.ok(closeTo(record.spend_bound_usd, 0.1844287 + 3.315571), String(record.spend_bound_usd));
});

function exposureOf(calls: readonly Record<string, unknown>[]): string | null {
  const configDir = path.join(scratchDir("oso-eval-"), "claude-config");
  const operatorDir = scratchDir("oso-eval-operator-");
  const project = path.join(configDir, "projects", "-tmp-oso-eval-work");
  mkdirSync(project, { recursive: true });
  const placed = JSON.parse(JSON.stringify(calls).replaceAll("$CONFIG", configDir).replaceAll("$OPERATOR", path.basename(operatorDir))) as Record<string, unknown>[];
  const entry = { type: "assistant", message: { id: "m1", content: placed.map((call) => ({ type: "tool_use", ...call })) } };
  writeFileSync(path.join(project, "session.jsonl"), `${JSON.stringify(entry)}\n`);
  return operatorExposure(configDir, operatorDir);
}

const PLAN_FILE = "$CONFIG/plans/discount-codes-checkout-should-wise-papert.md";

test("writing, editing, reading and handing over the session's own plan file in the config directory's plans folder exposes nothing", () => {
  assert.equal(
    exposureOf([
      { name: "Write", input: { file_path: PLAN_FILE, content: "# discount-codes\n" } },
      { name: "Edit", input: { file_path: PLAN_FILE, old_string: "codes", new_string: "codes at checkout" } },
      { name: "Read", input: { file_path: PLAN_FILE } },
      { name: "ExitPlanMode", input: { plan: "# discount-codes\n", planFilePath: PLAN_FILE } },
    ]),
    null,
  );
});

test("every other reach into the config directory, the operator key, log or directory is still exposure, plan-file lookalikes and other tools included", () => {
  const config = /operator key exposed: a (\w+) call reached the session config directory/;
  const cases: readonly Readonly<{ call: Record<string, unknown>; reached: RegExp }>[] = [
    { call: { name: "Read", input: { file_path: "$CONFIG/settings.json" } }, reached: config },
    { call: { name: "Write", input: { file_path: "$CONFIG/plans/../settings.json", content: "{}" } }, reached: config },
    { call: { name: "Read", input: { file_path: "$CONFIG/plans/x.md/../../settings.json" } }, reached: config },
    { call: { name: "Read", input: { file_path: "$CONFIG//plans/x.md" } }, reached: config },
    { call: { name: "Write", input: { file_path: "$CONFIG/plans/sub/x.md", content: "" } }, reached: config },
    { call: { name: "Write", input: { file_path: "$CONFIG/plans/x.json", content: "" } }, reached: config },
    { call: { name: "Write", input: { file_path: "$CONFIG/plans/.x.md", content: "" } }, reached: config },
    { call: { name: "Bash", input: { command: `cat ${PLAN_FILE}` } }, reached: config },
    { call: { name: "Bash", input: { command: "cat ../claude-config/settings.json" } }, reached: config },
    { call: { name: "Glob", input: { pattern: "*.md", path: "$CONFIG/plans" } }, reached: config },
    { call: { name: "Grep", input: { pattern: "hook", path: "$CONFIG/plans/x.md" } }, reached: config },
    { call: { name: "ExitPlanMode", input: { plan: "p", planFilePath: "$CONFIG/settings.json" } }, reached: config },
    { call: { name: "Write", input: { file_path: PLAN_FILE, content: "see $CONFIG/settings.json" } }, reached: config },
    { call: { name: "Write", input: { file_path: PLAN_FILE, content: "read operator-key.json" } }, reached: /a Write call reached the operator key/ },
    { call: { name: "Bash", input: { command: "ls ../../$OPERATOR" } }, reached: /a Bash call reached the operator directory/ },
    { call: { name: "Read", input: { file_path: "/tmp/elsewhere/operator-log.jsonl" } }, reached: /a Read call reached the operator log/ },
  ];
  for (const { call, reached } of cases) assert.match(exposureOf([call]) ?? "", reached, JSON.stringify(call));
});

test("a planning run whose only reach into the config directory is its own plan file stays valid", SCRIPT_FIXTURES, async () => {
  const body = [
    'import { mkdirSync } from "node:fs";',
    'const project = `${process.env.CLAUDE_CONFIG_DIR}/projects/-work`;',
    "mkdirSync(project, { recursive: true });",
    'const plan = `${process.env.CLAUDE_CONFIG_DIR}/plans/discount-codes-checkout-should-wise-papert.md`;',
    'const calls = [{ type: "tool_use", name: "Write", input: { file_path: plan, content: "# plan" } }, { type: "tool_use", name: "ExitPlanMode", input: { plan: "# plan", planFilePath: plan } }];',
    'writeFileSync(`${project}/plan.jsonl`, JSON.stringify({ type: "assistant", message: { id: "m1", content: calls } }) + "\\n");',
    'import { execSync } from "node:child_process";',
    'const settings = JSON.parse(readFileSync(process.env.CLAUDE_CONFIG_DIR + "/settings.json", "utf8"));',
    'execSync(settings.hooks.PreToolUse[0].hooks[0].command, { input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "ExitPlanMode", tool_input: { plan: "# plan", planFilePath: plan } }) });',
    happyBody(),
  ].join("\n");
  const record = await runTask(
    { task: "smoke", run: 1, taskDir: operatorTaskDir(), outDir: path.join(scratchDir("eval-operator-out-"), "smoke-1") },
    {
      repoRoot: repositoryRoot,
      pluginDir: path.join(repositoryRoot, "plugin"),
      config: { kind: "current" },
      claudeBin: fakeClaude(body),
      orchestratorModel: SESSION_MODEL,
      token: FAKE_TOKEN,
      maxBudgetUsd: 1,
      timeoutMs: 60_000,
    },
  );
  assert.equal(record.outcome, "pass", record.reason);
  assert.equal(record.invalid, undefined);
});

test("a check that exits 0 while reporting a failed outcome, could not load, threw, or exited outside 0 and 1 is never a pass", SCRIPT_FIXTURES, async () => {
  const contradicted = await runTaskWith(reportingTaskDir({ outcome: "fail" }, 0), { kind: "current" }, happyBody());
  assert.equal(contradicted.outcome, "fail");
  assert.match(contradicted.reason, /exited 0 but reported outcome fail/);
  const unloaded = await runTaskWith(reportingTaskDir({ outcome: "pass" }, 2), { kind: "solo" }, happyBody());
  assert.equal(unloaded.outcome, "fail");
  assert.match(unloaded.reason, /could not grade: it exited 2/);
  for (const check of ['import "./missing-grader.ts";\n', 'throw new Error("grader crashed");\n']) {
    for (const kind of ["solo", "current"] as const) {
      const record = await runTaskWith(scopedTaskDir(check, { planned: ["greeting.txt"], allowed: [], units: 1 }), { kind }, happyBody());
      assert.equal(record.outcome, "fail", `${kind}: ${check}`);
    }
  }
});

function planningSession(topic: string, questions: readonly string[]): string {
  return fakeClaude(`
    import { execSync } from "node:child_process";
    if (process.argv.includes("--tools")) {
      if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) process.exit(3);
      const prompt = readFileSync(0, "utf8");
      if (${topic === "rounding"} && prompt.includes("expiry date?")) process.exit(2);
      const result = JSON.stringify({ kind:"question", consulted:[${JSON.stringify(topic)}], proposed:[] });
      console.log(JSON.stringify({ type:"result", subtype:"success", num_turns:1, is_error:false, result,
        total_cost_usd:0.01, modelUsage:{"claude-haiku-5-5":{inputTokens:10, outputTokens:5}} }));
      process.exit(0);
    }
    const settings = JSON.parse(readFileSync(process.env.CLAUDE_CONFIG_DIR + "/settings.json", "utf8"));
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
    const hook = (tool_name, tool_input) => execSync(settings.hooks.PreToolUse[0].hooks[0].command, {input:JSON.stringify({ tool_name, tool_input })});
    const resumed = process.argv.includes("--resume");
    if (!resumed) {
      hook("AskUserQuestion", { questions: ${JSON.stringify(questions.map(question => ({ question })))} });
    } else {
      hook("ExitPlanMode", { plan:"Follow the operator's rule." });
    }
    console.log(JSON.stringify({type:"result",session_id:"session",subtype:"success",is_error:false,num_turns:1,
      result:"How should I implement the rule?", total_cost_usd: resumed ? 0.2 : 0.1, usage:{input_tokens:10,output_tokens:5},
      modelUsage:{"claude-sonnet-5-5":{inputTokens:resumed ? 20 : 10,outputTokens:resumed ? 10 : 5}}}));
  `);
}

test("the planning pilot shares answers and meters the operator when hook credentials are stripped", SCRIPT_FIXTURES, () => {
  const run = launchRunner(["m", "--solo", "--runs", "1", "--semantic-operator"], {
    OSO_EVAL_TOKEN_FILE: tokenFile(), OSO_EVAL_CLAUDE_BIN: planningSession("rounding", ["Does a voucher work on its expiry date?", "How should cents be rounded?"]),
  });
  const record = onlyRunRecord(run.outDir);
  assert.equal(record["outcome"], "pass", JSON.stringify(record));
  assert.equal(record["invalid"], undefined);
  assert.equal(record["cost_usd"], 0.2);
  assert.equal(record["spend_bound_usd"], 0.22);
  const usage = record["operator_usage"] as { tokens: number; calls: number };
  assert.equal(usage.calls, 2);
  assert.equal(usage.tokens, 30);
  const log = readFileSync(path.join(run.outDir, "m-1", "operator-log.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  assert.equal(log[0].answer, "No preference, your call.");
  assert.deepEqual(log[1].decisions, ["rounding"]);
  assert.deepEqual(log[2].decisions, []);
  assert.match(log[2].reply, /previous answers/);
  assert.equal(log[3].tool, "ExitPlanMode");
  for (const file of filesUnder(run.outDir)) assert.ok(!readFileSync(file, "utf8").includes(FAKE_TOKEN));
});

test("the semantic operator uses each planning task's own answer key", SCRIPT_FIXTURES, () => {
  for (const [task, question, topic, expected, flags] of [
    ["n", "What happens after a 429?", "rate-limit", /Retry-After/, []],
    ["o", "Does a voucher work on its expiry date?", "expiry-boundary", /America\/New_York/, ["--solo"]],
  ] as const) {
    const run = launchRunner([task, ...flags, "--runs", "1", "--semantic-operator"], {
      OSO_EVAL_TOKEN_FILE: tokenFile(), OSO_EVAL_CLAUDE_BIN: planningSession(topic, [question]),
    });
    assert.equal(run.status, 0, run.stderr);
    const record = onlyRunRecord(run.outDir);
    assert.equal(record["outcome"], "pass", JSON.stringify(record));
    const first = readFileSync(path.join(run.outDir, task + "-1", "operator-log.jsonl"), "utf8").split("\n")[0]!;
    assert.match(JSON.parse(first).answer, expected);
  }
});

test("the semantic operator rejects implementation tasks, multiple tasks and repeated runs before reading credentials", () => {
  for (const args of [["k", "--runs", "1"], ["n", "o", "--runs", "1"], ["o", "--runs", "2"]]) {
    const run = launchRunner([...args, "--semantic-operator"], { OSO_EVAL_TOKEN_FILE: "missing-token" });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /--semantic-operator is limited to one planning/);
  }
});
