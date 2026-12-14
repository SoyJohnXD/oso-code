import { RECORDED_VERDICTS, type RecordedVerdict } from "./grammar.ts";
import { jsonObjectOf } from "../state/store.ts";
import { type ApplierDoneRecord, type IntegrationVerifierTier, LAUNCH_RISKS, LAUNCH_ROUTES, type LaunchLog, type LaunchRecord, type LaunchRisk, type LaunchRoute, launchesSinceArming } from "./launch.ts";
import {
  armingsOf,
  isMarkerOf,
  isRecheckPass,
  isVerifierRecord,
  type Marker,
  newestArmingOf,
  type VerdictLog,
  type VerdictLogEntry,
  type VerdictRecord,
  VERIFY_GREEN_UNRECEIPTED,
} from "./record.ts";
import { type TokenCounts, type UsageRecord, type UsageTotals, usageTotalsOf } from "./usage.ts";
import { isBatchSize, type WaveRecord } from "./wave.ts";

export type UnreceiptedGreen = Readonly<{ session: string }>;

export type IntegrationRed = Readonly<{ session: string; time: number }>;

export type GreensRead =
  | Readonly<{ kind: "read"; greens: readonly UnreceiptedGreen[]; integrationReds: readonly IntegrationRed[] }>
  | Readonly<{ kind: "omitted"; reason: string }>;

export type ModelVerdicts = Readonly<{ model: string | null } & Record<RecordedVerdict, number>>;

export type ApplierRow = Readonly<{
  risk: LaunchRisk | null;
  model: string | null;
  slices: number;
  first_fail_slices: number;
  first_fail_rate_percent: number;
  rounds_per_slice: RoundsSummary | null;
}>;

export type RouteRow = Readonly<{
  route: LaunchRoute;
  launches: number;
  slices: number;
  first_fail_slices: number;
  first_fail_rate_percent: number | null;
}>;

export type PendingLaunch = Readonly<{
  slice: string;
  route: LaunchRoute;
  child: string | null;
  model: string;
  time: string;
}>;

export type LaunchesRead = Readonly<{ log: LaunchLog; wave: WaveRecord | null; integrationVerifierTier: IntegrationVerifierTier | null }>;

export type ActiveSlice = Readonly<{
  slice: string;
  verdicts: readonly RecordedVerdict[];
  rounds: number;
  rounds_since_diagnosis: number | null;
}>;

export type OverVerified = Readonly<{ slice: string; verdicts: number; launches: number }>;

export type RoundsSummary = Readonly<{ max: number; median: number }>;

export type ArmingClassMetrics = Readonly<{
  slices: number;
  first_fail_slices: number;
  first_fail_rate_percent: number | null;
  rounds_per_slice: RoundsSummary | null;
  wave_slices: number;
  escaped_slices: number;
  escape_rate_percent: number | null;
}>;

export type Escapes = Readonly<{ waves: number; batched_slices: number }> | Readonly<{ omitted: string }>;

export type InlineShare = Readonly<{
  inline_launches: number;
  delegated_launches: number;
  inline_percent: number | null;
}>;

export type UsageMetrics = UsageTotals & Readonly<{ inline_share: InlineShare }>;

export type VerdictMetrics = Readonly<{
  active_slice: ActiveSlice | null;
  wave_slices: readonly ActiveSlice[];
  slices: number;
  first_fail_slices: number;
  first_fail_rate_percent: number | null;
  rounds_per_slice: RoundsSummary | null;
  batched: ArmingClassMetrics;
  solo: ArmingClassMetrics;
  escapes: Escapes;
  recommendation: string;
  escalated_slices: number;
  over_verified: readonly OverVerified[];
  recheck_closed_slices: number;
  verdicts_by_model: readonly ModelVerdicts[];
  applier_models: readonly ApplierRow[];
  launches_by_route: readonly RouteRow[];
  usage: UsageMetrics;
  pending_launches: readonly PendingLaunch[];
  integration_verifier_tier: IntegrationVerifierTier | null;
  malformed: number;
  skipped_lines: number;
  unreceipted_greens: Readonly<{ count: number }> | Readonly<{ omitted: string }>;
}>;

