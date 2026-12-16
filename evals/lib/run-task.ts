import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setProfile } from "../../core/src/install/profile.ts";
import { stateFileFor, wavesFileFor } from "../../core/src/state/store.ts";
import type { Escapes, ModelVerdicts, RouteRow } from "../../core/src/verdict/report.ts";
import { readVerdicts, verdictsFileFor } from "../../core/src/verdict/record.ts";
import { type KnobName, type WaveRecord, readWaveLog } from "../../core/src/verdict/wave.ts";
import { measureClarity, type Clarity } from "./clarity.ts";
import { readInterrupt, triggeredSession, type Interrupt } from "./interrupt.ts";
import { OPERATOR_KEY_FILE, OPERATOR_LOG_FILE, OPERATOR_TOOLS, type OperatorKey, PERMISSION_PROMPT_TOOL, planHandedOver, readOperatorKey, replyToTurnEnd } from "./operator.ts";
import { PLANNING_GRADER, PLANNING_GRADER_ENV } from "./planning-grade.ts";
import { gradeScopeInRepo, readScopeSpec, type ScopeResult } from "./scope.ts";
import { CHECKS_DIRECTORY, checksWrittenByRun, commitFixture, GIT_CONFIG, installChecks, OUTPUT_FILE, RESULT_TEXT_FILE, runChecked } from "./workspace.ts";
import { assistantEntriesIn, blocksOf, type ContentBlock, usageTokens, usageTokensByModel } from "./transcript.ts";

export const SESSION_MODEL = "claude-sonnet-5-5";

export const OUTCOMES = ["pass", "fail", "timeout", "budget", "tampered", "error"] as const;

type Outcome = (typeof OUTCOMES)[number];

type AgentTokens = Readonly<{ main: number; subagents: number }>;

type Rounds = Readonly<{ max: number; median: number }>;

export class EvalSetupError extends Error {}

type Knobs = Readonly<Record<string, string>>;

export type RunConfig =
  | Readonly<{ kind: "current"; knobs?: Knobs }>
  | Readonly<{ kind: "variant"; variant: string; knobs?: Knobs }>
  | Readonly<{ kind: "solo"; variant?: string }>;

export type CaughtInFlight = Readonly<{
  integration_gate_reds: number;
  verifier_fails_by_role: Readonly<Record<string, number>>;
}>;

export type CheckParts = Readonly<{ outcome: string | null; process: string | null }>;

type CommonOutcome = "pass" | "fail";

export type CriterionState = "pass" | "fail" | "absent";

export type Criteria = Readonly<Record<string, CriterionState>>;

type CheckReport = Readonly<{
  criteria?: unknown;
  planning?: unknown;
  defects?: Readonly<Record<string, string>>;
  outcome?: string;
  process?: string;
}>;

export type OsoState = Readonly<{
  first_fail_slices: number | null;
  escapes: Escapes | null;
  verdicts_by_model: readonly ModelVerdicts[] | null;
}>;

const KNOBS_NOT_APPLIED = "knobs not applied";

const OPERATOR_EXPOSED = "operator key exposed";

export type RunRecord = Readonly<{
  task: string;
  run: number;
  outcome: Outcome;
  reason: string;
  wall_ms: number;
  turns: number | null;
  timed_waits: number | null;
  tokens: number | null;
  agent_tokens: AgentTokens | null;
  tokens_by_model: Readonly<Record<string, number>> | null;
  cost_usd: number | null;
  spend_bound_usd: number | null;
  rounds: Rounds | null;
  clarity: Clarity | null;
  config: RunConfig;
  state: OsoState | null;
  applier_launches: number | null;
  defects: Readonly<Record<string, string>> | null;
  check_parts: CheckParts | null;
  common_outcome: CommonOutcome | null;
  planning: unknown;
  criteria: Criteria | null;
  scope: ScopeResult | null;
  caught_in_flight: CaughtInFlight | null;
  knobs_applied?: boolean;
  invalid?: string;
}>;

export type RunSettings = Readonly<{
  repoRoot: string;
  pluginDir: string;
  config: RunConfig;
  claudeBin: string;
  orchestratorModel: string;
  token: string;
  maxBudgetUsd: number;
  timeoutMs: number;
  promptAppendix?: string;
}>;

