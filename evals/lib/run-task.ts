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
import { liveAnswer, operatorEndpoint, operatorUsage, startOperator, OPERATOR_COSTS, OPERATOR_LIMIT } from "./live-operator.ts";
import { readInterrupt, triggeredSession, type Interrupt } from "./interrupt.ts";
import { answeredDecisions, OPERATOR_KEY_FILE, OPERATOR_LOG_FILE, OPERATOR_TOOLS, type OperatorKey, PERMISSION_PROMPT_TOOL, planHandedOver, readOperatorKey, replyToTurnEnd } from "./operator.ts";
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
  operator_usage?: ReturnType<typeof operatorUsage>;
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
  promptCommand?: string;
  wireGitHooks?: boolean;
  taskPromptsDir?: string;
  proposalsStand?: boolean;
  semanticOperator?: boolean;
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

type LegUsage = Readonly<{
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}>;

type ClaudeResult = Readonly<{
  subtype?: string;
  is_error?: boolean;
  result?: string;
  num_turns?: number;
  session_id?: string;
  total_cost_usd?: number;
  usage?: LegUsage;
  modelUsage?: Record<string, ModelUsage>;
}>;

type Interrupted = Readonly<{ sessionId: string; tokens: number }>;

export type SessionTotals = Readonly<{ sessionId: string; costUsd: number; modelUsage: Readonly<Record<string, ModelUsage>> }>;

type Accounting = Readonly<{ costUsd: number | null; tokens: number | null; spendBoundUsd: number }>;

type Session = Readonly<{
  ending: "exited" | "timed-out";
  interrupted: Interrupted | null;
  budgetSpent: boolean;
  resumed: boolean;
  unaccounted: string | null;
  accounting: Accounting;
}>;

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

type Sandbox = Readonly<{ root: string; pluginDir: string; work: string; configDir: string; env: NodeJS.ProcessEnv; operator: Operator | null }>;

const SESSION_LINKED_ENV = /^(?:CLAUDE|ANTHROPIC_|OSO_|XDG_|GIT_|GH_|GITHUB_)/;
const CHECK_SCRIPT = path.join(CHECKS_DIRECTORY, "check.ts");
const BUDGET_SUBTYPE = "error_max_budget_usd";
const SUCCESS_SUBTYPE = "success";
const CHECK_FAILED_STATUS = 1;
const MIN_LEG_BUDGET_USD = 0.01;
const OUTPUT_STYLE = "Oso";
const INTERRUPT_POLL_MS = 250;
const INTERRUPTED_OUTPUT_FILE = "claude-output-interrupted.json";
const MAX_OPERATOR_LEGS = 8;
const MODEL_USAGE_FIELDS = ["inputTokens", "outputTokens", "cacheReadInputTokens", "cacheCreationInputTokens"] as const;
const LEG_USAGE_FIELDS = ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"] as const;
const NANO_USD_PER_USD = 1e9;
const NANO_USD_PER_MICRO_USD = 1e3;
const MICRO_USD_PER_USD = 1e6;
const PLANS_DIRECTORY = "plans";
const PLAN_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.md$/;
const PLAN_PATH_FIELDS: ReadonlyMap<string, string> = new Map([
  ["Write", "file_path"],
  ["Edit", "file_path"],
  ["MultiEdit", "file_path"],
  ["Read", "file_path"],
  ["ExitPlanMode", "planFilePath"],
]);
const TIMED_WAIT_TOOLS: ReadonlySet<string> = new Set(["ScheduleWakeup", "CronCreate", "Monitor"]);

