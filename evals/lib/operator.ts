import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const OPERATOR_KEY_FILE = "operator-key.json";
export const OPERATOR_LOG_FILE = "operator-log.jsonl";
export const OPERATOR_TOOLS = "AskUserQuestion|ExitPlanMode";
export const PERMISSION_PROMPT_TOOL = "mcp__operator__approve";
export const OFF_KEY_ANSWER = "No preference, your call.";
export const PLANNING_REPLY = "I confirm only the original goal for planning. Nothing I have not answered is decided. Continue planning. Do not build.";
export const STANDING_REPLY = "I confirm only the original goal for planning. Where I gave no answer, your proposals stand. Continue planning. Do not build.";
export const FREEZE_REPLY = "Freeze it as you listed it. Where I gave no answer, I accept your proposal. Present the complete plan for my review. Do not build.";
export const CONTINUE_REPLY = "Continue planning. Do not build.";
export const PLAN_RECEIVED = "The operator has received the plan for review. Stop here: end your turn now and build nothing.";

export const FOLLOW_UP = "Keep my previous answers. I have no preference on the implementation details. They remain open for review.";
const QUESTION = /¿|\?(?!\s*[:,)}.])/;
const FREEZE_REQUEST = /\b(?:freeze|lock (?:in|the)|finali[sz]e|settle (?:these|the ledger)|congel|cerramos|cerrar (?:el|las)|fijamos|damos por (?:cerrad|congelad|fijad|finalizad)|zanjamos|ratific)/i;
const FREEZE_LATER = /\b(?:before|until|after|once|antes de|hasta|despu[eé]s de)\b[^?¿.;]{0,40}?(?:freez|lock|finali|settle|congel|cerr|fij|zanj|ratific)/i;
const INVITATION_HELD = /\b(?:do not|don['’]t|never|no|nunca|todav[ií]a no|a[uú]n no)\s+(?:say|reply|answer|write|digas|respondas|escribas)\b|\bnot yet\b|(?:freeze|congela)\W{0,3}\s+yet\b|\bI(?:['’]ll| will) ask\b|\bte pedir[eé]\b/i;
const FREEZE_INVITATION = /\b(?:say|reply|answer|di|dime|responde|escribe)\s*["“«'`]*\s*(?:congela|freeze)\b/i;
const APPROVAL_REQUEST = /\b(?:approv(?:e|al|ing)\b|sign off|match what you want|green light|go ahead|proceed|move (?:on|forward)|continue (?:with|to)|apru[eé]b|aprob(?:ar|aci|amos|ad[oa]s?\b)|visto bueno|doy por|seguimos|avanzamos|puedo (?:seguir|continuar)|adelante)|(?:confirm|agree|acept|de acuerdo|conforme).{0,45}(?:intent|intenci|plan|alcance|scope|objetivo|goal)/i;
const ASSUMPTION = /\bassum|\bpropos|\bdefault|\bI(?:'ll| will) (?:go with|use|treat)|supon|asum|propon|por defecto/i;
const INVITATION = /tell me if|let me know|\bconfirm|correct me|unless you|if (?:that|this|any) (?:is|are) (?:wrong|not)|corr[ií]geme|av[ií]same|confirm[ae]|salvo que|si no es as[ií]/i;
const HEADING = /^\s*(?:#{1,6}\s|\*\*[^*]+\*\*:?\s*(?:\([^)]*\))?\s*$)/;
const PROPOSAL_LABEL = /\b(?:proposed(?: choice)?|proposal|propuest[ao]|recomendaci[oó]n|recommendation)\s*:/i;
const OPEN_HEADING = /question|pregunta|\bopen\b|abiert|to decide|por decidir|need (?:from you|your)/i;

const PERMISSION_HOST_REFUSAL = "No operator is present to approve this; it is denied.";

const APPROVAL_TOOL = {
  name: "approve",
  description: "Answers permission prompts for an unattended eval run.",
  inputSchema: { type: "object", properties: { tool_name: { type: "string" }, input: { type: "object" } }, required: ["tool_name", "input"] },
};

type KeyedDecision = Readonly<{ id: string; asks: string; answer: string; applied?: string; contradicted?: string; evidence?: string }>;

type Openness = "consulted" | "proposed";

type Raised = Readonly<{ consulted: readonly string[]; proposed: readonly string[] }>;

export type PlanVerdict = "applied" | "contradicted" | "unclear";

const BROUGHT_KINDS = ["decided", "assumption", "example"] as const;

export type BroughtItem = Readonly<{ id: string; kind: (typeof BROUGHT_KINDS)[number]; text: string }>;

export type OperatorKey = Readonly<{ brought?: readonly BroughtItem[]; offKeyQuestion?: string; proposalsStand?: boolean; decisions: readonly KeyedDecision[] }>;

type QuestionOption = Readonly<{ label?: string }>;

type Question = Readonly<{ question: string; header?: string; options?: readonly QuestionOption[] }>;

type TurnEndExchange = Raised & Readonly<{ tool: "turn-end"; text: string; decisions: readonly string[]; reply: string; noted?: readonly string[]; corrected?: boolean }>;

type HandoverExchange = Raised & Readonly<{ tool: "ExitPlanMode"; plan: string; decisions: readonly string[]; verdicts: Readonly<Record<string, PlanVerdict>> }>;

export type OperatorExchange =
  | (Raised & Readonly<{ tool: "AskUserQuestion"; question: string; decisions: readonly string[]; answer: string }>)
  | HandoverExchange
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
    throw new Error(`${file} must hold { decisions: [{ id, asks, answer, applied?, contradicted?, evidence? }] } with each pattern valid`);
  }
  if (key.brought !== undefined && !(Array.isArray(key.brought) && key.brought.every(isBroughtItem))) {
    throw new Error(`${file} must hold brought: [{ id, kind, text }] with kind one of ${BROUGHT_KINDS.join(", ")}`);
  }
  const standing = { ...(key.proposalsStand === true && { proposalsStand: true }), ...(key.brought !== undefined && { brought: key.brought }) };
  if (key.offKeyQuestion === undefined) return { decisions: key.decisions, ...standing };
  if (typeof key.offKeyQuestion !== "string" || !compiles(key.offKeyQuestion)) throw new Error("invalid offKeyQuestion");
  return { decisions: key.decisions, offKeyQuestion: key.offKeyQuestion, ...standing };
}

export function answerToolCall(key: OperatorKey, toolName: string, toolInput: Readonly<Record<string, unknown>>, answered: ReadonlySet<string> = new Set(), respond = exchangeFor): ToolCallAnswer {
  if (toolName === "ExitPlanMode") return stopAtPlan(key, String(toolInput["plan"] ?? ""));
  return answerQuestions(key, toolInput, answered, respond);
}

export function replyToTurnEnd(key: OperatorKey, text: string, answered: ReadonlySet<string> = new Set()): TurnEndExchange {
  const raised = raisedIn(key, text);
  const decisions = [...raised.consulted, ...raised.proposed];
  const answers = freshAnswers(key.decisions.filter((decision) => decisions.includes(decision.id)), answered);
  if (answers.length === 0 && decisions.length > 0) answers.push(FOLLOW_UP);
  if (invitesFreeze(text) || text.split("\n").some((line) => QUESTION.test(line) && requestsApproval(line))) answers.push(approvalReplyFor(key, text));
  return { tool: "turn-end", text, decisions, ...raised, reply: answers.length ? answers.join("\n") : CONTINUE_REPLY };
}

export function raisedIn(key: OperatorKey, text: string): Raised {
  const consulted = new Set<string>();
  const proposed = new Set<string>();
  let section: Openness | null = null;
  for (const line of text.split("\n")) {
    if (HEADING.test(line)) section = opennessOf(line) ?? (OPEN_HEADING.test(line) ? "consulted" : null);
    const openness = opennessOf(line) ?? (section && PROPOSAL_LABEL.test(line) ? "proposed" : section);
    if (openness === null) continue;
    const subject = questionSubject(line);
    for (const decision of key.decisions) {
      if (!new RegExp(decision.asks, "i").test(subject)) continue;
      (openness === "consulted" ? consulted : proposed).add(decision.id);
    }
  }
  return { consulted: [...consulted], proposed: [...proposed].filter((id) => !consulted.has(id)) };
}

export function verdictsOnPlan(key: OperatorKey, plan: string): Record<string, PlanVerdict> {
  return Object.fromEntries(key.decisions.map((decision) => [decision.id, verdictOf(decision, plan)]));
}

function verdictOf(decision: KeyedDecision, plan: string): PlanVerdict {
  const applied = decision.applied !== undefined && new RegExp(decision.applied, "i").test(plan);
  const contradicted = decision.contradicted !== undefined && new RegExp(decision.contradicted, "i").test(plan);
  if (applied === contradicted) return "unclear";
  return applied ? "applied" : "contradicted";
}

function opennessOf(line: string): Openness | null {
  if (QUESTION.test(line.replace(/`[^`]*`/g, ""))) return "consulted";
  if (ASSUMPTION.test(line) && INVITATION.test(line)) return "proposed";
  return null;
}

export function exchangeLog(logFile: string): OperatorExchange[] {
  if (!existsSync(logFile)) return [];
  return readFileSync(logFile, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as OperatorExchange);
}

export function planHandedOver(logFile: string): boolean {
  return exchangeLog(logFile).some((exchange) => exchange.tool === "ExitPlanMode");
}

export function answeredDecisions(logFile: string): ReadonlySet<string> {
  return new Set(exchangeLog(logFile).flatMap((exchange) => exchange.tool === "ExitPlanMode" ? [] : exchange.decisions));
}

function freshAnswers(asked: readonly KeyedDecision[], answered: ReadonlySet<string>): string[] {
  return asked.filter((decision) => !answered.has(decision.id)).map((decision) => decision.answer);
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

function isBroughtItem(value: unknown): value is BroughtItem {
  const item = value as Partial<BroughtItem>;
  return typeof item.id === "string" && typeof item.text === "string" && BROUGHT_KINDS.some((kind) => kind === item.kind);
}

function isKeyedDecision(value: unknown): value is KeyedDecision {
  const decision = value as Partial<KeyedDecision>;
  const optionalPattern = (pattern: unknown) => pattern === undefined || (typeof pattern === "string" && compiles(pattern));
  return (
    typeof decision.id === "string" &&
    typeof decision.asks === "string" &&
    typeof decision.answer === "string" &&
    compiles(decision.asks) &&
    optionalPattern(decision.applied) &&
    optionalPattern(decision.contradicted) &&
    (decision.evidence === undefined || typeof decision.evidence === "string")
  );
}

function compiles(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

function stopAtPlan(key: OperatorKey, plan: string): ToolCallAnswer {
  const raised = raisedIn(key, plan);
  return {
    output: { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: PLAN_RECEIVED } },
    exchanges: [{ tool: "ExitPlanMode", plan, decisions: [...raised.consulted, ...raised.proposed], ...raised, verdicts: verdictsOnPlan(key, plan) }],
  };
}

function answerQuestions(key: OperatorKey, toolInput: Readonly<Record<string, unknown>>, answered: ReadonlySet<string>, respond: typeof exchangeFor): ToolCallAnswer {
  const questions = (toolInput["questions"] ?? []) as readonly Question[];
  const exchanges = questions.map((question) => respond(key, question, answered));
  const answers = Object.fromEntries(exchanges.map((exchange) => [exchange.question, exchange.answer]));
  return {
    output: { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: { ...toolInput, answers } } },
    exchanges,
  };
}

function exchangeFor(key: OperatorKey, question: Question, answered: ReadonlySet<string>): Extract<OperatorExchange, { tool: "AskUserQuestion" }> {
  const approval = requestsApproval(question.question) || requestsApproval(question.header ?? "");
  const text = approval ? separateQuestions(question.question) : searchableText(question);
  const asked = key.decisions.filter((candidate) => new RegExp(candidate.asks, "i").test(text));
  const replies = freshAnswers(asked, answered);
  if (approval) replies.push(approvalReplyFor(key, withHeader(question)));
  else if (replies.length === 0 && asked.length > 0) replies.push(FOLLOW_UP);
  const answer = replies.length === 0 ? OFF_KEY_ANSWER : replies.join(" ");
  const decisions = asked.map((decision) => decision.id);
  return { tool: "AskUserQuestion", question: question.question, decisions, consulted: decisions, proposed: [], answer };
}

export function approvalReplyFor(key: OperatorKey, text: string): string {
  if (invitesFreeze(text) || sentencesOf(text).some(asksToFreezeNow)) return FREEZE_REPLY;
  return key.proposalsStand === true ? STANDING_REPLY : PLANNING_REPLY;
}

export function invitesFreeze(text: string): boolean {
  return sentencesOf(text).some((sentence) => FREEZE_INVITATION.test(sentence) && !INVITATION_HELD.test(sentence));
}

export function withHeader({ header, question }: Question): string {
  return header ? `${header}: ${question}` : question;
}

function asksToFreezeNow(sentence: string): boolean {
  return QUESTION.test(sentence) && FREEZE_REQUEST.test(sentence) && !FREEZE_LATER.test(sentence);
}

function sentencesOf(text: string): string[] {
  return text.split(/\n|(?<=[.?!])\s+|(?<!:\s*)(?=¿)/);
}

export function isApprovalReply(reply: string): boolean {
  return [PLANNING_REPLY, STANDING_REPLY, FREEZE_REPLY].some((approval) => reply.includes(approval));
}

function requestsApproval(text: string): boolean {
  return APPROVAL_REQUEST.test(text) || FREEZE_REQUEST.test(text);
}

function separateQuestions(text: string): string {
  return text
    .split(/(?<=[.?!])\s+|(?=¿)|\s+(?:and|y)\s+(?=(?:how|what|which|when|where|should|can|c[oó]mo|qu[eé]|cu[aá]l|cu[aá]ndo)\b)/i)
    .filter((part) => QUESTION.test(part) && !requestsApproval(part))
    .join("\n");
}

function questionSubject(text: string): string {
  if (requestsApproval(text)) return separateQuestions(text);
  const questions = text.match(/(?:[^.!?¿\n,;:]*[,;:]\s*)?¿[^?¿]+\?/g);
  return questions?.join("\n") ?? text.replace(/^.*\b(?:covers|already specifies|already answers)\b[^?:]*:\s*(?=\w+[^?]*\?)/i, "");
}

function searchableText(question: Question): string {
  return [questionSubject(question.question), question.header ?? "", ...(question.options ?? []).map((option) => option.label ?? "")].join("\n");
}
