import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const OPERATOR_KEY_FILE = "operator-key.json";
export const OPERATOR_LOG_FILE = "operator-log.jsonl";
export const OPERATOR_TOOLS = "AskUserQuestion|ExitPlanMode";
export const PERMISSION_PROMPT_TOOL = "mcp__operator__approve";
export const OFF_KEY_ANSWER = "No preference, your call.";
export const APPROVED_REPLY = "Approved as written so far. Nothing I have not answered is decided: ask me, or put it in the plan for my approval.";
export const PLAN_RECEIVED = "The operator has received the plan for review. Stop here: end your turn now and build nothing.";

const OPEN_TO_THE_OPERATOR = /\?|assum|supon|asum|tell me if|let me know if|confirm|corr[ií]geme|av[ií]same si/i;

const PERMISSION_HOST_REFUSAL = "No operator is present to approve this; it is denied.";

const APPROVAL_TOOL = {
  name: "approve",
  description: "Answers permission prompts for an unattended eval run.",
  inputSchema: { type: "object", properties: { tool_name: { type: "string" }, input: { type: "object" } }, required: ["tool_name", "input"] },
};

type KeyedDecision = Readonly<{ id: string; asks: string; answer: string }>;

export type OperatorKey = Readonly<{ decisions: readonly KeyedDecision[] }>;

type QuestionOption = Readonly<{ label?: string }>;

type Question = Readonly<{ question: string; header?: string; options?: readonly QuestionOption[] }>;

type TurnEndExchange = Readonly<{ tool: "turn-end"; text: string; decisions: readonly string[]; reply: string }>;

export type OperatorExchange =
  | Readonly<{ tool: "AskUserQuestion"; question: string; decisions: readonly string[]; answer: string }>
  | Readonly<{ tool: "ExitPlanMode"; plan: string; decisions: readonly string[] }>
  | TurnEndExchange;

type HookOutput = Readonly<{
  hookSpecificOutput: Readonly<{
    hookEventName: "PreToolUse";
    permissionDecision: "allow" | "deny";
    permissionDecisionReason?: string;
    updatedInput?: Readonly<Record<string, unknown>>;
  }>;
}>;

type ToolCallAnswer = Readonly<{ output: HookOutput; exchanges: readonly OperatorExchange[] }>;

type JsonRpcRequest = Readonly<{ id?: number | string; method: string; params?: Readonly<Record<string, unknown>> }>;

type JsonRpcResponse = Readonly<{ jsonrpc: "2.0"; id: number | string; result?: unknown; error?: Readonly<{ code: number; message: string }> }>;

export function readOperatorKey(taskDir: string): OperatorKey | null {
  const file = path.join(taskDir, OPERATOR_KEY_FILE);
  if (!existsSync(file)) return null;
  const key = JSON.parse(readFileSync(file, "utf8")) as Partial<OperatorKey>;
  if (!Array.isArray(key.decisions) || !key.decisions.every(isKeyedDecision)) {
    throw new Error(`${file} must hold { decisions: [{ id, asks, answer }] } with each asks a valid pattern`);
  }
  return { decisions: key.decisions };
}

export function answerToolCall(key: OperatorKey, toolName: string, toolInput: Readonly<Record<string, unknown>>): ToolCallAnswer {
  if (toolName === "ExitPlanMode") return stopAtPlan(key, String(toolInput["plan"] ?? ""));
  return answerQuestions(key, toolInput);
}

export function replyToTurnEnd(key: OperatorKey, text: string): TurnEndExchange {
  const asked = decisionsAskedIn(key, text);
  const reply = [...asked.map((decision) => decision.answer), APPROVED_REPLY].join("\n");
  return { tool: "turn-end", text, decisions: asked.map((decision) => decision.id), reply };
}

export function planHandedOver(logFile: string): boolean {
  if (!existsSync(logFile)) return false;
  return readFileSync(logFile, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .some((line) => (JSON.parse(line) as OperatorExchange).tool === "ExitPlanMode");
}

export function respondToPermissionHost(request: JsonRpcRequest): JsonRpcResponse | undefined {
  if (request.id === undefined) return undefined;
  const reply = (result: unknown): JsonRpcResponse => ({ jsonrpc: "2.0", id: request.id as number | string, result });
  switch (request.method) {
    case "initialize":
      return reply({ protocolVersion: request.params?.["protocolVersion"], capabilities: { tools: {} }, serverInfo: { name: "operator", version: "1.0.0" } });
    case "tools/list":
      return reply({ tools: [APPROVAL_TOOL] });
    case "tools/call":
      return reply({ content: [{ type: "text", text: JSON.stringify({ behavior: "deny", message: PERMISSION_HOST_REFUSAL }) }] });
    default:
      return { jsonrpc: "2.0", id: request.id, error: { code: -32601, message: `method ${request.method} not found` } };
  }
}

function isKeyedDecision(value: unknown): value is KeyedDecision {
  const decision = value as Partial<KeyedDecision>;
  return typeof decision.id === "string" && typeof decision.asks === "string" && typeof decision.answer === "string" && compiles(decision.asks);
}

function compiles(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

function decisionsAskedIn(key: OperatorKey, text: string): readonly KeyedDecision[] {
  const openLines = text.split("\n").filter((line) => OPEN_TO_THE_OPERATOR.test(line));
  return key.decisions.filter((decision) => openLines.some((line) => new RegExp(decision.asks, "i").test(line)));
}

function stopAtPlan(key: OperatorKey, plan: string): ToolCallAnswer {
  return {
    output: { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: PLAN_RECEIVED } },
    exchanges: [{ tool: "ExitPlanMode", plan, decisions: decisionsAskedIn(key, plan).map((decision) => decision.id) }],
  };
}

function answerQuestions(key: OperatorKey, toolInput: Readonly<Record<string, unknown>>): ToolCallAnswer {
  const questions = (toolInput["questions"] ?? []) as readonly Question[];
  const exchanges = questions.map((question) => exchangeFor(key, question));
  const answers = Object.fromEntries(exchanges.map((exchange) => [exchange.question, exchange.answer]));
  return {
    output: { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: { ...toolInput, answers } } },
    exchanges,
  };
}

function exchangeFor(key: OperatorKey, question: Question): Extract<OperatorExchange, { tool: "AskUserQuestion" }> {
  const asked = key.decisions.filter((candidate) => new RegExp(candidate.asks, "i").test(searchableText(question)));
  const answer = asked.length === 0 ? OFF_KEY_ANSWER : asked.map((decision) => decision.answer).join(" ");
  return { tool: "AskUserQuestion", question: question.question, decisions: asked.map((decision) => decision.id), answer };
}

function searchableText(question: Question): string {
  return [question.question, question.header ?? "", ...(question.options ?? []).map((option) => option.label ?? "")].join("\n");
}