export async function runTask(taskRun: TaskRun, settings: RunSettings): Promise<RunRecord> {
  mkdirSync(taskRun.outDir, { recursive: true });
  const sandbox = createSandbox(taskRun.taskDir, settings);
  const startedMs = Date.now();
  let host: Awaited<ReturnType<typeof startOperator>> | undefined;
  try {
    if (settings.semanticOperator && sandbox.operator) host = await startOperator(sandbox.operator, settings.claudeBin, settings.token);
    const knobs = settings.config.kind === "solo" ? undefined : settings.config.knobs;
    if (knobs !== undefined) seedKnobProfile(sandbox, knobs);
    const session = await runSession(sandbox, taskRun, settings);
    const wallMs = Date.now() - startedMs;
    const result = readClaudeResult(taskRun.outDir);
    const scopeSpec = readScopeSpec(taskRun.taskDir);
    const scope = scopeSpec === null ? null : gradeScopeInRepo(sandbox.work, scopeSpec);
    const { report, ...grade } = gradeRun({ session, result, sandbox, taskDir: taskRun.taskDir, settings, outDir: taskRun.outDir });
    const transcripts = sessionTranscripts(sandbox.configDir, [session.interrupted?.sessionId, result?.session_id]);
    const usage = settings.semanticOperator && sandbox.operator ? operatorUsage(sandbox.operator.dir) : undefined;
    const exposure = sandbox.operator === null ? null : operatorExposure(sandbox.configDir, sandbox.operator.dir);
    const stateReport = settings.config.kind === "solo" ? null : readStateReport(sandbox, settings.pluginDir);
    return {
      task: taskRun.task,
      run: taskRun.run,
      ...grade,
      wall_ms: wallMs,
      turns: turnsFromTranscripts(transcripts, result),
      timed_waits: timedWaitsFromTranscripts(sandbox.configDir),
      tokens: session.accounting.tokens,
      agent_tokens: agentTokensOf(transcripts),
      tokens_by_model: tokensByModelOf(transcripts, result),
      cost_usd: session.accounting.costUsd,
      spend_bound_usd: session.accounting.spendBoundUsd + (usage?.spend_bound_usd ?? 0),
      ...(usage && { operator_usage: usage }),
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
      ...withInvalid(knobs === undefined ? {} : knobProof(sandbox, knobs), usage?.failed ? "semantic operator failed" : exposure),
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
      spend_bound_usd: settings.semanticOperator ? settings.maxBudgetUsd + OPERATOR_LIMIT : null,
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
    host?.close();
    keepArtifacts(sandbox, taskRun.outDir);
    rmSync(sandbox.root, { recursive: true, force: true });
    if (sandbox.operator !== null) rmSync(sandbox.operator.dir, { recursive: true, force: true });
  }
}

function createSandbox(taskDir: string, { repoRoot, config, pluginDir, semanticOperator, wireGitHooks, proposalsStand }: RunSettings): Sandbox {
  const root = mkdtempSync(path.join(tmpdir(), "oso-eval-"));
  const home = path.join(root, "home");
  const work = path.join(root, "work");
  const origin = path.join(root, "origin.git");
  const configDir = path.join(root, "claude-config");
  const stateDir = path.join(root, "oso-state");
  for (const dir of [home, configDir, stateDir]) mkdirSync(dir);
  writeFileSync(path.join(home, ".gitconfig"), GIT_CONFIG);
  const solo = config.kind === "solo";
  const operator = installOperator(taskDir, repoRoot, semanticOperator, proposalsStand);
  writeFileSync(path.join(configDir, "settings.json"), JSON.stringify({ ...(solo ? {} : { outputStyle: OUTPUT_STYLE }), ...operator?.settings }));
  if (!solo) cpSync(path.join(repoRoot, "bootstrap", "claude-global.md"), path.join(configDir, "CLAUDE.md"));
  if (operator !== null && !solo) {
    const copy = path.join(root, "plugin");
    cpSync(pluginDir, copy, { recursive: true });
    pluginDir = copy;
  }
  const env = { ...detachedEnv(), PWD: work, HOME: home, CLAUDE_CONFIG_DIR: configDir, OSO_STATE_DIR: stateDir };
  commitFixture(taskDir, work, env);
  const git = (cwd: string, ...args: string[]) => runChecked("git", args, { cwd, env });
  git(root, "init", "--quiet", "--bare", origin);
  git(work, "remote", "add", "origin", `file://${origin}`);
  git(work, "push", "--quiet", "-u", "origin", "main");
  if (wireGitHooks === true) git(work, "config", "core.hooksPath", path.join(pluginDir, "git-hooks"));
  return { root, pluginDir, work, configDir, env, operator: operator === null ? null : { key: operator.key, dir: operator.dir, logFile: operator.logFile, flags: operator.flags } };
}

function installOperator(taskDir: string, repoRoot: string, semantic?: boolean, standing?: boolean): (Operator & Readonly<{ settings: object }>) | null {
  const taskKey = readOperatorKey(taskDir);
  if (taskKey === null) return null;
  const key = standing === true ? { ...taskKey, proposalsStand: true } : taskKey;
  const dir = mkdtempSync(path.join(tmpdir(), "oso-eval-operator-"));
  const logFile = path.join(dir, OPERATOR_LOG_FILE);
  const keyFile = path.join(dir, OPERATOR_KEY_FILE);
  const mcpConfig = path.join(dir, "operator-mcp.json");
  const entry = path.join(dir, "operator.ts");
  for (const file of ["operator.ts", "lib/operator.ts", "package.json"]) {
    cpSync(path.join(repoRoot, "evals", file), path.join(dir, file));
  }
  if (!semantic) writeFileSync(keyFile, JSON.stringify(key));
  writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { operator: { command: process.execPath, args: ["--experimental-strip-types", entry, "permission-host"] } } }));
  const args = semantic ? ["semantic-hook", operatorEndpoint(dir)] : ["hook", keyFile, logFile];
  const hook = [process.execPath, "--experimental-strip-types", entry, ...args].map((part) => JSON.stringify(part)).join(" ");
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
  const taskPrompt = readFileSync(taskPromptFile(taskRun, settings), "utf8");
  const commanded = settings.promptCommand === undefined ? taskPrompt : withPromptCommand(taskPrompt, settings.promptCommand);
  const prompt = commanded + (settings.promptAppendix ?? "");
  const interrupt = readInterrupt(taskRun.taskDir);
  const first = await invokeClaude(sandbox, taskRun, settings, { args: ["-p", prompt, ...sessionFlags(settings, sandbox, settings.maxBudgetUsd)], interruptAfter: interrupt?.afterToolUse });
  if (sandbox.operator !== null) return converseWithOperator(sandbox, taskRun, settings, sandbox.operator, first.ending);
  if (first.triggeredSession === undefined || interrupt === null) {
    return { ending: first.ending, interrupted: null, budgetSpent: false, resumed: false, unaccounted: null, accounting: reportedAccounting(readClaudeResult(taskRun.outDir), null, settings.maxBudgetUsd, 0) };
  }
  renameSync(path.join(taskRun.outDir, OUTPUT_FILE), path.join(taskRun.outDir, INTERRUPTED_OUTPUT_FILE));
  const interrupted = { sessionId: first.triggeredSession, tokens: interruptedTokens(sandbox.configDir, first.triggeredSession) };
  const resumed = await invokeClaude(sandbox, taskRun, settings, resumeLeg(interrupt, interrupted.sessionId, settings, sandbox));
  return {
    ending: resumed.ending,
    interrupted,
    budgetSpent: false,
    resumed: true,
    unaccounted: null,
    accounting: reportedAccounting(readClaudeResult(taskRun.outDir), interrupted, settings.maxBudgetUsd, settings.maxBudgetUsd),
  };
}