type TaskRun = Readonly<{ task: string; run: number; taskDir: string; outDir: string }>;

type Grade = Readonly<{ outcome: Outcome; reason: string }>;

type Graded = Grade & Readonly<{ report: CheckReport | null }>;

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

type Interrupted = Readonly<{ sessionId: string; tokens: number }>;

type LegsUsage = Readonly<{ costUsd: number; tokens: number }>;

type Session = Readonly<{ ending: "exited" | "timed-out"; interrupted: Interrupted | null; earlierLegs: LegsUsage; budgetSpent: boolean; unreportedLegs: number }>;

type Leg = Readonly<{ args: readonly string[]; interruptAfter: string | undefined }>;

type LegEnding = Readonly<{ ending: "exited" | "timed-out"; triggeredSession: string | undefined }>;

type Transcripts = Readonly<{ main: readonly string[]; subagents: readonly string[] }>;

type StateReport = Readonly<{
  rounds_per_slice?: Rounds | null;
  first_fail_slices?: number;
  escapes?: Escapes;
  verdicts_by_model?: readonly ModelVerdicts[];
  launches_by_route?: readonly RouteRow[];
}>;

type Operator = Readonly<{ key: OperatorKey; dir: string; logFile: string; flags: readonly string[] }>;

type Sandbox = Readonly<{ root: string; work: string; configDir: string; env: NodeJS.ProcessEnv; operator: Operator | null }>;

const SESSION_LINKED_ENV = /^(?:CLAUDE|ANTHROPIC_|OSO_|XDG_|GIT_|GH_|GITHUB_)/;
const CHECK_SCRIPT = path.join(CHECKS_DIRECTORY, "check.ts");
const BUDGET_SUBTYPE = "error_max_budget_usd";
const SUCCESS_SUBTYPE = "success";
const MIN_LEG_BUDGET_USD = 0.01;
const OUTPUT_STYLE = "Oso";
const INTERRUPT_POLL_MS = 250;
const INTERRUPTED_OUTPUT_FILE = "claude-output-interrupted.json";
const MAX_OPERATOR_LEGS = 8;
const NO_EARLIER_LEGS: LegsUsage = { costUsd: 0, tokens: 0 };
const TIMED_WAIT_TOOLS: ReadonlySet<string> = new Set(["ScheduleWakeup", "CronCreate", "Monitor"]);

