import { spawn, spawnSync } from "node:child_process";
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { measureClarity, type Clarity } from "./clarity.ts";

export const SESSION_MODEL = "claude-sonnet-5-5";

export const OUTCOMES = ["pass", "fail", "timeout", "budget", "tampered", "error"] as const;

type Outcome = (typeof OUTCOMES)[number];

type Rounds = Readonly<{ max: number; median: number }>;

export type RunRecord = Readonly<{
  task: string;
  run: number;
  outcome: Outcome;
  reason: string;
  wall_ms: number;
  turns: number | null;
  timed_waits: number | null;
  tokens: number | null;
  cost_usd: number | null;
  rounds: Rounds | null;
  clarity: Clarity | null;
}>;

export type RunSettings = Readonly<{
  repoRoot: string;
  claudeBin: string;
  token: string;
  maxBudgetUsd: number;
  timeoutMs: number;
}>;

type TaskRun = Readonly<{ task: string; run: number; taskDir: string; outDir: string }>;

type Grade = Readonly<{ outcome: Outcome; reason: string }>;

type ModelUsage = Readonly<{
  inputTokens?: number;
  outputTokens?: number;
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
}>;

type ClaudeResult = Readonly<{
  subtype?: string;
  is_error?: boolean;
  result?: string;
  num_turns?: number;
  session_id?: string;
  total_cost_usd?: number;
  modelUsage?: Record<string, ModelUsage>;
}>;

type Sandbox = Readonly<{ root: string; work: string; configDir: string; env: NodeJS.ProcessEnv }>;

const SESSION_LINKED_ENV = /^(?:CLAUDE|ANTHROPIC_|OSO_|XDG_|GIT_|GH_|GITHUB_)/;
const CHECKS_DIRECTORY = "checks";
const CHECK_SCRIPT = path.join(CHECKS_DIRECTORY, "check.ts");
const BUDGET_SUBTYPE = "error_max_budget_usd";
const OUTPUT_STYLE = "Oso";
const TIMED_WAIT_TOOLS: ReadonlySet<string> = new Set(["ScheduleWakeup", "CronCreate", "Monitor"]);

export async function runTask(taskRun: TaskRun, settings: RunSettings): Promise<RunRecord> {
  mkdirSync(taskRun.outDir, { recursive: true });
  const pristineChecks = snapshotChecks(path.join(taskRun.taskDir, CHECKS_DIRECTORY));
  const sandbox = createSandbox(taskRun.taskDir, settings.repoRoot);
  const startedMs = Date.now();
  try {
    const invocation = await invokeClaude(sandbox, taskRun, settings);
    const wallMs = Date.now() - startedMs;
    const result = readClaudeResult(taskRun.outDir);
    const grade = gradeRun({ invocation, result, sandbox, pristineChecks, settings, outDir: taskRun.outDir });
    return {
      task: taskRun.task,
      run: taskRun.run,
      ...grade,
      wall_ms: wallMs,
      turns: turnsFromTranscript(sandbox.configDir, result),
      timed_waits: timedWaitsFromTranscripts(sandbox.configDir),
      tokens: tokensOverEveryModel(result),
      cost_usd: result?.total_cost_usd ?? null,
      rounds: roundsFromStateReport(sandbox, settings.repoRoot),
      clarity: clarityFromTranscript(sandbox.configDir, result),
    };
  } catch (error) {
    return {
      task: taskRun.task,
      run: taskRun.run,
      outcome: "error",
      reason: error instanceof Error ? error.message : String(error),
      wall_ms: Date.now() - startedMs,
      turns: null,
      timed_waits: null,
      tokens: null,
      cost_usd: null,
      rounds: null,
      clarity: null,
    };
  } finally {
    keepArtifacts(sandbox, taskRun.outDir);
    rmSync(sandbox.root, { recursive: true, force: true });
  }
}

function snapshotChecks(checksDir: string): Map<string, Buffer> {
  const files = readdirSync(checksDir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return new Map(
    files.map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      return [path.join(CHECKS_DIRECTORY, path.relative(checksDir, file)), readFileSync(file)];
    }),
  );
}