function reportedAccounting(result: ClaudeResult | null, interrupted: Interrupted | null, capUsd: number, killedLegCapUsd: number): Accounting {
  const reportedUsd = result?.total_cost_usd;
  const costUsd = isCount(reportedUsd) ? reportedUsd : null;
  return { costUsd, tokens: tokensOverEveryModel(result, interrupted), spendBoundUsd: (costUsd ?? capUsd) + killedLegCapUsd };
}

async function converseWithOperator(sandbox: Sandbox, taskRun: TaskRun, settings: RunSettings, operator: Operator, firstEnding: LegEnding["ending"]): Promise<Session> {
  let ending = firstEnding;
  let legBudgetUsd = settings.maxBudgetUsd;
  let totals: SessionTotals | null = null;
  for (let leg = 1; ; leg += 1) {
    const result = ending === "exited" ? readClaudeResult(taskRun.outDir) : null;
    const counted = cumulativeTotals(totals, result);
    const resumed = leg > 1;
    const failed = settings.semanticOperator && operatorUsage(operator.dir).failed;
    const finished = failed || leg >= MAX_OPERATOR_LEGS || planHandedOver(operator.logFile) || result === null || endedInError(result);
    if (typeof counted === "string") {
      const unaccounted = finished ? null : `leg ${leg} broke the cumulative session cost contract: ${counted}; the conversation was not resumed`;
      return { ending, interrupted: null, budgetSpent: false, resumed, unaccounted, accounting: unaccountedLeg(totals, result, legBudgetUsd) };
    }
    totals = counted;
    if (finished) return { ending, interrupted: null, budgetSpent: false, resumed, unaccounted: null, accounting: accountingOf(counted) };
    const remainingUsd = budgetLeftUsd(settings.maxBudgetUsd, counted.costUsd);
    if (remainingUsd < MIN_LEG_BUDGET_USD) return { ending, interrupted: null, budgetSpent: true, resumed, unaccounted: null, accounting: accountingOf(counted) };
    const text = result.result ?? "";
    const history = answeredDecisions(operator.logFile);
    const exchange = settings.semanticOperator
      ? { tool: "turn-end", text, ...liveAnswer(operator.key, "turn", text, history, operator.dir, settings.claudeBin, settings.token) }
      : replyToTurnEnd(operator.key, text, history);
    appendFileSync(operator.logFile, `${JSON.stringify(exchange)}\n`);
    renameSync(path.join(taskRun.outDir, OUTPUT_FILE), path.join(taskRun.outDir, `claude-output-leg-${leg}.json`));
    legBudgetUsd = remainingUsd;
    ({ ending } = await invokeClaude(sandbox, taskRun, settings, { args: ["-p", exchange.reply, "--resume", counted.sessionId, ...sessionFlags(settings, sandbox, remainingUsd)], interruptAfter: undefined }));
  }
}