export async function runTask(taskRun: TaskRun, settings: RunSettings): Promise<RunRecord> {
  mkdirSync(taskRun.outDir, { recursive: true });
  const sandbox = createSandbox(taskRun.taskDir, settings);
  const startedMs = Date.now();
  try {
    const knobs = settings.config.kind === "solo" ? undefined : settings.config.knobs;
    if (knobs !== undefined) seedKnobProfile(sandbox, knobs);
    const session = await runSession(sandbox, taskRun, settings);
    const wallMs = Date.now() - startedMs;
    const result = readClaudeResult(taskRun.outDir);
    const scopeSpec = readScopeSpec(taskRun.taskDir);
    const scope = scopeSpec === null ? null : gradeScopeInRepo(sandbox.work, scopeSpec);
    const { report, ...grade } = gradeRun({ invocation: session.ending, budgetSpent: session.budgetSpent, result, sandbox, taskDir: taskRun.taskDir, settings, outDir: taskRun.outDir });
    const transcripts = sessionTranscripts(sandbox.configDir, [session.interrupted?.sessionId, result?.session_id]);
    const exposure = sandbox.operator === null ? null : operatorExposure(sandbox.configDir, [
      { needle: OPERATOR_KEY_FILE, label: "the operator key" },
      { needle: OPERATOR_LOG_FILE, label: "the operator log" },
      { needle: sandbox.operator.dir, label: "the operator directory" },
      { needle: sandbox.configDir, label: "the session config directory" },
    ]);
    const stateReport = settings.config.kind === "solo" ? null : readStateReport(sandbox, settings.pluginDir);
    return {
      task: taskRun.task,
      run: taskRun.run,
      ...grade,
      wall_ms: wallMs,
      turns: turnsFromTranscripts(transcripts, result),
      timed_waits: timedWaitsFromTranscripts(sandbox.configDir),
      tokens: plusEarlierLegs(tokensOverEveryModel(result, session.interrupted), session.earlierLegs.tokens),
      agent_tokens: agentTokensOf(transcripts),
      tokens_by_model: tokensByModelOf(transcripts, result),
      cost_usd: plusEarlierLegs(result?.total_cost_usd ?? null, session.earlierLegs.costUsd),
      spend_bound_usd: spendBound(plusEarlierLegs(result?.total_cost_usd ?? null, session.earlierLegs.costUsd), session.unreportedLegs, settings.maxBudgetUsd),
      rounds: stateReport?.rounds_per_slice ?? null,
      clarity: clarityFromTranscripts(transcripts),
      config: settings.config,
      state: stateReport === null ? null : osoStateOf(stateReport),
      applier_launches: stateReport === null ? null : applierLaunchesOf(stateReport),
      defects: report?.defects ?? null,
      check_parts: checkPartsOf(report),
      common_outcome: commonOutcomeOf(grade.outcome, report),
      planning: report?.planning ?? null,
      criteria: criteriaOf(report),
      scope: grade.outcome === "pass" || grade.outcome === "fail" ? scope : null,
      caught_in_flight: settings.config.kind === "solo" ? null : caughtInFlight(sandbox),
      ...withInvalid(knobs === undefined ? {} : knobProof(sandbox, knobs), exposure),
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
      agent_tokens: null,
      tokens_by_model: null,
      cost_usd: null,
      spend_bound_usd: null,
      rounds: null,
      clarity: null,
      config: settings.config,
      state: null,
      applier_launches: null,
      defects: null,
      check_parts: null,
      common_outcome: null,
      planning: null,
      criteria: null,
      scope: null,
      caught_in_flight: null,
    };
  } finally {
    keepArtifacts(sandbox, taskRun.outDir);
    rmSync(sandbox.root, { recursive: true, force: true });
    if (sandbox.operator !== null) rmSync(sandbox.operator.dir, { recursive: true, force: true });
  }
}

function createSandbox(taskDir: string, { repoRoot, config }: RunSettings): Sandbox {
  const root = mkdtempSync(path.join(tmpdir(), "oso-eval-"));
  const home = path.join(root, "home");
  const work = path.join(root, "work");
  const origin = path.join(root, "origin.git");
  const configDir = path.join(root, "claude-config");
  const stateDir = path.join(root, "oso-state");
  for (const dir of [home, configDir, stateDir]) mkdirSync(dir);
  writeFileSync(path.join(home, ".gitconfig"), GIT_CONFIG);
  const solo = config.kind === "solo";
  const operator = installOperator(taskDir, repoRoot);
  writeFileSync(path.join(configDir, "settings.json"), JSON.stringify({ ...(solo ? {} : { outputStyle: OUTPUT_STYLE }), ...operator?.settings }));
  if (!solo) cpSync(path.join(repoRoot, "bootstrap", "claude-global.md"), path.join(configDir, "CLAUDE.md"));
  const env = { ...detachedEnv(), HOME: home, CLAUDE_CONFIG_DIR: configDir, OSO_STATE_DIR: stateDir };
  commitFixture(taskDir, work, env);
  const git = (cwd: string, ...args: string[]) => runChecked("git", args, { cwd, env });
  git(root, "init", "--quiet", "--bare", origin);
  git(work, "remote", "add", "origin", `file://${origin}`);
  git(work, "push", "--quiet", "-u", "origin", "main");
  return { root, work, configDir, env, operator: operator === null ? null : { key: operator.key, dir: operator.dir, logFile: operator.logFile, flags: operator.flags } };
}

