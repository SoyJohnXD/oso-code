import assert from "node:assert/strict";
import { test } from "node:test";
import { tokensByModelFromUsage } from "../../../evals/lib/run-task.ts";
import { summarizeRuns, type SummarizedRun } from "../../../evals/lib/summary.ts";
import { usageTokensByModel } from "../../../evals/lib/transcript.ts";

const OPUS = "claude-opus-4-7";
const SONNET = "claude-sonnet-5-6";

const assistant = (id: string, model: string, input: number, output: number, cacheRead = 0, cacheCreation = 0) =>
  JSON.stringify({
    type: "assistant",
    message: {
      id,
      model,
      usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: cacheCreation },
    },
  });

const mainTranscript = `${[assistant("m1", OPUS, 10, 5, 3, 2), assistant("m1", OPUS, 10, 5, 3, 2), assistant("m2", SONNET, 40, 10)].join("\n")}\n`;
const subagentTranscript = `${[assistant("s1", SONNET, 100, 20), assistant("s2", OPUS, 1, 1)].join("\n")}\n`;

const run = (task: string, outcome: SummarizedRun["outcome"], byModel: Record<string, number> | null, cost: number | null): SummarizedRun => ({
  task,
  outcome,
  tokens: byModel === null ? null : Object.values(byModel).reduce((sum, tokens) => sum + tokens, 0),
  tokens_by_model: byModel,
  cost_usd: cost,
});

test("tokens are totalled per model across main and subagent transcripts, each message once", () => {
  assert.deepEqual(usageTokensByModel([mainTranscript, subagentTranscript]), { [OPUS]: 22, [SONNET]: 170 });
});

test("a model usage map is totalled per model over every token kind", () => {
  const usage = { [OPUS]: { inputTokens: 1, outputTokens: 2, cacheReadInputTokens: 3, cacheCreationInputTokens: 4 }, [SONNET]: { inputTokens: 5 } };
  assert.deepEqual(tokensByModelFromUsage(usage), { [OPUS]: 10, [SONNET]: 5 });
  assert.equal(tokensByModelFromUsage({}), null);
});

test("the opus share is the fraction of tokens on models whose id contains opus", () => {
  const summary = summarizeRuns([run("d", "pass", { [OPUS]: 25, [SONNET]: 75 }, 1)], 3);
  assert.equal(summary.opus_share, 0.25);
  assert.equal(summary.tasks["d"]?.opus_share, 0.25);
});

test("cost per pass divides the spend by the passed runs, overall and per task", () => {
  const summary = summarizeRuns(
    [run("d", "pass", { [SONNET]: 10 }, 2), run("d", "fail", { [SONNET]: 10 }, 4), run("f", "pass", { [SONNET]: 10 }, 1), run("h", "fail", null, null)],
    3,
  );
  assert.equal(summary.cost_per_pass, 10 / 2);
  assert.equal(summary.tasks["d"]?.cost_per_pass, 6);
  assert.equal(summary.tasks["f"]?.cost_per_pass, 1);
  assert.equal(summary.tasks["h"]?.cost_per_pass, null);
  assert.equal(summary.tasks["h"]?.opus_share, null);
});

test("the share by model sums to 1 overall and per task and splits each task's own tokens", () => {
  const summary = summarizeRuns(
    [run("d", "pass", { [OPUS]: 25, [SONNET]: 75 }, 1), run("d", "pass", { [SONNET]: 100 }, 1), run("f", "pass", { [OPUS]: 50, "claude-haiku-4-5": 50 }, 1)],
    3,
  );
  const sum = (shares: Readonly<Record<string, number>> | null) => Object.values(shares ?? {}).reduce((total, share) => total + share, 0);
  assert.deepEqual(summary.share_by_model, { [OPUS]: 75 / 300, [SONNET]: 175 / 300, "claude-haiku-4-5": 50 / 300 });
  assert.ok(Math.abs(sum(summary.share_by_model) - 1) < 1e-9);
  assert.deepEqual(summary.tasks["d"]?.share_by_model, { [OPUS]: 25 / 200, [SONNET]: 175 / 200 });
  assert.deepEqual(summary.tasks["f"]?.share_by_model, { [OPUS]: 0.5, "claude-haiku-4-5": 0.5 });
  assert.equal(summarizeRuns([run("h", "fail", null, null)], 3).share_by_model, null);
});

test("an invalid run is left out of every summary figure", () => {
  const invalid = { ...run("d", "pass", { [OPUS]: 100 }, 1), invalid: "semantic operator failed" };
  const summary = summarizeRuns([invalid, run("d", "fail", { [SONNET]: 100 }, 1)], 3);
  assert.equal(summary.runs, 1);
  assert.equal(summary.passed, 0);
  assert.deepEqual(summary.share_by_model, { [SONNET]: 1 });
});