export function verdictMetrics(
  log: VerdictLog,
  greensRead: GreensRead,
  armedSlice: string | null,
  launchesRead: LaunchesRead,
  usageRecords: readonly UsageRecord[] = [],
): VerdictMetrics {
  const { everyArming, armMarkers } = armingsOf(log.entries);
  const roundsOfEachSlice = everyArming
    .map((arming) => arming.filter(isVerifierRecord))
    .filter((rounds) => rounds.length > 0);
  const verifierRecords = roundsOfEachSlice.flat();
  const firstFailSlices = roundsOfEachSlice.filter((rounds) => rounds[0]?.verdict === "fail").length;
  const reds = greensRead.kind === "read" ? greensRead.integrationReds : null;
  const armed = armedOutcomesOf(armMarkers, everyArming, reds ?? []);
  const batched = classMetrics(armed.filter((outcome) => outcome.batched));
  const solo = classMetrics(armed.filter((outcome) => !outcome.batched));
  const escapes = escapesOf(armed, greensRead);
  const launches = launchesRead.log.filter((entry) => entry.kind === "launch");
  const applierOutcomes = applierOutcomesOf(everyArming, armMarkers, launches);
  return {
    active_slice: activeSliceOf(log.entries, armedSlice),
    wave_slices: waveSlicesOf(log.entries, armMarkers, armedSlice),
    slices: roundsOfEachSlice.length,
    first_fail_slices: firstFailSlices,
    first_fail_rate_percent:
      roundsOfEachSlice.length === 0 ? null : oneDecimal((firstFailSlices * 100) / roundsOfEachSlice.length),
    rounds_per_slice: roundsSummary(roundsOfEachSlice.map((rounds) => rounds.length)),
    batched,
    solo,
    escapes,
    recommendation: recommendationOf(batched, solo, escapes),
    escalated_slices: everyArming.filter((arming) => arming.some((entry) => isMarkerOf("escalated", entry))).length,
    over_verified: overVerifiedOf(everyArming, armMarkers, launches),
    recheck_closed_slices: everyArming.filter((arming) => arming.some(isRecheckPass)).length,
    verdicts_by_model: verdictsByModel(verifierRecords),
    applier_models: applierRowsOf(applierOutcomes),
    launches_by_route: routeRowsOf(launches, applierOutcomes),
    usage: { ...usageTotalsOf(usageRecords), inline_share: inlineShareOf(launches) },
    pending_launches: pendingLaunchesOf(launchesRead),
    integration_verifier_tier: launchesRead.integrationVerifierTier,
    malformed: verifierRecords.filter((record) => record.verdict_shape === "malformed").length,
    skipped_lines: log.skippedLines,
    unreceipted_greens:
      greensRead.kind === "omitted"
        ? { omitted: greensRead.reason }
        : { count: unreceiptedGreenCount(log.entries, greensRead.greens) },
  };
}

export function unreceiptedGreensIn(eventsText: string): UnreceiptedGreen[] {
  return eventsText.split("\n").flatMap((line) => {
    const { session, event } = jsonObjectOf(line) ?? {};
    return event === VERIFY_GREEN_UNRECEIPTED && typeof session === "string" ? [{ session }] : [];
  });
}

export function integrationRedsIn(eventsText: string): IntegrationRed[] {
  return eventsText.split("\n").flatMap((line) => {
    const { session, event, ts } = jsonObjectOf(line) ?? {};
    const time = typeof ts === "string" ? Date.parse(ts) : Number.NaN;
    return event === INTEGRATION_RED && typeof session === "string" && !Number.isNaN(time) ? [{ session, time }] : [];
  });
}

export function renderReportTable(metrics: VerdictMetrics): string {
  const rows: ReadonlyArray<readonly [string, readonly string[]]> = [
    ["active slice", [activeSliceText(metrics)]],
    ["armed slices", [`${metrics.slices} with a verifier record`]],
    ["first-fail rate", [firstFailRateText(metrics)]],
    ["rounds per slice", [roundsText(metrics)]],
    ["escalated slices", [String(metrics.escalated_slices)]],
    ["over-verified slices", overVerifiedText(metrics.over_verified)],
    ["recheck-closed slices", [String(metrics.recheck_closed_slices)]],
    ["verdicts by model", modelRowsText(metrics.verdicts_by_model)],
    ["applier models", applierRowsText(metrics.applier_models)],
    ["launches by route", metrics.launches_by_route.map(routeRowText)],
    ["tokens by model", usageRowsText(metrics.usage.by_model.map((row) => [row.model, row]))],
    ["tokens by role", usageRowsText(metrics.usage.by_role.map((row) => [row.role, row]))],
    ["inline-written share", [inlineShareText(metrics.usage.inline_share)]],
    ["pending launches", pendingLaunchesText(metrics.pending_launches)],
    ["integration verifier tier", [metrics.integration_verifier_tier ?? "no wave started"]],
    ["malformed reports", [String(metrics.malformed)]],
    ["skipped lines", [String(metrics.skipped_lines)]],
    ["unreceipted greens", [unreceiptedGreensText(metrics)]],
    ...waveSliceRows(metrics),
    ["batched slices", [classText(metrics.batched)]],
    ["solo slices", [classText(metrics.solo)]],
    ["escapes", [escapesText(metrics.escapes)]],
    ["recommendation", [metrics.recommendation]],
  ];
  const labelWidth = Math.max(...rows.map(([label]) => label.length)) + 2;
  return rows
    .flatMap(([label, values]) => values.map((value, index) => `${(index === 0 ? label : "").padEnd(labelWidth)}${value}`))
    .map((line) => `${line}\n`)
    .join("");
}