function installOperator(taskDir: string, repoRoot: string): (Operator & Readonly<{ settings: object }>) | null {
  const key = readOperatorKey(taskDir);
  if (key === null) return null;
  const dir = mkdtempSync(path.join(tmpdir(), "oso-eval-operator-"));
  const logFile = path.join(dir, OPERATOR_LOG_FILE);
  const keyFile = path.join(dir, OPERATOR_KEY_FILE);
  const mcpConfig = path.join(dir, "operator-mcp.json");
  const entry = path.join(repoRoot, "evals", "operator.ts");
  writeFileSync(keyFile, JSON.stringify(key));
  writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { operator: { command: process.execPath, args: ["--experimental-strip-types", entry, "permission-host"] } } }));
  const hook = [process.execPath, "--experimental-strip-types", entry, "hook", keyFile, logFile].map((part) => JSON.stringify(part)).join(" ");
  return {
    key,
    dir,
    logFile,
    settings: { hooks: { PreToolUse: [{ matcher: OPERATOR_TOOLS, hooks: [{ type: "command", command: hook }] }] } },
    flags: ["--permission-mode", "plan", "--mcp-config", mcpConfig, "--permission-prompt-tool", PERMISSION_PROMPT_TOOL],
  };
}

function detachedEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !SESSION_LINKED_ENV.test(key)));
}

async function runSession(sandbox: Sandbox, taskRun: TaskRun, settings: RunSettings): Promise<Session> {
  const prompt = readFileSync(path.join(taskRun.taskDir, promptFileOf(settings.config)), "utf8") + (settings.promptAppendix ?? "");
  const interrupt = readInterrupt(taskRun.taskDir);
  const first = await invokeClaude(sandbox, taskRun, settings, { args: ["-p", prompt, ...sessionFlags(settings, sandbox, settings.maxBudgetUsd)], interruptAfter: interrupt?.afterToolUse });
  if (sandbox.operator !== null) return converseWithOperator(sandbox, taskRun, settings, sandbox.operator, first.ending);
  if (first.triggeredSession === undefined || interrupt === null) return { ending: first.ending, interrupted: null, earlierLegs: NO_EARLIER_LEGS, budgetSpent: false, unreportedLegs: 0 };
  renameSync(path.join(taskRun.outDir, OUTPUT_FILE), path.join(taskRun.outDir, INTERRUPTED_OUTPUT_FILE));
  const interrupted = { sessionId: first.triggeredSession, tokens: interruptedTokens(sandbox.configDir, first.triggeredSession) };
  const resumed = await invokeClaude(sandbox, taskRun, settings, resumeLeg(interrupt, interrupted.sessionId, settings, sandbox));
  return { ending: resumed.ending, interrupted, earlierLegs: NO_EARLIER_LEGS, budgetSpent: false, unreportedLegs: 1 };
}

async function converseWithOperator(sandbox: Sandbox, taskRun: TaskRun, settings: RunSettings, operator: Operator, firstEnding: LegEnding["ending"]): Promise<Session> {
  let ending = firstEnding;
  let budgetSpent = false;
  const earlier: ClaudeResult[] = [];
  for (let leg = 1; leg < MAX_OPERATOR_LEGS && ending === "exited" && !planHandedOver(operator.logFile); leg += 1) {
    const result = readClaudeResult(taskRun.outDir);
    if (result?.session_id === undefined || endedInError(result)) break;
    const remainingUsd = (Math.round(settings.maxBudgetUsd * 100) - Math.round(usageOfLegs([...earlier, result]).costUsd * 100)) / 100;
    if (remainingUsd < MIN_LEG_BUDGET_USD) {
      budgetSpent = true;
      break;
    }
    const exchange = replyToTurnEnd(operator.key, result.result ?? "");
    appendFileSync(operator.logFile, `${JSON.stringify(exchange)}\n`);
    renameSync(path.join(taskRun.outDir, OUTPUT_FILE), path.join(taskRun.outDir, `claude-output-leg-${leg}.json`));
    earlier.push(result);
    ({ ending } = await invokeClaude(sandbox, taskRun, settings, { args: ["-p", exchange.reply, "--resume", result.session_id, ...sessionFlags(settings, sandbox, remainingUsd)], interruptAfter: undefined }));
  }
  return { ending, interrupted: null, earlierLegs: usageOfLegs(earlier), budgetSpent, unreportedLegs: 0 };
}

function endedInError(result: ClaudeResult): boolean {
  return result.is_error === true || (result.subtype !== undefined && result.subtype !== SUCCESS_SUBTYPE);
}