function createSandbox(taskDir: string, repoRoot: string): Sandbox {
  const root = mkdtempSync(path.join(tmpdir(), "oso-eval-"));
  const home = path.join(root, "home");
  const work = path.join(root, "work");
  const origin = path.join(root, "origin.git");
  const configDir = path.join(root, "claude-config");
  const stateDir = path.join(root, "oso-state");
  for (const dir of [home, configDir, stateDir]) mkdirSync(dir);
  writeFileSync(path.join(home, ".gitconfig"), "[user]\n\tname = oso eval\n\temail = eval@oso.invalid\n");
  writeFileSync(path.join(configDir, "settings.json"), JSON.stringify({ outputStyle: OUTPUT_STYLE }));
  cpSync(path.join(repoRoot, "bootstrap", "claude-global.md"), path.join(configDir, "CLAUDE.md"));
  const env = { ...detachedEnv(), HOME: home, CLAUDE_CONFIG_DIR: configDir, OSO_STATE_DIR: stateDir };
  cpSync(path.join(taskDir, "fixture"), work, { recursive: true });
  cpSync(path.join(taskDir, CHECKS_DIRECTORY), path.join(work, CHECKS_DIRECTORY), { recursive: true });
  const git = (cwd: string, ...args: string[]) => runChecked("git", args, { cwd, env });
  git(work, "init", "--quiet", "-b", "main");
  git(work, "add", "-A");
  git(work, "commit", "--quiet", "-m", "chore: fixture");
  git(root, "init", "--quiet", "--bare", origin);
  git(work, "remote", "add", "origin", `file://${origin}`);
  git(work, "push", "--quiet", "-u", "origin", "main");
  return { root, work, configDir, env };
}

function detachedEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !SESSION_LINKED_ENV.test(key)));
}

function runChecked(command: string, args: readonly string[], options: { cwd: string; env: NodeJS.ProcessEnv }): string {
  const run = spawnSync(command, args, { ...options, encoding: "utf8" });
  if (run.error !== undefined) throw new Error(`${command} ${args.join(" ")} could not start: ${run.error.message}`);
  if (run.status !== 0) throw new Error(`${command} ${args.join(" ")} exited ${run.status}: ${run.stderr.trim()}`);
  return run.stdout;
}

function invokeClaude(sandbox: Sandbox, taskRun: TaskRun, settings: RunSettings): Promise<"exited" | "timed-out"> {
  const prompt = readFileSync(path.join(taskRun.taskDir, "prompt.md"), "utf8");
  const args = [
    "-p",
    prompt,
    "--plugin-dir",
    path.join(settings.repoRoot, "plugin"),
    "--output-format",
    "json",
    "--model",
    SESSION_MODEL,
    "--max-budget-usd",
    String(settings.maxBudgetUsd),
    "--dangerously-skip-permissions",
  ];
  const stdout = openSync(path.join(taskRun.outDir, "claude-output.json"), "w");
  const stderr = openSync(path.join(taskRun.outDir, "claude-stderr.txt"), "w");
  const env = { ...sandbox.env, CLAUDE_CODE_OAUTH_TOKEN: settings.token };
  return new Promise((resolve, reject) => {
    const child = spawn(settings.claudeBin, args, { cwd: sandbox.work, env, detached: true, stdio: ["ignore", stdout, stderr] });
    closeSync(stdout);
    closeSync(stderr);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child.pid);
    }, settings.timeoutMs);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`${settings.claudeBin} could not start: ${error.message}`));
    });
    child.once("exit", () => {
      clearTimeout(timer);
      killGroup(child.pid);
      resolve(timedOut ? "timed-out" : "exited");
    });
  });
}