export const INTEGRATION_RED = "integration-red";

const MAX_VERDICTS_PER_LAUNCH = 2;

const MIN_BATCHED_SLICES = 20;

const RARE_ESCAPE_PERCENT = 10;

type ArmedOutcome = Readonly<{
  batched: boolean;
  rounds: number;
  firstVerdict: RecordedVerdict | null;
  wave: string | null;
  inRedWave: boolean;
}>;

function armedOutcomesOf(
  armMarkers: readonly Marker[],
  everyArming: readonly (readonly VerdictLogEntry[])[],
  reds: readonly IntegrationRed[],
): ArmedOutcome[] {
  const waveStarts = waveStartsOf(armMarkers);
  return everyArming.flatMap((arming, index) => {
    const rounds = arming.filter(isVerifierRecord);
    const first = rounds[0];
    if (first === undefined) return [];
    const marker = armMarkers[index]!;
    const wave = marker.wave === undefined ? null : waveKey(marker.session, marker.wave);
    return [
      {
        batched: isBatchSize(first.batch ?? 1),
        rounds: rounds.length,
        firstVerdict: first.verdict,
        wave,
        inRedWave: wave !== null && reds.some((red) => waveOfRed(waveStarts, red) === wave),
      },
    ];
  });
}

const WAVE_KEY_SEPARATOR = "\u0000";

function waveKey(session: string, wave: string): string {
  return `${session}${WAVE_KEY_SEPARATOR}${wave}`;
}

function waveStartsOf(armMarkers: readonly Marker[]): ReadonlyMap<string, number> {
  const starts = new Map<string, number>();
  for (const marker of armMarkers) {
    if (marker.wave === undefined) continue;
    const key = waveKey(marker.session, marker.wave);
    starts.set(key, Math.min(starts.get(key) ?? Number.POSITIVE_INFINITY, Date.parse(marker.time)));
  }
  return starts;
}

function waveOfRed(waveStarts: ReadonlyMap<string, number>, red: IntegrationRed): string | undefined {
  const candidates = [...waveStarts].filter(
    ([key, start]) => key.startsWith(`${red.session}${WAVE_KEY_SEPARATOR}`) && start <= red.time,
  );
  return candidates.sort(([, left], [, right]) => right - left)[0]?.[0];
}

function escapedFirstPass(outcome: ArmedOutcome): boolean {
  return outcome.inRedWave && outcome.firstVerdict === "pass";
}

function classMetrics(outcomes: readonly ArmedOutcome[]): ArmingClassMetrics {
  const firstFails = outcomes.filter((outcome) => outcome.firstVerdict === "fail").length;
  const inWave = outcomes.filter((outcome) => outcome.wave !== null);
  const escaped = inWave.filter(escapedFirstPass).length;
  return {
    slices: outcomes.length,
    first_fail_slices: firstFails,
    first_fail_rate_percent: outcomes.length === 0 ? null : oneDecimal((firstFails * 100) / outcomes.length),
    rounds_per_slice: roundsSummary(outcomes.map((outcome) => outcome.rounds)),
    wave_slices: inWave.length,
    escaped_slices: escaped,
    escape_rate_percent: inWave.length === 0 ? null : oneDecimal((escaped * 100) / inWave.length),
  };
}

function escapesOf(armed: readonly ArmedOutcome[], greensRead: GreensRead): Escapes {
  if (greensRead.kind === "omitted") return { omitted: greensRead.reason };
  const escaped = armed.filter((outcome) => outcome.batched && escapedFirstPass(outcome));
  return { waves: new Set(escaped.map((outcome) => outcome.wave)).size, batched_slices: escaped.length };
}

