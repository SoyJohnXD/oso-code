import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import path from "node:path";
import { CALL_LIMIT, classifyMessage } from "./calibration-model.ts";
import { correctionOf, type ListExchange, notedPrompt, parseNoted } from "./decided-input.ts";
import { classifierPrompt } from "./semantic-classifier.ts";
import { operatorReply, semanticInput } from "./semantic-operator.ts";
import { answeredDecisions, answerToolCall, withHeader, type OperatorKey } from "./operator.ts";

export const OPERATOR_COSTS = "operator-costs.jsonl";
export const OPERATOR_LIMIT = 24 * CALL_LIMIT;
const FAILURE = "operator-failed";

export function operatorUsage(dir: string) {
  const file = path.join(dir, OPERATOR_COSTS);
  const lines = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean) : [];
  const calls = lines.map(line => JSON.parse(line));
  const pending = calls.length % 2;
  const completed = calls.filter((_, i) => i % 2 === 1);
  return {
    calls: completed.length + pending,
    spend_bound_usd: completed.reduce((sum, call) => sum + call.spend_bound_usd, pending * CALL_LIMIT),
    wall_ms: completed.reduce((sum, call) => sum + call.wall_ms, 0),
    tokens: completed.reduce((sum, call) => sum + (call.tokens ?? 0), 0),
    failed: !!pending || existsSync(path.join(dir, FAILURE)),
  };
}

type OperatorHost = Readonly<{ dir: string; bin: string; token: string }>;

export function liveAnswer(key: OperatorKey, channel: "turn" | "question", text: string, history: ReadonlySet<string>, host: OperatorHost) {
  const input = semanticInput(key, channel, text, [...history]);
  return orFailTheRun(host, () => {
    const { interpretation, answered, reply } = operatorReply(key, input, () => askOperatorModel(classifierPrompt(input), host));
    const consulted = interpretation.consulted.filter(id => answered.includes(id));
    const proposed = interpretation.proposed.filter(id => answered.includes(id));
    return { decisions: answered, consulted, proposed, reply };
  });
}

export function liveTurn(key: OperatorKey, text: string, log: readonly ListExchange[], history: ReadonlySet<string>, host: OperatorHost) {
  const items = key.brought;
  if (items === undefined || log.some(({ corrected }) => corrected)) return liveAnswer(key, "turn", text, history, host);
  const { noted, asksReview } = orFailTheRun(host, () => parseNoted(askOperatorModel(notedPrompt(items, text), host), items));
  if (!asksReview) return { ...liveAnswer(key, "turn", text, history, host), noted };
  return { ...correctionOf(key, noted), consulted: [], proposed: [], noted, corrected: true };
}

function askOperatorModel(prompt: string, { dir, bin, token }: OperatorHost): string {
  const log = path.join(dir, OPERATOR_COSTS);
  const usage = operatorUsage(dir);
  if (usage.failed || !token) throw new Error("operator unavailable");
  if ((usage.calls + 1) * CALL_LIMIT > OPERATOR_LIMIT) throw new Error("operator budget exhausted");
  appendFileSync(log, JSON.stringify({ reserve_usd: CALL_LIMIT }) + "\n", { mode: 0o600 });
  const result = classifyMessage(prompt, token, bin);
  appendFileSync(log, JSON.stringify(result) + "\n");
  if (!result.raw || result.model !== "claude-haiku-5-5") throw new Error("invalid operator result");
  return result.raw;
}

function orFailTheRun<Answer>({ dir }: OperatorHost, answer: () => Answer): Answer {
  try {
    return answer();
  } catch (cause) {
    writeFileSync(path.join(dir, FAILURE), cause instanceof Error ? cause.message : "failed");
    throw new Error("semantic operator failed", { cause });
  }
}

export function operatorEndpoint(dir: string): string {
  return process.platform === "win32" ? `\\\\.\\pipe\\${path.basename(dir)}` : path.join(dir, "ask.sock");
}

export function startOperator(operator: { key: OperatorKey; dir: string; logFile: string }, bin: string, token: string): Promise<Server> {
  const { key, dir, logFile } = operator;
  const server = createServer({ allowHalfOpen: true }, socket => {
    let request = "";
    socket.setEncoding("utf8");
    socket.on("error", () => writeFileSync(path.join(dir, FAILURE), "connection failed"));
    socket.on("data", chunk => { request += chunk; });
    socket.on("end", () => {
      try {
        const { tool_name, tool_input } = JSON.parse(request);
        if (!["AskUserQuestion", "ExitPlanMode"].includes(tool_name)) throw new Error("unknown operator tool");
        const history = new Set(answeredDecisions(logFile));
        const { output, exchanges } = answerToolCall(key, tool_name, tool_input, history, (_, asked) => {
          const { question } = asked;
          const { reply, ...raised } = liveAnswer(key, "question", withHeader(asked), history, { dir, bin, token });
          for (const id of raised.decisions) history.add(id);
          return { tool: "AskUserQuestion", question, answer: reply, ...raised };
        });
        for (const exchange of exchanges) appendFileSync(logFile, JSON.stringify(exchange) + "\n");
        socket.end(JSON.stringify(output));
      } catch {
        writeFileSync(path.join(dir, FAILURE), "question failed");
        socket.end(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "Operator unavailable. Stop." } }));
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(operatorEndpoint(dir), () => resolve(server));
  });
}