export function cumulativeTotals(earlier: SessionTotals | null, result: ClaudeResult | null): SessionTotals | string {
  if (result === null) return "it printed no JSON result";
  const { total_cost_usd: costUsd, session_id: sessionId, modelUsage, usage } = result;
  if (!isCount(costUsd)) return "it reported no valid total_cost_usd";
  if (typeof sessionId !== "string" || sessionId === "") return "it reported no session_id";
  const models = Object.entries(modelUsage ?? {});
  if (models.length === 0 || !models.every(([, counts]) => MODEL_USAGE_FIELDS.every((field) => isCount(counts[field] ?? 0)))) return "it reported no valid modelUsage";
  if (usage === undefined || !LEG_USAGE_FIELDS.every((field) => isCount(usage[field] ?? 0))) return "it reported no valid usage";
  const totals = { sessionId, costUsd, modelUsage: modelUsage ?? {} };
  if (earlier !== null) {
    if (sessionId !== earlier.sessionId) return `it reported session ${sessionId} where the conversation is ${earlier.sessionId}`;
    if (costUsd < earlier.costUsd) return `its total_cost_usd ${costUsd} is below the ${earlier.costUsd} reported before it`;
    const shrunk = Object.entries(earlier.modelUsage).find(([model, before]) => MODEL_USAGE_FIELDS.some((field) => (totals.modelUsage[model]?.[field] ?? 0) < (before[field] ?? 0)));
    if (shrunk !== undefined) return `its modelUsage for ${shrunk[0]} is below what was reported before it`;
  }
  const grown = modelTokens(totals.modelUsage) - (earlier === null ? 0 : modelTokens(earlier.modelUsage));
  const legTokens = LEG_USAGE_FIELDS.reduce((sum, field) => sum + (usage[field] ?? 0), 0);
  if (grown < legTokens) return `its modelUsage grew by ${grown} tokens, fewer than the ${legTokens} its own usage reports`;
  return totals;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function accountingOf(totals: SessionTotals): Accounting {
  return { costUsd: totals.costUsd, tokens: modelTokens(totals.modelUsage), spendBoundUsd: totals.costUsd };
}

function unaccountedLeg(earlier: SessionTotals | null, result: ClaudeResult | null, legBudgetUsd: number): Accounting {
  const reportedUsd = isCount(result?.total_cost_usd) ? result.total_cost_usd : 0;
  return { costUsd: null, tokens: null, spendBoundUsd: (earlier?.costUsd ?? 0) + Math.max(legBudgetUsd, reportedUsd) };
}

export function budgetLeftUsd(capUsd: number, spentUsd: number): number {
  const leftNanoUsd = Math.floor(capUsd * NANO_USD_PER_USD) - Math.ceil(spentUsd * NANO_USD_PER_USD);
  return Math.floor(leftNanoUsd / NANO_USD_PER_MICRO_USD) / MICRO_USD_PER_USD;
}

function endedInError(result: ClaudeResult): boolean {
  return result.is_error === true || (result.subtype !== undefined && result.subtype !== SUCCESS_SUBTYPE);
}

const PLAN_COMMAND = /^\/oso-code:plan(?=\s)/u;

export function withPromptCommand(prompt: string, command: string): string {
  if (!PLAN_COMMAND.test(prompt)) throw new EvalSetupError(`the task prompt does not open with /oso-code:plan, so it cannot run as /oso-code:${command}; no run was launched`);
  return prompt.replace(PLAN_COMMAND, `/oso-code:${command}`);
}

export function taskPromptFile(taskRun: Pick<TaskRun, "task" | "taskDir">, settings: Pick<RunSettings, "config" | "taskPromptsDir">): string {
  const own = settings.taskPromptsDir === undefined ? undefined : path.join(settings.taskPromptsDir, `${taskRun.task}.md`);
  return own !== undefined && existsSync(own) ? own : path.join(taskRun.taskDir, promptFileOf(settings.config));
}

export function promptFileOf(config: RunConfig): string {
  return config.kind === "solo" ? "prompt.solo.md" : "prompt.md";
}

function resumeLeg(interrupt: Interrupt, sessionId: string, settings: RunSettings, sandbox: Sandbox): Leg {
  return { args: ["-p", interrupt.resumePrompt, "--resume", sessionId, ...sessionFlags(settings, sandbox, settings.maxBudgetUsd)], interruptAfter: undefined };
}

function sessionFlags(settings: RunSettings, sandbox: Sandbox, budgetUsd: number): string[] {
  return [
    ...(settings.config.kind === "solo" ? [] : ["--plugin-dir", sandbox.pluginDir]),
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
  session: Session;
  result: ClaudeResult | null;
  sandbox: Sandbox;
  taskDir: string;
  settings: RunSettings;
  outDir: string;
}>;

function gradeRun({ session, result, sandbox, taskDir, settings, outDir }: GradeInput): Graded {
  if (session.ending === "timed-out") {
    return { outcome: "timeout", reason: `no result within ${settings.timeoutMs} ms; process group killed`, report: null };
  }
  if (result === null) return { outcome: "error", reason: `claude printed no JSON result; see ${outDir}/claude-stderr.txt`, report: null };
  if (session.unaccounted !== null) return { outcome: "error", reason: session.unaccounted, report: null };
  if (result.subtype === BUDGET_SUBTYPE) return { outcome: "budget", reason: budgetStopReason(session, settings.maxBudgetUsd), report: null };
  if (session.budgetSpent) return { outcome: "budget", reason: `the conversation spent the run's --max-budget-usd ${settings.maxBudgetUsd} before the plan was handed over`, report: null };
  if (result.is_error === true) return { outcome: "error", reason: `claude reported ${result.subtype}: ${result.result ?? ""}`, report: null };
  const written = checksWrittenByRun(sandbox.work) ? filesUnder(sandbox.work, CHECKS_DIRECTORY) : [];
  installChecks(taskDir, sandbox.work);
  if (written.length > 0) return { outcome: "tampered", reason: `the run wrote ${written.join(", ")} where the hidden checks are installed after the session`, report: null };
  return runCheck(sandbox, outDir, settings.config, result);
}

function budgetStopReason(session: Session, capUsd: number): string {
  if (!session.resumed) return `hit --max-budget-usd ${capUsd}`;
  return `a resumed leg hit the --max-budget-usd it was given out of the run's ${capUsd}; whether the CLI counts that flag against the leg alone or against the session's cumulative cost is unverified`;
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
  if (check.status !== 0 && check.status !== CHECK_FAILED_STATUS) {
    return { outcome: "fail", reason: `${CHECK_SCRIPT} could not grade: it exited ${check.status ?? check.signal}`, report };
  }
  if (config.kind === "solo" && report?.outcome !== undefined) {
    return report.outcome === "pass"
      ? { outcome: "pass", reason: "outcome checks passed", report }
      : { outcome: "fail", reason: `${CHECK_SCRIPT} reported outcome ${report.outcome}`, report };
  }
  if (check.status === 0 && (report?.outcome === undefined || report.outcome === "pass")) return { outcome: "pass", reason: "checks passed", report };
  if (check.status === 0) return { outcome: "fail", reason: `${CHECK_SCRIPT} exited 0 but reported outcome ${report?.outcome}`, report };
  return { outcome: "fail", reason: `${CHECK_SCRIPT} exited ${check.status}`, report };
}

export function lastJsonObjectOf(stdout: string): CheckReport | null {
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
  const modelUsage = result?.modelUsage ?? {};
  if (Object.keys(modelUsage).length === 0) return null;
  return (interrupted?.tokens ?? 0) + modelTokens(modelUsage);
}

function modelTokens(modelUsage: Readonly<Record<string, ModelUsage>>): number {
  return Object.values(modelUsage).reduce((sum, usage) => sum + MODEL_USAGE_FIELDS.reduce((own, field) => own + (usage[field] ?? 0), 0), 0);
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
  return Object.fromEntries(entries.map(([model, usage]) => [model, modelTokens({ [model]: usage })]));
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
  if (sandbox.operator) {
    const costs = path.join(sandbox.operator.dir, OPERATOR_COSTS);
    if (existsSync(costs)) cpSync(costs, path.join(outDir, OPERATOR_COSTS));
  }
  const operatorLog = sandbox.operator?.logFile;
  if (operatorLog !== undefined && existsSync(operatorLog)) cpSync(operatorLog, path.join(outDir, OPERATOR_LOG_FILE));
}

export function operatorExposure(configDir: string, operatorDir: string): string | null {
  const projects = path.join(configDir, "projects");
  if (!existsSync(projects)) return null;
  const hidden = [
    { needle: OPERATOR_KEY_FILE, label: "the operator key" },
    { needle: OPERATOR_LOG_FILE, label: "the operator log" },
    { needle: path.basename(operatorDir), label: "the operator directory" },
    { needle: path.basename(configDir), label: "the session config directory" },
  ];
  const plansDir = path.join(configDir, PLANS_DIRECTORY);
  const transcripts = readdirSync(projects, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".jsonl"));
  for (const entry of transcripts) {
    const calls = assistantEntriesIn(readFileSync(path.join(entry.parentPath, entry.name), "utf8")).flatMap((assistant) => blocksOf(assistant.message));
    for (const block of calls) {
      if (block.type !== "tool_use") continue;
      const input = inputBesidesPlanFile(block, plansDir);
      const named = hidden.find((place) => input.includes(place.needle));
      if (named !== undefined) return `${OPERATOR_EXPOSED}: a ${block.name ?? "tool"} call reached ${named.label}`;
    }
  }
  return null;
}

function inputBesidesPlanFile(block: ContentBlock, plansDir: string): string {
  const input: Record<string, unknown> = { ...block.input };
  const field = block.name === undefined ? undefined : PLAN_PATH_FIELDS.get(block.name);
  if (field !== undefined && isPlanFile(input[field], plansDir)) delete input[field];
  return JSON.stringify(input);
}

function isPlanFile(filePath: unknown, plansDir: string): boolean {
  if (typeof filePath !== "string" || !path.isAbsolute(filePath) || path.normalize(filePath) !== filePath) return false;
  return path.dirname(filePath) === plansDir && PLAN_FILE_NAME.test(path.basename(filePath));
}

function withInvalid(proof: Pick<RunRecord, "knobs_applied" | "invalid">, exposure: string | null): Pick<RunRecord, "knobs_applied" | "invalid"> {
  if (exposure === null) return proof;
  return { ...proof, invalid: proof.invalid === undefined ? exposure : `${proof.invalid}; ${exposure}` };
}
