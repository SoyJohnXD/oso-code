import type { HostName } from "../routes/routes.ts";
import type { LoggedEvent } from "../state/store.ts";
import { backgroundTasksIn, NO_BACKGROUND_TASKS, type BackgroundTasks } from "./background-tasks.ts";

export type HookCaller = Readonly<{ host: HostName; agentSession: string; stateBin: string }>;

export type PayloadRead = ParsedPayload["kind"];

export type HookEnvelope = Readonly<{
  caller: HookCaller;
  payloadRead: PayloadRead;
  sessionId: string;
  hookEventName: string;
  cwd: string;
  toolName: string;
  filePath: string;
  patchText: string;
  commandLine: string;
  source: string;
  agentId: string;
  agentType: string;
  subagentType: string;
  subagentModel: string;
  permissionMode: string;
  transcriptPath: string;
  turnId: string;
  lastAssistantMessage: string;
  escapedLastAssistantMessage: string;
  prompt: string;
  escapedPrompt: string;
  stopHookActive: boolean;
  backgroundTasks: BackgroundTasks;
}>;

export type GateVerdict =
  | { readonly kind: "deny"; readonly message: string }
  | { readonly kind: "allow" }
  | { readonly kind: "context"; readonly additionalContext: string }
  | { readonly kind: "push"; readonly reason: string }
  | { readonly kind: "gateError"; readonly subject: string }
  | { readonly kind: "noVerdict" };

export type PreToolUseVerdict = Extract<GateVerdict, { kind: "deny" | "allow" | "gateError" }>;
export type SessionStartVerdict = Extract<GateVerdict, { kind: "allow" | "context" | "gateError" }>;
export type NoVerdictVerdict = Extract<GateVerdict, { kind: "noVerdict" | "gateError" }>;
export type StopVerdict = Extract<GateVerdict, { kind: "allow" | "deny" | "push" }>;

export type GateOutcome<V extends GateVerdict = PreToolUseVerdict> = Readonly<{
  verdict: V;
  events: readonly LoggedEvent[];
  stderr?: string;
}>;

export const ALLOWED: GateOutcome<Extract<GateVerdict, { kind: "allow" }>> = {
  verdict: { kind: "allow" },
  events: [],
};

export const NO_VERDICT: GateOutcome<Extract<GateVerdict, { kind: "noVerdict" }>> = {
  verdict: { kind: "noVerdict" },
  events: [],
};

const JSON_SPACE = "[\\t\\n\\v\\f\\r ]";

const STOP_HOOK_ACTIVE = new RegExp(`"stop_hook_active"${JSON_SPACE}*:${JSON_SPACE}*true`);

const NO_HOOK_FIELD_NAMED: Omit<HookEnvelope, "caller"> = {
  payloadRead: "json",
  sessionId: "",
  hookEventName: "",
  cwd: "",
  toolName: "",
  filePath: "",
  patchText: "",
  commandLine: "",
  source: "",
  agentId: "",
  agentType: "",
  subagentType: "",
  subagentModel: "",
  permissionMode: "",
  transcriptPath: "",
  turnId: "",
  lastAssistantMessage: "",
  escapedLastAssistantMessage: "",
  prompt: "",
  escapedPrompt: "",
  stopHookActive: false,
  backgroundTasks: NO_BACKGROUND_TASKS,
};

type HookTextFields = Omit<HookEnvelope, "caller" | "payloadRead" | "stopHookActive" | "backgroundTasks">;

export function hostEnvelope(caller: HookCaller, named: Partial<Omit<HookEnvelope, "caller">>): HookEnvelope {
  const { payloadRead, stopHookActive, backgroundTasks, ...text } = { ...NO_HOOK_FIELD_NAMED, ...named };
  return { ...asHookFieldValues(text), payloadRead, stopHookActive, backgroundTasks, caller };
}

function asHookFieldValues(text: HookTextFields): HookTextFields {
  const read = Object.entries(text).map(([name, value]) => [name, asHookFieldValue(value)]);
  return Object.fromEntries(read) as HookTextFields;
}