function recommendationOf(batched: ArmingClassMetrics, solo: ArmingClassMetrics, escapes: Escapes): string {
  if (batched.slices < MIN_BATCHED_SLICES) {
    return `none — sample too small: ${batched.slices} of ${MIN_BATCHED_SLICES} batched slices needed`;
  }
  if ("omitted" in escapes) return "none — escapes cannot be counted without the events log";
  const batchedEscapes = batched.escape_rate_percent ?? 0;
  if (batchedEscapes > (solo.escape_rate_percent ?? 0)) {
    return batchedEscapes <= RARE_ESCAPE_PERCENT
      ? `lower batch to 2 — batched escapes are rare (${batchedEscapes.toFixed(1)} % <= ${RARE_ESCAPE_PERCENT} %) but above solo`
      : `revert — batched escape rate ${batchedEscapes.toFixed(1)} % is above ${RARE_ESCAPE_PERCENT} % and above solo`;
  }
  if ((batched.first_fail_rate_percent ?? 0) > (solo.first_fail_rate_percent ?? 0)) {
    return "lower batch to 2 — batched first-fail rate is above solo";
  }
  return "keep — batched first-fail and escape rates are not worse than solo";
}

function waveSlicesOf(
  entries: readonly VerdictLogEntry[],
  armMarkers: readonly Marker[],
  armedSlice: string | null,
): ActiveSlice[] {
  const armedMarker = armMarkers.filter((marker) => marker.slice === armedSlice).at(-1);
  if (armedMarker?.wave === undefined) return [];
  const members = armMarkers.filter(
    (marker) => marker.session === armedMarker.session && marker.wave === armedMarker.wave,
  );
  return members.flatMap((marker) => activeSliceOf(entries, marker.slice) ?? []);
}

function activeSliceOf(entries: readonly VerdictLogEntry[], armedSlice: string | null): ActiveSlice | null {
  if (armedSlice === null) return null;
  const arming = newestArmingOf(entries, armedSlice);
  const newestDiagnosis = arming.map((entry) => isMarkerOf("diagnosed", entry)).lastIndexOf(true);
  return {
    slice: armedSlice,
    verdicts: arming.filter(isVerifierRecord).map((record) => record.verdict),
    rounds: roundsIn(arming),
    rounds_since_diagnosis: newestDiagnosis === -1 ? null : roundsIn(arming.slice(newestDiagnosis + 1)),
  };
}

function roundsIn(entries: readonly VerdictLogEntry[]): number {
  return entries.filter((entry) => isVerifierRecord(entry) || isMarkerOf("empty-result", entry)).length;
}

function oneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function roundsSummary(rounds: readonly number[]): VerdictMetrics["rounds_per_slice"] {
  if (rounds.length === 0) return null;
  const sorted = [...rounds].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
  return { max: sorted.at(-1)!, median };
}

function verdictsByModel(records: readonly VerdictRecord[]): ModelVerdicts[] {
  const byModel = new Map<string | null, Record<RecordedVerdict, number>>();
  for (const record of records) {
    const counts = byModel.get(record.model) ?? zeroCounts();
    counts[record.verdict] += 1;
    byModel.set(record.model, counts);
  }
  return [...byModel].map(([model, counts]) => ({ model, ...counts }));
}

function zeroCounts(): Record<RecordedVerdict, number> {
  return Object.fromEntries(RECORDED_VERDICTS.map((verdict) => [verdict, 0])) as Record<RecordedVerdict, number>;
}

type ApplierOutcome = Readonly<{
  risk: LaunchRisk | null;
  model: string | null;
  route: LaunchRoute | null;
  verdict: RecordedVerdict;
  rounds: number;
}>;

function overVerifiedOf(
  everyArming: readonly (readonly VerdictLogEntry[])[],
  armMarkers: readonly Marker[],
  launches: readonly LaunchRecord[],
): OverVerified[] {
  return everyArming.flatMap((arming, index) => {
    const marker = armMarkers[index]!;
    const verdicts = arming.filter(isVerifierRecord).length;
    const launchCount = launchesSinceArming(launches, marker.time, marker.slice).length;
    return launchCount > 0 && verdicts > launchCount * MAX_VERDICTS_PER_LAUNCH
      ? [{ slice: marker.slice, verdicts, launches: launchCount }]
      : [];
  });
}