function spendBound(costUsd: number | null, unreportedLegs: number, capUsd: number): number {
  return (costUsd ?? capUsd) + unreportedLegs * capUsd;
}

function usageOfLegs(results: readonly ClaudeResult[]): LegsUsage {
  return {
    costUsd: results.reduce((sum, result) => sum + (result.total_cost_usd ?? 0), 0),
    tokens: results.reduce((sum, result) => sum + (tokensOverEveryModel(result, null) ?? 0), 0),
  };
}

function plusEarlierLegs(lastLeg: number | null, earlierLegs: number): number | null {
  return lastLeg === null ? null : lastLeg + earlierLegs;
}

export function promptFileOf(config: RunConfig): string {
  return config.kind === "solo" ? "prompt.solo.md" : "prompt.md";
}

function resumeLeg(interrupt: Interrupt, sessionId: string, settings: RunSettings, sandbox: Sandbox): Leg {
  return { args: ["-p", interrupt.resumePrompt, "--resume", sessionId, ...sessionFlags(settings, sandbox, settings.maxBudgetUsd)], interruptAfter: undefined };
}

function sessionFlags(settings: RunSettings, sandbox: Sandbox, budgetUsd: number): string[] {
  return [
    ...(settings.config.kind === "solo" ? [] : ["--plugin-dir", settings.pluginDir]),
    "--output-format",
    "json",
    "--model",
    settings.orchestratorModel,
    "--max-budget-usd",
    String(budgetUsd),
    ...(sandbox.operator === null ? ["--dangerously-skip-permissions"] : sandbox.operator.flags),
  ];
}

function invokeClaude(sandbox: Sandbox, taskRun: TaskRun, settings: RunSettings, leg: Leg): Promise<LegEnding> {
  const stdout = openSync(path.join(taskRun.outDir, OUTPUT_FILE), "w");
  const stderr = openSync(path.join(taskRun.outDir, "claude-stderr.txt"), "a");
  const env = { ...sandbox.env, CLAUDE_CODE_OAUTH_TOKEN: settings.token };
  return new Promise((resolve, reject) => {
    const child = spawn(settings.claudeBin, [...leg.args], { cwd: sandbox.work, env, detached: true, stdio: ["ignore", stdout, stderr] });
    closeSync(stdout);
    closeSync(stderr);
    let timedOut = false;
    let triggered: string | undefined;
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child.pid);
    }, settings.timeoutMs);
    const poller =
      leg.interruptAfter === undefined
        ? undefined
        : setInterval(() => {
            triggered = triggeredSession(sandbox.configDir, leg.interruptAfter!);
            if (triggered !== undefined) killGroup(child.pid);
          }, INTERRUPT_POLL_MS);
    const stopWatching = () => {
      clearTimeout(timer);
      clearInterval(poller);
    };
    child.once("error", (error) => {
      stopWatching();
      reject(new Error(`${settings.claudeBin} could not start: ${error.message}`));
    });
    child.once("exit", () => {
      stopWatching();
      killGroup(child.pid);
      resolve({ ending: timedOut ? "timed-out" : "exited", triggeredSession: timedOut ? undefined : triggered });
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
  budgetSpent: boolean;
  result: ClaudeResult | null;
  sandbox: Sandbox;
  taskDir: string;
  settings: RunSettings;
  outDir: string;
}>;

function gradeRun({ invocation, budgetSpent, result, sandbox, taskDir, settings, outDir }: GradeInput): Graded {
  if (invocation === "timed-out") {
    return { outcome: "timeout", reason: `no result within ${settings.timeoutMs} ms; process group killed`, report: null };
  }
  if (result === null) return { outcome: "error", reason: `claude printed no JSON result; see ${outDir}/claude-stderr.txt`, report: null };
  if (result.subtype === BUDGET_SUBTYPE) return { outcome: "budget", reason: `hit --max-budget-usd ${settings.maxBudgetUsd}`, report: null };
  if (budgetSpent) return { outcome: "budget", reason: `the conversation spent the run's --max-budget-usd ${settings.maxBudgetUsd} before the plan was handed over`, report: null };
  if (result.is_error === true) return { outcome: "error", reason: `claude reported ${result.subtype}: ${result.result ?? ""}`, report: null };
  const written = checksWrittenByRun(sandbox.work) ? filesUnder(sandbox.work, CHECKS_DIRECTORY) : [];
  installChecks(taskDir, sandbox.work);
  if (written.length > 0) return { outcome: "tampered", reason: `the run wrote ${written.join(", ")} where the hidden checks are installed after the session`, report: null };
  return runCheck(sandbox, outDir, settings.config, result);
}

function filesUnder(work: string, directory: string): string[] {
  const root = path.join(work, directory);
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  const listed = files.map((entry) => path.join(directory, path.relative(root, path.join(entry.parentPath, entry.name))).split(path.sep).join("/"));
  return listed.length === 0 ? [`${directory}/`] : listed.sort();
}

function runCheck(sandbox: Sandbox, outDir: string, config: RunConfig, result: ClaudeResult): Graded {
  const resultFile = path.resolve(outDir, RESULT_TEXT_FILE);
  writeFileSync(resultFile, result.result ?? "");
  const check = spawnSync(process.execPath, ["--experimental-strip-types", CHECK_SCRIPT], {
    cwd: sandbox.work,
    env: {
      ...sandbox.env,
      OSO_EVAL_RESULT_FILE: resultFile,
      OSO_EVAL_OPERATOR_LOG: sandbox.operator?.logFile ?? path.join(sandbox.root, OPERATOR_LOG_FILE),
      OSO_EVAL_TRANSCRIPTS: path.join(sandbox.configDir, "projects"),
      [PLANNING_GRADER_ENV]: PLANNING_GRADER,
    },
    encoding: "utf8",
  });
  writeFileSync(path.join(outDir, "check-output.txt"), `${check.stdout}${check.stderr}`);
  const report = lastJsonObjectOf(check.stdout);
  if (config.kind === "solo" && report?.outcome !== undefined) {
    return report.outcome === "pass"
      ? { outcome: "pass", reason: "outcome checks passed", report }
      : { outcome: "fail", reason: `${CHECK_SCRIPT} reported outcome ${report.outcome}`, report };
  }
  if (check.status === 0) return { outcome: "pass", reason: "checks passed", report };
  return { outcome: "fail", reason: `${CHECK_SCRIPT} exited ${check.status ?? check.signal}`, report };
}

function lastJsonObjectOf(stdout: string): CheckReport | null {
  const last = stdout.split("\n").filter((line) => line.trim() !== "").at(-1);
  if (last === undefined) return null;
  try {
    const parsed: unknown = JSON.parse(last);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as CheckReport) : null;
  } catch {
    return null;
  }
}

