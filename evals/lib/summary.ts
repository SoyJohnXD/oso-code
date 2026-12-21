import type { RunRecord } from "./run-task.ts";

export type SummarizedRun = Pick<RunRecord, "task" | "outcome" | "tokens" | "cost_usd"> & Partial<Pick<RunRecord, "tokens_by_model" | "invalid" | "defects" | "scope" | "criteria" | "common_outcome">>;

export type Summary = Readonly<{
  runs: number;
  passed: number;
  common_passed: number;
  tokens_per_run: number | null;
  opus_share: number | null;
  share_by_model: Readonly<Record<string, number>> | null;
  cost_per_pass: number | null;
  defects_fixed: Readonly<Record<string, number>> | null;
  scope_passed: number;
  criteria_passed: Readonly<Record<string, number>> | null;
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

function shareByModel(runs: readonly SummarizedRun[]): Record<string, number> | null {
  const totals = new Map<string, number>();
  for (const [model, tokens] of runs.flatMap((record) => Object.entries(record.tokens_by_model ?? {}))) {
    totals.set(model, (totals.get(model) ?? 0) + tokens);
  }
  const total = [...totals.values()].reduce((sum, tokens) => sum + tokens, 0);
  if (total === 0) return null;
  return Object.fromEntries([...totals].map(([model, tokens]) => [model, tokens / total]));
}

function countState(runs: readonly SummarizedRun[], field: "defects" | "criteria", state: string): Record<string, number> | null {
  const reported = runs.flatMap((record) => {
    const states = record[field];
    return states === undefined || states === null ? [] : [Object.entries(states)];
  });
  if (reported.length === 0) return null;
  const counts: Record<string, number> = {};
  for (const [name, current] of reported.flat()) counts[name] = (counts[name] ?? 0) + (current === state ? 1 : 0);
  return counts;
}

export function summarizeRuns(allRuns: readonly SummarizedRun[], unreportedCostUsd: number): MeasurementSummary {
  const runs = allRuns.filter((record) => record.invalid === undefined);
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
    common_passed: runs.filter((record) => (record.common_outcome ?? record.outcome) === "pass").length,
    tokens_per_run: counted.length === 0 ? null : counted.reduce((sum, tokens) => sum + tokens, 0) / counted.length,
    opus_share: opusShare(runs),
    share_by_model: shareByModel(runs),
    cost_per_pass: passed === 0 ? null : spentUsd / passed,
    defects_fixed: countState(runs, "defects", "fixed"),
    scope_passed: runs.filter((record) => record.scope?.scope === "pass").length,
    criteria_passed: countState(runs, "criteria", "pass"),
  };
}

export function spreadOf(values: readonly number[]): Readonly<{ median: number; min: number; max: number }> | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  const median = Number.isInteger(middle) ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[Math.floor(middle)]!;
  return { median, min: sorted[0]!, max: sorted.at(-1)! };
}
