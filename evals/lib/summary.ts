import type { RunRecord } from "./run-task.ts";

export type SummarizedRun = Pick<RunRecord, "task" | "outcome" | "tokens" | "cost_usd"> & Partial<Pick<RunRecord, "tokens_by_model">>;

export type Summary = Readonly<{
  runs: number;
  passed: number;
  tokens_per_run: number | null;
  opus_share: number | null;
  cost_per_pass: number | null;
}>;

export type MeasurementSummary = Summary & Readonly<{ tasks: Readonly<Record<string, Summary>> }>;

const OPUS = "opus";

function opusShare(runs: readonly SummarizedRun[]): number | null {
  const byModel = runs.flatMap((record) => Object.entries(record.tokens_by_model ?? {}));
  const total = byModel.reduce((sum, [, tokens]) => sum + tokens, 0);
  if (total === 0) return null;
  const opus = byModel.filter(([model]) => model.includes(OPUS)).reduce((sum, [, tokens]) => sum + tokens, 0);
  return opus / total;
}

export function summarizeRuns(runs: readonly SummarizedRun[], unreportedCostUsd: number): MeasurementSummary {
  const tasks = [...new Set(runs.map((record) => record.task))];
  const spent = (own: readonly SummarizedRun[]) => own.reduce((sum, record) => sum + (record.cost_usd ?? unreportedCostUsd), 0);
  const perTask = tasks.map((task) => {
    const own = runs.filter((record) => record.task === task);
    return [task, summarize(own, spent(own))] as const;
  });
  return { ...summarize(runs, spent(runs)), tasks: Object.fromEntries(perTask) };
}

function summarize(runs: readonly SummarizedRun[], spentUsd: number): Summary {
  const passed = runs.filter((record) => record.outcome === "pass").length;
  const counted = runs.flatMap((record) => (record.tokens === null ? [] : [record.tokens]));
  return {
    runs: runs.length,
    passed,
    tokens_per_run: counted.length === 0 ? null : counted.reduce((sum, tokens) => sum + tokens, 0) / counted.length,
    opus_share: opusShare(runs),
    cost_per_pass: passed === 0 ? null : spentUsd / passed,
  };
}