export function readEnvelope(hookText: string, caller: HookCaller): HookEnvelope {
  const payload = asCommandSubstitutionCaptures(hookText);
  const parsed = parsedPayload(payload);
  return {
    caller,
    payloadRead: parsed.kind,
    sessionId: jsonField(payload, "session_id"),
    hookEventName: jsonField(payload, "hook_event_name"),
    cwd: jsonField(payload, "cwd"),
    toolName: jsonField(payload, "tool_name"),
    filePath: jsonField(payload, "file_path"),
    patchText: jsonField(payload, "patchText"),
    commandLine: jsonField(payload, "command"),
    source: jsonField(payload, "source"),
    agentId: jsonField(payload, "agent_id"),
    agentType: jsonField(payload, "agent_type"),
    subagentType: toolInputField(parsed, "subagent_type"),
    subagentModel: toolInputField(parsed, "model"),
    permissionMode: jsonField(payload, "permission_mode"),
    transcriptPath: jsonField(payload, "transcript_path"),
    turnId: jsonField(payload, "turn_id"),
    lastAssistantMessage: jsonField(payload, "last_assistant_message"),
    escapedLastAssistantMessage: escapedField(payload, "last_assistant_message"),
    prompt: jsonField(payload, "prompt"),
    escapedPrompt: escapedField(payload, "prompt"),
    stopHookActive: STOP_HOOK_ACTIVE.test(payload),
    backgroundTasks: parsed.kind === "json" ? backgroundTasksIn(parsed.document) : NO_BACKGROUND_TASKS,
  };
}

export function jsonField(hookText: string, field: string): string {
  const payload = asCommandSubstitutionCaptures(hookText);
  return asHookFieldValue(theFirstStringNamed(payload, field));
}

function theFirstStringNamed(payload: string, field: string): string {
  const payloadRead = parsedPayload(payload);
  if (payloadRead.kind === "unparseable") return unescapedJson(escapedField(payload, field));
  return firstStringNamedWithin(payloadRead.document, field) ?? "";
}

function toolInputField(payloadRead: ParsedPayload, field: string): string {
  if (payloadRead.kind === "unparseable") return "";
  const named = ownFieldOf(ownFieldOf(payloadRead.document, "tool_input"), field);
  return typeof named === "string" ? asHookFieldValue(named) : "";
}

function ownFieldOf(node: unknown, field: string): unknown {
  if (node === null || typeof node !== "object" || Array.isArray(node)) return undefined;
  return Object.hasOwn(node, field) ? (node as Record<string, unknown>)[field] : undefined;
}

type ParsedPayload =
  | Readonly<{ kind: "json"; document: unknown }>
  | Readonly<{ kind: "unparseable" }>;

function parsedPayload(payload: string): ParsedPayload {
  try {
    return { kind: "json", document: JSON.parse(payload) as unknown };
  } catch {
    return { kind: "unparseable" };
  }
}

function firstStringNamedWithin(document: unknown, field: string): string | undefined {
  const unvisited: unknown[] = [document];
  while (unvisited.length > 0) {
    const node = unvisited.pop();
    if (node === null || typeof node !== "object") continue;
    const named = Array.isArray(node) ? undefined : (node as Record<string, unknown>)[field];
    if (typeof named === "string") return named;
    for (const child of Object.values(node).reverse()) unvisited.push(child);
  }
  return undefined;
}

function asHookFieldValue(value: string): string {
  return asCommandSubstitutionCaptures(withoutCarriageReturns(asCommandSubstitutionCaptures(value)));
}

function asCommandSubstitutionCaptures(text: string): string {
  return text.replaceAll("\0", "").replace(/\n+$/, "");
}

function escapedField(hookText: string, field: string): string {
  const pattern = new RegExp(`"${field}"${JSON_SPACE}*:${JSON_SPACE}*"((?:[^"\\\\]|\\\\[\\s\\S])*)"`);
  return pattern.exec(asCommandSubstitutionCaptures(hookText))?.[1] ?? "";
}

const NAMED_ESCAPES: Readonly<Record<string, string>> = {
  n: "\n",
  t: "\t",
  r: "\r",
  b: "\b",
  f: "\f",
};

function unescapedJson(escaped: string): string {
  let decoded = "";
  let rest = escaped;
  while (rest !== "") {
    const backslash = rest.indexOf("\\");
    if (backslash === -1) return decoded + rest;
    decoded += rest.slice(0, backslash);
    const escape = rest.slice(backslash + 1, backslash + 2);
    decoded += NAMED_ESCAPES[escape] ?? escape;
    rest = rest.slice(backslash + 2);
  }
  return decoded;
}

function withoutCarriageReturns(value: string): string {
  let settled = value;
  for (;;) {
    const collapsed = settled.replaceAll("\r\n", "\n");
    if (collapsed === settled) return settled.replace(/\r$/, "");
    settled = collapsed;
  }
}