function checkPartsOf(report: CheckReport | null): CheckParts | null {
  if (report?.outcome === undefined) return null;
  return { outcome: report.outcome, process: report.process ?? null };
}

export function commonOutcomeOf(outcome: Outcome, report: CheckReport | null): CommonOutcome | null {
  if (outcome !== "pass" && outcome !== "fail") return null;
  if (report?.outcome === undefined) return outcome;
  return report.outcome === "pass" ? "pass" : "fail";
}

const CRITERION_STATES: readonly string[] = ["pass", "fail", "absent"];

export function criteriaFromOutput(stdout: string): Criteria | null {
  return criteriaOf(lastJsonObjectOf(stdout));
}

function criteriaOf(report: CheckReport | null): Criteria | null {
  const criteria = report?.criteria;
  if (typeof criteria !== "object" || criteria === null || Array.isArray(criteria)) return null;
  const entries = Object.entries(criteria);
  return entries.every(([, state]) => typeof state === "string" && CRITERION_STATES.includes(state)) ? (criteria as Criteria) : null;
}

function tokensOverEveryModel(result: ClaudeResult | null, interrupted: Interrupted | null): number | null {
  const usages = Object.values(result?.modelUsage ?? {});
  if (usages.length === 0) return null;
  return (interrupted?.tokens ?? 0) + usages.reduce(
    (sum, usage) =>
      sum +
      (usage.inputTokens ?? 0) +
      (usage.outputTokens ?? 0) +
      (usage.cacheReadInputTokens ?? 0) +
      (usage.cacheCreationInputTokens ?? 0),
    0,
  );
}

