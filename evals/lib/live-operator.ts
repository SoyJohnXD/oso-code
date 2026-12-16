import { appendFileSync, existsSync, mkdirSync, readFileSync, rmdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CALL_LIMIT, classifyMessage } from "./calibration-model.ts";
import { classifierPrompt } from "./semantic-classifier.ts";
import { operatorReply, semanticInput } from "./semantic-operator.ts";
import type { OperatorKey } from "./operator.ts";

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

export function liveAnswer(key: OperatorKey, channel: "turn" | "question", text: string, history: ReadonlySet<string>, dir: string, bin: string, token: string | undefined) {
  const input = semanticInput(key, channel, text, [...history]);
  const lock = path.join(dir, "classifying");
  const log = path.join(dir, OPERATOR_COSTS);
  try {
    mkdirSync(lock);
    try {
      const usage = operatorUsage(dir);
      if (usage.failed || !token) throw new Error("operator unavailable");
      const { interpretation, answered, reply } = operatorReply(key, input, () => {
        if ((usage.calls + 1) * CALL_LIMIT > OPERATOR_LIMIT) throw new Error("operator budget exhausted");
        appendFileSync(log, JSON.stringify({ reserve_usd: CALL_LIMIT }) + "\n", { mode: 0o600 });
        const result = classifyMessage(classifierPrompt(input), token, bin);
        appendFileSync(log, JSON.stringify(result) + "\n");
        if (!result.raw || result.model !== "claude-haiku-5-5") throw new Error("invalid operator result");
        return result.raw;
      });
      const consulted = interpretation.consulted.filter(id => answered.includes(id));
      const proposed = interpretation.proposed.filter(id => answered.includes(id));
      return { decisions: answered, consulted, proposed, reply };
    } finally {
      rmdirSync(lock);
    }
  } catch {
    writeFileSync(path.join(dir, FAILURE), "failed");
    throw new Error("semantic operator failed");
  }
}
