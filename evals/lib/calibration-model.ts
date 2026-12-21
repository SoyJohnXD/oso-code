import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export const CALL_LIMIT = 0.03;

export type IsolatedCall = Readonly<{ model: string; limitUsd: number; timeoutMs: number }>;

const CLASSIFIER_CALL: IsolatedCall = { model: "haiku", limitUsd: CALL_LIMIT, timeoutMs: 60_000 };

export function calibrationResult(stdout: string, status: number | null, call: IsolatedCall = CLASSIFIER_CALL) {
  let data;
  try {
    data = JSON.parse(stdout);
  } catch {
    data = null;
  }
  const cost = data?.total_cost_usd;
  const known = typeof cost === "number" && Number.isFinite(cost) && cost >= 0 ? cost : null;
  const models = Object.keys(data?.modelUsage ?? {});
  const model = models.length === 1 ? models[0] : undefined;
  const usage = model && data.modelUsage[model];
  const counts = [usage?.inputTokens, usage?.outputTokens, usage?.cacheReadInputTokens ?? 0, usage?.cacheCreationInputTokens ?? 0];
  const tokens = counts.every(value => Number.isSafeInteger(value) && value >= 0) ? counts.reduce((sum, value) => sum + value, 0) : null;
  const valid = known !== null && known <= call.limitUsd && tokens > 0 && status === 0 && data?.type === "result" && data.subtype === "success" && data.is_error === false
    && model?.startsWith(`claude-${call.model}-`) && typeof data.result === "string" && data.num_turns === 1;
  return {
    model: model ?? null, tokens, cost_usd: known,
    spend_bound_usd: known ?? call.limitUsd,
    raw: valid ? data.result as string : null,
  };
}

export function classifyMessage(prompt: string, token: string, bin?: string) {
  return askIsolated(prompt, token, CLASSIFIER_CALL, bin);
}

export function askIsolated(prompt: string, token: string, call: IsolatedCall, bin = process.env["OSO_EVAL_CLAUDE_BIN"] ?? "claude") {
  const dir = mkdtempSync(path.join(tmpdir(), "operator-calibration-"));
  try {
    const started = performance.now();
    const result = spawnSync(bin, [
      "-p", "--model", call.model, "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence",
      "--setting-sources", "", "--output-format", "json", "--max-budget-usd", String(call.limitUsd),
      "--system-prompt", "You are an isolated classifier. Return only the requested JSON object.",
    ], {
      cwd: dir, input: prompt, encoding: "utf8", timeout: call.timeoutMs, killSignal: "SIGKILL",
      env: { PATH: process.env["PATH"], HOME: dir, CLAUDE_CONFIG_DIR: path.join(dir, "config"), CLAUDE_CODE_OAUTH_TOKEN: token, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
    });
    return { ...calibrationResult(result.stdout, result.status, call), wall_ms: Math.round(performance.now() - started) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