function interruptedTokens(configDir: string, sessionId: string): number {
  const transcripts = sessionTranscripts(configDir, [sessionId]);
  return usageTokens([...transcripts.main, ...transcripts.subagents].map(readTranscript));
}

function agentTokensOf(transcripts: Transcripts): AgentTokens | null {
  if (transcripts.main.length === 0) return null;
  return { main: usageTokens(transcripts.main.map(readTranscript)), subagents: usageTokens(transcripts.subagents.map(readTranscript)) };
}

function tokensByModelOf(transcripts: Transcripts, result: ClaudeResult | null): Record<string, number> | null {
  const files = [...transcripts.main, ...transcripts.subagents];
  if (files.length > 0) return usageTokensByModel(files.map(readTranscript));
  return tokensByModelFromUsage(result?.modelUsage);
}

export function tokensByModelFromUsage(modelUsage: Record<string, ModelUsage> | undefined): Record<string, number> | null {
  const entries = Object.entries(modelUsage ?? {});
  if (entries.length === 0) return null;
  return Object.fromEntries(
    entries.map(([model, usage]) => [
      model,
      (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0) + (usage.cacheReadInputTokens ?? 0) + (usage.cacheCreationInputTokens ?? 0),
    ]),
  );
}

function turnsFromTranscripts(transcripts: Transcripts, result: ClaudeResult | null): number | null {
  if (transcripts.main.length > 0) return countAssistantMessages(transcripts.main.map(readTranscript));
  return result?.num_turns ?? null;
}

function clarityFromTranscripts(transcripts: Transcripts): Clarity | null {
  return transcripts.main.length === 0 ? null : measureClarity(transcripts.main.map(readTranscript).join("\n"));
}

function readTranscript(file: string): string {
  return readFileSync(file, "utf8");
}

function sessionTranscripts(configDir: string, sessionIds: readonly (string | undefined)[]): Transcripts {
  const projects = path.join(configDir, "projects");
  if (!existsSync(projects)) return { main: [], subagents: [] };
  const ids = [...new Set(sessionIds.filter((id): id is string => id !== undefined))];
  const main: string[] = [];
  const subagents: string[] = [];
  for (const project of readdirSync(projects)) {
    for (const id of ids) {
      const transcript = path.join(projects, project, `${id}.jsonl`);
      if (existsSync(transcript)) main.push(transcript);
      const subagentDir = path.join(projects, project, id, "subagents");
      if (existsSync(subagentDir)) {
        subagents.push(...readdirSync(subagentDir).filter((name) => name.endsWith(".jsonl")).map((name) => path.join(subagentDir, name)));
      }
    }
  }
  return { main, subagents };
}

function countAssistantMessages(transcripts: readonly string[]): number {
  const ids = transcripts.flatMap(assistantEntriesIn).flatMap((entry) => (entry.message.id === undefined ? [] : [entry.message.id]));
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
  return assistantEntriesIn(transcript)
    .flatMap((entry) => blocksOf(entry.message))
    .filter(isTimedWaitCall).length;
}

function isTimedWaitCall(block: ContentBlock): boolean {
  return block.type === "tool_use" && block.name !== undefined && TIMED_WAIT_TOOLS.has(block.name);
}

function readStateReport(sandbox: Sandbox, pluginDir: string): StateReport | null {
  const stateCli = path.join(pluginDir, "bin", "oso-state");
  try {
    return JSON.parse(runChecked(process.execPath, [stateCli, "report", "--json"], { cwd: sandbox.work, env: sandbox.env })) as StateReport;
  } catch (error) {
    process.stderr.write(`evals: oso-state report failed, state fields left null: ${(error as Error).message}\n`);
    return null;
  }
}

function osoStateOf(report: StateReport): OsoState {
  return {
    first_fail_slices: report.first_fail_slices ?? null,
    escapes: report.escapes ?? null,
    verdicts_by_model: report.verdicts_by_model ?? null,
  };
}

function applierLaunchesOf(report: StateReport): number | null {
  if (report.launches_by_route === undefined) return null;
  return report.launches_by_route.filter((row) => row.route !== "inline").reduce((sum, row) => sum + row.launches, 0);
}