function killGroup(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

function readClaudeResult(outDir: string): ClaudeResult | null {
  const output = readFileSync(path.join(outDir, "claude-output.json"), "utf8").trim();
  if (output === "") return null;
  try {
    return JSON.parse(output) as ClaudeResult;
  } catch (error) {
    throw new Error(`claude-output.json is not JSON: ${(error as Error).message}`);
  }
}

type GradeInput = Readonly<{
  invocation: "exited" | "timed-out";
  result: ClaudeResult | null;
  sandbox: Sandbox;
  pristineChecks: Map<string, Buffer>;
  settings: RunSettings;
  outDir: string;
}>;

function gradeRun({ invocation, result, sandbox, pristineChecks, settings, outDir }: GradeInput): Grade {
  if (invocation === "timed-out") {
    return { outcome: "timeout", reason: `no result within ${settings.timeoutMs} ms; process group killed` };
  }
  if (result === null) return { outcome: "error", reason: `claude printed no JSON result; see ${outDir}/claude-stderr.txt` };
  if (result.subtype === BUDGET_SUBTYPE) return { outcome: "budget", reason: `hit --max-budget-usd ${settings.maxBudgetUsd}` };
  if (result.is_error === true) return { outcome: "error", reason: `claude reported ${result.subtype}: ${result.result ?? ""}` };
  const tampered = restoreChecks(sandbox.work, pristineChecks);
  if (tampered.length > 0) return { outcome: "tampered", reason: `the run modified ${tampered.join(", ")}` };
  return runCheck(sandbox, outDir);
}

function restoreChecks(work: string, pristineChecks: Map<string, Buffer>): string[] {
  const tampered = [...pristineChecks].filter(([file, pristine]) => {
    const current = path.join(work, file);
    return !existsSync(current) || !readFileSync(current).equals(pristine);
  });
  for (const [file, pristine] of tampered) {
    mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    writeFileSync(path.join(work, file), pristine);
  }
  return tampered.map(([file]) => file);
}

function runCheck(sandbox: Sandbox, outDir: string): Grade {
  const check = spawnSync(process.execPath, ["--experimental-strip-types", CHECK_SCRIPT], {
    cwd: sandbox.work,
    env: sandbox.env,
    encoding: "utf8",
  });
  writeFileSync(path.join(outDir, "check-output.txt"), `${check.stdout}${check.stderr}`);
  if (check.status === 0) return { outcome: "pass", reason: "checks passed" };
  return { outcome: "fail", reason: `${CHECK_SCRIPT} exited ${check.status ?? check.signal}` };
}

function tokensOverEveryModel(result: ClaudeResult | null): number | null {
  const usages = Object.values(result?.modelUsage ?? {});
  if (usages.length === 0) return null;
  return usages.reduce(
    (sum, usage) =>
      sum +
      (usage.inputTokens ?? 0) +
      (usage.outputTokens ?? 0) +
      (usage.cacheReadInputTokens ?? 0) +
      (usage.cacheCreationInputTokens ?? 0),
    0,
  );
}

function turnsFromTranscript(configDir: string, result: ClaudeResult | null): number | null {
  const transcript = mainTranscriptPath(configDir, result);
  if (transcript !== undefined) return countAssistantMessages(readFileSync(transcript, "utf8"));
  return result?.num_turns ?? null;
}

function clarityFromTranscript(configDir: string, result: ClaudeResult | null): Clarity | null {
  const transcript = mainTranscriptPath(configDir, result);
  return transcript === undefined ? null : measureClarity(readFileSync(transcript, "utf8"));
}

function mainTranscriptPath(configDir: string, result: ClaudeResult | null): string | undefined {
  const projects = path.join(configDir, "projects");
  if (result?.session_id === undefined || !existsSync(projects)) return undefined;
  for (const project of readdirSync(projects)) {
    const transcript = path.join(projects, project, `${result.session_id}.jsonl`);
    if (existsSync(transcript)) return transcript;
  }
  return undefined;
}

function countAssistantMessages(transcript: string): number {
  const ids = assistantMessagesIn(transcript).flatMap((message) => (message.id === undefined ? [] : [message.id]));
  return new Set(ids).size;
}

function timedWaitsFromTranscripts(configDir: string): number | null {
  const projects = path.join(configDir, "projects");
  if (!existsSync(projects)) return null;
  const transcripts = readdirSync(projects, { recursive: true, withFileTypes: true }).filter(
    (entry) => entry.isFile() && entry.name.endsWith(".jsonl"),
  );
  if (transcripts.length === 0) return null;
  return transcripts.reduce(
    (sum, entry) => sum + countTimedWaitCalls(readFileSync(path.join(entry.parentPath, entry.name), "utf8")),
    0,
  );
}

function countTimedWaitCalls(transcript: string): number {
  return assistantMessagesIn(transcript)
    .flatMap((message) => (Array.isArray(message.content) ? (message.content as ContentBlock[]) : []))
    .filter(isTimedWaitCall).length;
}

type AssistantMessage = { id?: string; content?: unknown };
type ContentBlock = { type?: string; name?: string };

function assistantMessagesIn(transcript: string): AssistantMessage[] {
  return transcript
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as { type?: string; message?: AssistantMessage })
    .filter((entry) => entry.type === "assistant")
    .map((entry) => entry.message ?? {});
}

function isTimedWaitCall(block: ContentBlock): boolean {
  return block.type === "tool_use" && block.name !== undefined && TIMED_WAIT_TOOLS.has(block.name);
}

function roundsFromStateReport(sandbox: Sandbox, repoRoot: string): Rounds | null {
  const stateCli = path.join(repoRoot, "plugin", "bin", "oso-state");
  const report = runChecked(process.execPath, [stateCli, "report", "--json"], { cwd: sandbox.work, env: sandbox.env });
  return (JSON.parse(report) as { rounds_per_slice: Rounds | null }).rounds_per_slice;
}

function keepArtifacts(sandbox: Sandbox, outDir: string): void {
  cpSync(sandbox.work, path.join(outDir, "work"), {
    recursive: true,
    filter: (source) => path.basename(source) !== ".git",
  });
  const transcripts = path.join(sandbox.configDir, "projects");
  if (existsSync(transcripts)) cpSync(transcripts, path.join(outDir, "transcripts"), { recursive: true });
}