function overVerifiedText(rows: readonly OverVerified[]): readonly string[] {
  if (rows.length === 0) return ["none"];
  return rows.map(
    (row) => `${row.slice}: ${row.verdicts} verdicts for ${row.launches} ${row.launches === 1 ? "launch" : "launches"}`,
  );
}

function applierOutcomesOf(
  everyArming: readonly (readonly VerdictLogEntry[])[],
  armMarkers: readonly Marker[],
  launches: readonly LaunchRecord[],
): ApplierOutcome[] {
  return everyArming.flatMap((arming, index) => {
    const rounds = arming.filter(isVerifierRecord);
    const first = rounds[0];
    if (first === undefined) return [];
    const launch = launchOfFirstVerdict(launches, armMarkers[index]!, first);
    return [
      {
        risk: launch?.risk ?? null,
        model: launch?.model ?? null,
        route: launch?.route ?? null,
        verdict: first.verdict,
        rounds: rounds.length,
      },
    ];
  });
}

function launchOfFirstVerdict(launches: readonly LaunchRecord[], armed: Marker, first: VerdictRecord): LaunchRecord | undefined {
  const armedAt = Date.parse(armed.time);
  const verdictAt = Date.parse(first.time);
  return launches
    .filter((launch) => launch.slice === armed.slice && armedAt <= Date.parse(launch.time) && Date.parse(launch.time) <= verdictAt)
    .at(-1);
}

type ApplierGroup = {
  risk: LaunchRisk | null;
  model: string | null;
  verdicts: RecordedVerdict[];
  rounds: number[];
};

function applierRowsOf(outcomes: readonly ApplierOutcome[]): ApplierRow[] {
  const groups: ApplierGroup[] = [];
  for (const { risk, model, verdict, rounds } of outcomes) {
    const existing = groups.find((group) => group.risk === risk && group.model === model);
    const group = existing ?? { risk, model, verdicts: [], rounds: [] };
    if (existing === undefined) groups.push(group);
    group.verdicts.push(verdict);
    group.rounds.push(rounds);
  }
  return groups.map(applierRowOf).sort((left, right) => bandRank(left.risk) - bandRank(right.risk));
}

function applierRowOf({ risk, model, verdicts, rounds }: ApplierGroup): ApplierRow {
  const firstFails = verdicts.filter((verdict) => verdict !== "pass").length;
  return {
    risk,
    model,
    slices: verdicts.length,
    first_fail_slices: firstFails,
    first_fail_rate_percent: oneDecimal((firstFails * 100) / verdicts.length),
    rounds_per_slice: roundsSummary(rounds),
  };
}