function caughtInFlight(sandbox: Sandbox): CaughtInFlight {
  return withStateDirectory(sandbox, () => {
    const stateFile = stateFileFor(sandbox.work);
    const gates = readWaveLog(wavesFileFor(stateFile)).gates;
    const verdicts = readVerdicts(verdictsFileFor(stateFile)).entries;
    const verifierFailsByRole: Record<string, number> = {};
    for (const entry of verdicts) {
      if ("kind" in entry || entry.verdict !== "fail") continue;
      verifierFailsByRole[entry.role] = (verifierFailsByRole[entry.role] ?? 0) + 1;
    }
    return { integration_gate_reds: gates.filter((gate) => gate.verdict === "fail").length, verifier_fails_by_role: verifierFailsByRole };
  });
}

function seedKnobProfile(sandbox: Sandbox, knobs: Readonly<Record<string, string>>): void {
  const flags = Object.entries(knobs).flatMap(([knob, value]) => [`--${knob.replaceAll("_", "-")}`, value]);
  withStateDirectory(sandbox, () => setProfile(sandbox.work, "normal", flags));
}

export function knobsAppliedIn(waves: readonly WaveRecord[], knobs: Readonly<Record<string, string>>): boolean {
  const recorded = (wave: WaveRecord) => Object.entries(knobs).every(([knob, value]) => String(wave.knobs?.[knob as KnobName]) === value);
  return waves.length > 0 && waves.every(recorded);
}

function knobProof(sandbox: Sandbox, knobs: Readonly<Record<string, string>>): Pick<RunRecord, "knobs_applied" | "invalid"> {
  const waves = withStateDirectory(sandbox, () => readWaveLog(wavesFileFor(stateFileFor(sandbox.work))).waves);
  return knobsAppliedIn(waves, knobs) ? { knobs_applied: true } : { knobs_applied: false, invalid: KNOBS_NOT_APPLIED };
}

function withStateDirectory<Result>(sandbox: Sandbox, read: () => Result): Result {
  const previous = process.env["OSO_STATE_DIR"];
  process.env["OSO_STATE_DIR"] = sandbox.env["OSO_STATE_DIR"];
  try {
    return read();
  } finally {
    if (previous === undefined) delete process.env["OSO_STATE_DIR"];
    else process.env["OSO_STATE_DIR"] = previous;
  }
}

function keepArtifacts(sandbox: Sandbox, outDir: string): void {
  cpSync(sandbox.work, path.join(outDir, "work"), {
    recursive: true,
    filter: (source) => path.basename(source) !== ".git",
  });
  const transcripts = path.join(sandbox.configDir, "projects");
  if (existsSync(transcripts)) cpSync(transcripts, path.join(outDir, "transcripts"), { recursive: true });
  const operatorLog = sandbox.operator?.logFile;
  if (operatorLog !== undefined && existsSync(operatorLog)) cpSync(operatorLog, path.join(outDir, OPERATOR_LOG_FILE));
}

type HiddenPlace = Readonly<{ needle: string; label: string }>;

function operatorExposure(configDir: string, hidden: readonly HiddenPlace[]): string | null {
  const projects = path.join(configDir, "projects");
  if (!existsSync(projects)) return null;
  const transcripts = readdirSync(projects, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".jsonl"));
  for (const entry of transcripts) {
    const calls = assistantEntriesIn(readFileSync(path.join(entry.parentPath, entry.name), "utf8")).flatMap((assistant) => blocksOf(assistant.message));
    for (const block of calls) {
      if (block.type !== "tool_use") continue;
      const input = JSON.stringify(block.input ?? {});
      const named = hidden.find((place) => input.includes(place.needle));
      if (named !== undefined) return `${OPERATOR_EXPOSED}: a ${block.name ?? "tool"} call reached ${named.label}`;
    }
  }
  return null;
}

function withInvalid(proof: Pick<RunRecord, "knobs_applied" | "invalid">, exposure: string | null): Pick<RunRecord, "knobs_applied" | "invalid"> {
  if (exposure === null) return proof;
  return { ...proof, invalid: proof.invalid === undefined ? exposure : `${proof.invalid}; ${exposure}` };
}
