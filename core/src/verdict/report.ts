import { LAUNCH_ROUTES, type LaunchLog, type LaunchRecord, type LaunchRoute, openLaunches } from "./launch.ts";
import { armingsOf, isMarkerOf, type VerdictLog } from "./record.ts";
import { type TokenCounts, type UsageRecord, type UsageTotals, usageTotalsOf } from "./usage.ts";

export type RouteRow = Readonly<{ route: LaunchRoute; launches: number }>;

export type PendingLaunch = Readonly<{
  slice: string;
  route: LaunchRoute;
  child: string | null;
  model: string;
  time: string;
}>;

export type LaunchesRead = Readonly<{ log: LaunchLog; windowStart: number }>;

export type InlineShare = Readonly<{
  inline_launches: number;
  delegated_launches: number;
  inline_percent: number | null;
}>;

export type UsageMetrics = UsageTotals & Readonly<{ inline_share: InlineShare }>;

export type VerdictMetrics = Readonly<{
  active_slice: string | null;
  escalated_slices: number;
  launches_by_route: readonly RouteRow[];
  usage: UsageMetrics;
  pending_launches: readonly PendingLaunch[];
  skipped_lines: number;
}>;

export function verdictMetrics(
  log: VerdictLog,
  armedSlice: string | null,
  launchesRead: LaunchesRead,
  usageRecords: readonly UsageRecord[] = [],
): VerdictMetrics {
  const { everyArming } = armingsOf(log.entries);
  const launches = launchesRead.log.filter((entry) => entry.kind === "launch");
  return {
    active_slice: armedSlice,
    escalated_slices: everyArming.filter((arming) => arming.some((entry) => isMarkerOf("escalated", entry))).length,
    launches_by_route: routeRowsOf(launches),
    usage: { ...usageTotalsOf(usageRecords), inline_share: inlineShareOf(launches) },
    pending_launches: pendingLaunchesOf(launchesRead),
    skipped_lines: log.skippedLines,
  };
}

export function renderReportTable(metrics: VerdictMetrics): string {
  const rows: ReadonlyArray<readonly [string, readonly string[]]> = [
    ["active slice", [metrics.active_slice ?? "none — no slice is armed"]],
    ["escalated slices", [String(metrics.escalated_slices)]],
    ["launches by route", metrics.launches_by_route.map(routeRowText)],
    ["tokens by model", usageRowsText(metrics.usage.by_model.map((row) => [row.model, row]))],
    ["tokens by role", usageRowsText(metrics.usage.by_role.map((row) => [row.role, row]))],
    ["inline-written share", [inlineShareText(metrics.usage.inline_share)]],
    ["pending launches", pendingLaunchesText(metrics.pending_launches)],
    ["skipped lines", [String(metrics.skipped_lines)]],
  ];
  const labelWidth = Math.max(...rows.map(([label]) => label.length)) + 2;
  return rows
    .flatMap(([label, values]) => values.map((value, index) => `${(index === 0 ? label : "").padEnd(labelWidth)}${value}`))
    .map((line) => `${line}\n`)
    .join("");
}

function oneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function routeRowsOf(launches: readonly LaunchRecord[]): RouteRow[] {
  return LAUNCH_ROUTES.map((route) => ({ route, launches: launches.filter((launch) => launch.route === route).length }));
}

function inlineShareOf(launches: readonly LaunchRecord[]): InlineShare {
  const inline = launches.filter((launch) => launch.route === "inline").length;
  const delegated = launches.length - inline;
  return {
    inline_launches: inline,
    delegated_launches: delegated,
    inline_percent: launches.length === 0 ? null : oneDecimal((inline * 100) / launches.length),
  };
}

function usageRowsText(rows: readonly (readonly [string, TokenCounts])[]): string[] {
  if (rows.length === 0) return ["none — no usage recorded"];
  return rows.map(
    ([label, tokens]) =>
      `${label}: input ${tokens.input_tokens}, output ${tokens.output_tokens}, cache read ${tokens.cache_read_input_tokens}, cache write ${tokens.cache_creation_input_tokens}`,
  );
}

function inlineShareText({ inline_launches: inline, delegated_launches: delegated, inline_percent: percent }: InlineShare): string {
  if (percent === null) return "none — no launches recorded";
  return `${percent.toFixed(1)} % (${inline} inline, ${delegated} delegated launches)`;
}

function pendingLaunchesOf({ log, windowStart }: LaunchesRead): PendingLaunch[] {
  return openLaunches(log, windowStart).map(({ slice, route, child, model, time }) => ({ slice, route, child, model, time }));
}

function routeRowText(row: RouteRow): string {
  return `${row.route}: ${row.launches} ${row.launches === 1 ? "launch" : "launches"}`;
}

function pendingLaunchesText(pending: readonly PendingLaunch[]): string[] {
  if (pending.length === 0) return ["none"];
  return pending.map(({ slice, route, child, model, time }) => {
    const childText = child === null ? "no child id" : `child ${child}`;
    return `${slice}: ${route}, ${childText}, ${model}, launched ${time}`;
  });
}