function routeRowsOf(launches: readonly LaunchRecord[], outcomes: readonly ApplierOutcome[]): RouteRow[] {
  return LAUNCH_ROUTES.map((route) => {
    const verdicts = outcomes.filter((outcome) => outcome.route === route).map((outcome) => outcome.verdict);
    const firstFails = verdicts.filter((verdict) => verdict !== "pass").length;
    return {
      route,
      launches: launches.filter((launch) => launch.route === route).length,
      slices: verdicts.length,
      first_fail_slices: firstFails,
      first_fail_rate_percent: verdicts.length === 0 ? null : oneDecimal((firstFails * 100) / verdicts.length),
    };
  });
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

function pendingLaunchesOf({ log, wave }: LaunchesRead): PendingLaunch[] {
  const sinceTime = wave === null ? Number.NEGATIVE_INFINITY : Date.parse(wave.time);
  const unread: LaunchRecord[] = [];
  for (const entry of log) {
    if (entry.kind === "launch") {
      if (entry.route !== "inline" && Date.parse(entry.time) >= sinceTime) unread.push(entry);
      continue;
    }
    const closed = launchClosedBy(unread, entry);
    if (closed !== undefined) unread.splice(unread.indexOf(closed), 1);
  }
  return unread.map(({ slice, route, child, model, time }) => ({ slice, route, child, model, time }));
}

function launchClosedBy(unread: readonly LaunchRecord[], read: ApplierDoneRecord): LaunchRecord | undefined {
  const readable = unread.filter(
    (launch) =>
      launch.slice === read.slice && (launch.change === null || read.change === null || launch.change === read.change),
  );
  const ownChild = readable.filter((launch) => launch.child === read.child).at(-1);
  return ownChild ?? readable.filter((launch) => launch.child === null).at(-1);
}

function bandRank(risk: LaunchRisk | null): number {
  return risk === null ? LAUNCH_RISKS.length : LAUNCH_RISKS.indexOf(risk);
}

function unreceiptedGreenCount(entries: readonly VerdictLogEntry[], greens: readonly UnreceiptedGreen[]): number {
  const armingSessions = new Set(
    entries.filter((entry) => isMarkerOf("arm", entry)).map((marker) => marker.session),
  );
  return greens.filter((green) => armingSessions.has(green.session)).length;
}

function waveSliceRows({ wave_slices: members }: VerdictMetrics): ReadonlyArray<readonly [string, readonly string[]]> {
  return members.map((member) => ["wave slice", [activeSliceText({ active_slice: member })]]);
}

function classText(metrics: ArmingClassMetrics): string {
  if (metrics.slices === 0) return "none";
  const failRate = `${(metrics.first_fail_rate_percent ?? 0).toFixed(1)} % first-fail (${metrics.first_fail_slices} of ${metrics.slices})`;
  const rounds = metrics.rounds_per_slice;
  return `${failRate}, rounds max ${rounds?.max ?? 0}, median ${rounds?.median ?? 0}`;
}

function escapesText(escapes: Escapes): string {
  if ("omitted" in escapes) return `omitted: ${escapes.omitted}`;
  return `${escapes.waves} waves with an integration red held ${escapes.batched_slices} batched-passed slices (conformance-finding escapes are not recorded)`;
}

function activeSliceText({ active_slice: active }: Pick<VerdictMetrics, "active_slice">): string {
  if (active === null) return "none — no slice is armed";
  const rounds = `${active.slice}: ${active.rounds} ${active.rounds === 1 ? "round" : "rounds"}`;
  const diagnosis =
    active.rounds_since_diagnosis === null ? "no diagnosis yet" : `${active.rounds_since_diagnosis} since diagnosis`;
  const verdicts =
    active.verdicts.length === 0 ? "no verifier verdict since its arming" : `verdicts ${active.verdicts.join(", ")}`;
  return `${rounds}, ${diagnosis}; ${verdicts}`;
}

function firstFailRateText(metrics: VerdictMetrics): string {
  if (metrics.first_fail_rate_percent === null) return "none — no armed slice holds a verifier record";
  return `${metrics.first_fail_rate_percent.toFixed(1)} % (${metrics.first_fail_slices} of ${metrics.slices} slices)`;
}

function roundsText({ rounds_per_slice: rounds }: VerdictMetrics): string {
  return rounds === null ? "none" : `max ${rounds.max}, median ${rounds.median}`;
}

function modelRowsText(models: readonly ModelVerdicts[]): string[] {
  if (models.length === 0) return ["none"];
  return models.map((counts) => {
    const tally = RECORDED_VERDICTS.map((verdict) => `${verdict} ${counts[verdict]}`).join(", ");
    return `${counts.model ?? "unknown"}: ${tally}`;
  });
}

function applierRowsText(rows: readonly ApplierRow[]): string[] {
  if (rows.length === 0) return ["none"];
  return rows.map((row) => {
    const applier = row.risk === null || row.model === null ? "unregistered" : `risk ${row.risk}, ${row.model}`;
    const rate = `${row.first_fail_rate_percent.toFixed(1)} % first-fail (${row.first_fail_slices} of ${row.slices})`;
    const rounds = row.rounds_per_slice;
    return `${applier}: ${rate}, rounds max ${rounds?.max ?? 0}, median ${rounds?.median ?? 0}`;
  });
}

function routeRowText(row: RouteRow): string {
  const launches = `${row.route}: ${row.launches} ${row.launches === 1 ? "launch" : "launches"}`;
  if (row.first_fail_rate_percent === null) return `${launches}, no first verdict`;
  return `${launches}, ${row.first_fail_rate_percent.toFixed(1)} % first-fail (${row.first_fail_slices} of ${row.slices} slices)`;
}

function pendingLaunchesText(pending: readonly PendingLaunch[]): string[] {
  if (pending.length === 0) return ["none"];
  return pending.map(({ slice, route, child, model, time }) => {
    const childText = child === null ? "no child id" : `child ${child}`;
    return `${slice}: ${route}, ${childText}, ${model}, launched ${time}`;
  });
}

function unreceiptedGreensText({ unreceipted_greens: greens }: VerdictMetrics): string {
  return "omitted" in greens ? `omitted: ${greens.omitted}` : String(greens.count);
}
