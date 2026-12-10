import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { readVerdictShape } from "../../src/verdict/grammar.ts";
import {
  type Marker,
  readVerdicts,
  type VerdictLogEntry,
  type VerdictRecord,
} from "../../src/verdict/record.ts";
import {
  type GreensRead,
  integrationRedsIn,
  type LaunchesRead,
  renderReportTable,
  unreceiptedGreensIn,
  type VerdictMetrics,
  verdictMetrics,
} from "../../src/verdict/report.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";

const NO_LAUNCHES: LaunchesRead = { log: [], wave: null, integrationVerifierTier: null };

const FIXTURE = path.join(repositoryRoot, "core", "test", "fixtures", "verdicts", "report.jsonl");

function loggedEvent(session: string, event: string, command: string): string {
  return JSON.stringify({ ts: "2026-09-01T10:20:00Z", event, command, session, client: "", schema: 2 });
}

const EVENTS = [
  loggedEvent("ses-a", "set:active_slice=none verify_green=true", ""),
  loggedEvent("ses-a", "verify-green-unreceipted", "2"),
  loggedEvent("ses-b", "verify-green-unreceipted", "3"),
  loggedEvent("ses-elsewhere", "verify-green-unreceipted", "1"),
  "not an event",
].join("\n");

describe("the verdict report reads the records after each arm marker of their slice", () => {
  const log = readVerdicts(FIXTURE);
  const metrics = verdictMetrics(log, { kind: "read", greens: unreceiptedGreensIn(EVENTS), integrationReds: [] }, null, NO_LAUNCHES);

  test("two of four armings opened on a fail, so the first-fail rate is 50.0 %", () => {
    assert.equal(metrics.slices, 4);
    assert.equal(metrics.first_fail_rate_percent, 50);
    assert.match(renderReportTable(metrics), /first-fail rate\s+50\.0 % \(2 of 4 slices\)/);
  });

  test("the slice that took three verifier rounds sets the maximum, and the median is 1.5", () => {
    assert.deepEqual(metrics.rounds_per_slice, { max: 3, median: 1.5 });
  });

  test("a fail recorded before a newer arm marker of its slice still counts for its own arming, a slice never armed does not", () => {
    assert.deepEqual(metrics.verdicts_by_model, [
      { model: "opus", pass: 1, fail: 3, blocked: 0, none: 0 },
      { model: "sonnet", pass: 1, fail: 0, blocked: 0, none: 0 },
      { model: null, pass: 1, fail: 0, blocked: 0, none: 1 },
    ]);
  });

  test("the malformed verifier report is counted and the line that is no record is skipped and counted", () => {
    assert.equal(metrics.malformed, 1);
    assert.equal(metrics.skipped_lines, 1);
  });

  test("each verify-green-unreceipted event of a session armed here counts; a set green and a foreign session's do not", () => {
    assert.deepEqual(metrics.unreceipted_greens, { count: 2 });
  });

  test("an events log that could not be read is omitted and the reason said", () => {
    const omitted = verdictMetrics(log, { kind: "omitted", reason: "events.jsonl is absent" }, null, NO_LAUNCHES);
    assert.deepEqual(omitted.unreceipted_greens, { omitted: "events.jsonl is absent" });
    assert.match(renderReportTable(omitted), /unreceipted greens\s+omitted: events\.jsonl is absent/);
  });
});

function armedBy(change: string, time: string): Marker {
  return { kind: "arm", slice: "1", session: `ses-${change}`, change, time };
}

function markedBy(kind: Marker["kind"], time: string): Marker {
  return { kind, slice: "1", session: "ses-alpha", change: "alpha", time };
}

function verifiedBy(change: string, time: string, verdict: VerdictRecord["verdict"]): VerdictRecord {
  return {
    time,
    host: "claude",
    session: `ses-${change}`,
    change,
    slice: "1",
    attempt: 1,
    role: "verifier",
    model: "opus",
    verdict,
    verdict_shape: "valid",
    escalated: false,
  };
}

describe("the verdict report counts each arming of a reused slice id as its own slice", () => {
  const entries: VerdictLogEntry[] = [
    armedBy("alpha", "2026-09-01T10:00:00Z"),
    verifiedBy("alpha", "2026-09-01T10:05:00Z", "fail"),
    verifiedBy("alpha", "2026-09-01T10:10:00Z", "pass"),
    armedBy("beta", "2026-09-02T09:00:00Z"),
    verifiedBy("beta", "2026-09-02T09:05:00Z", "pass"),
  ];
  const metrics = verdictMetrics({ entries, skippedLines: 0 }, { kind: "omitted", reason: "not read" }, null, NO_LAUNCHES);

  test("slice 1 armed by alpha and re-armed by beta reads as two slices, one of them opened on a fail", () => {
    assert.equal(metrics.slices, 2);
    assert.equal(metrics.first_fail_rate_percent, 50);
    assert.match(renderReportTable(metrics), /first-fail rate\s+50\.0 % \(1 of 2 slices\)/);
  });

  test("alpha's two rounds still set the maximum after beta re-armed the slice", () => {
    assert.deepEqual(metrics.rounds_per_slice, { max: 2, median: 1.5 });
    assert.deepEqual(metrics.verdicts_by_model, [{ model: "opus", pass: 2, fail: 1, blocked: 0, none: 0 }]);
  });
});

describe("the report counts the armed slice's rounds since its arming and since its newest diagnosis", () => {
  const armedWithTwoFails: VerdictLogEntry[] = [
    armedBy("alpha", "2026-09-01T10:00:00Z"),
    verifiedBy("alpha", "2026-09-01T10:01:00Z", "fail"),
    verifiedBy("alpha", "2026-09-01T10:02:00Z", "fail"),
  ];
  const notRead: GreensRead = { kind: "omitted", reason: "not read" };

  function metricsOf(entries: readonly VerdictLogEntry[], armedSlice: string | null): VerdictMetrics {
    return verdictMetrics({ entries, skippedLines: 0 }, notRead, armedSlice, NO_LAUNCHES);
  }

  test("an empty-result marker counts one round beside the verifier verdicts", () => {
    const metrics = metricsOf([...armedWithTwoFails, markedBy("empty-result", "2026-09-01T10:03:00Z")], "1");
    assert.deepEqual(metrics.active_slice, {
      slice: "1",
      verdicts: ["fail", "fail"],
      rounds: 3,
      rounds_since_diagnosis: null,
    });
    assert.match(renderReportTable(metrics), /^active slice\s+1: 3 rounds, no diagnosis yet; verdicts fail, fail$/m);
  });

  test("a diagnosed marker restarts the rounds since diagnosis at 0 while the rounds keep counting", () => {
    const diagnosed = [...armedWithTwoFails, markedBy("diagnosed", "2026-09-01T10:03:00Z")];
    assert.deepEqual(metricsOf(diagnosed, "1").active_slice, {
      slice: "1",
      verdicts: ["fail", "fail"],
      rounds: 2,
      rounds_since_diagnosis: 0,
    });
    const refailed = metricsOf([...diagnosed, verifiedBy("alpha", "2026-09-01T10:04:00Z", "fail")], "1");
    assert.equal(refailed.active_slice?.rounds, 3);
    assert.equal(refailed.active_slice?.rounds_since_diagnosis, 1);
    assert.match(renderReportTable(refailed), /^active slice\s+1: 3 rounds, 1 since diagnosis; verdicts fail, fail, fail$/m);
  });

  test("four verifier rounds read no slice as escalated, and an escalated marker counts its arming once", () => {
    const fourRounds = [
      ...armedWithTwoFails,
      verifiedBy("alpha", "2026-09-01T10:03:00Z", "fail"),
      verifiedBy("alpha", "2026-09-01T10:04:00Z", "pass"),
    ];
    assert.equal(metricsOf(fourRounds, "1").escalated_slices, 0);
    const escalated = metricsOf(
      [...fourRounds, markedBy("escalated", "2026-09-01T10:05:00Z"), markedBy("escalated", "2026-09-01T10:06:00Z")],
      "1",
    );
    assert.equal(escalated.escalated_slices, 1);
    assert.match(renderReportTable(escalated), /^escalated slices\s+1$/m);
  });

  test("with no armed slice the row says so and its JSON value is null", () => {
    const metrics = metricsOf(armedWithTwoFails, null);
    assert.equal(metrics.active_slice, null);
    assert.match(renderReportTable(metrics), /^active slice\s+none — no slice is armed$/m);
  });

  test("an armed slice with no round since its arming reads 0 rounds", () => {
    const metrics = metricsOf(armedWithTwoFails, "2");
    assert.deepEqual(metrics.active_slice, { slice: "2", verdicts: [], rounds: 0, rounds_since_diagnosis: null });
    assert.match(
      renderReportTable(metrics),
      /^active slice\s+2: 0 rounds, no diagnosis yet; no verifier verdict since its arming$/m,
    );
  });
});

function waveOf(wave: string, slices: readonly string[], batch: number | undefined, minute: number): VerdictLogEntry[] {
  const time = (offset: number) => `2026-09-03T10:${String(minute + offset).padStart(2, "0")}:00Z`;
  return slices.flatMap((slice) => [
    { kind: "arm", slice, session: "ses-w", change: "gamma", time: time(0), wave } satisfies Marker,
    {
      ...verifiedBy("gamma", time(1), "pass"),
      session: "ses-w",
      slice,
      ...(batch === undefined ? {} : { batch }),
    },
  ]);
}

describe("the report splits batched from solo armings, counts escapes and recommends past 20 batched slices", () => {
  const notRead: GreensRead = { kind: "omitted", reason: "not read" };
  const redAt = (minute: number) =>
    integrationRedsIn(
      JSON.stringify({ ts: `2026-09-03T10:${String(minute).padStart(2, "0")}:00Z`, event: "integration-red", command: "check", session: "ses-w" }),
    );

  function batchedWaves(count: number): VerdictLogEntry[] {
    return Array.from({ length: count }, (_, index) =>
      waveOf(`wave-${index}`, [`b${index}a`, `b${index}b`], 2, index * 2),
    ).flat();
  }

  test("a first record with batch 2 or more is batched, anything else is solo, and each class has its own rates", () => {
    const entries = [
      ...waveOf("wave-1", ["1", "2"], 2, 0),
      ...waveOf("wave-2", ["3"], undefined, 10),
      { ...verifiedBy("gamma", "2026-09-03T10:40:00Z", "fail"), session: "ses-w", slice: "3" },
    ];
    const metrics = verdictMetrics({ entries, skippedLines: 0 }, notRead, null, NO_LAUNCHES);
    assert.equal(metrics.batched.slices, 2);
    assert.equal(metrics.batched.first_fail_rate_percent, 0);
    assert.equal(metrics.solo.slices, 1);
    assert.deepEqual(metrics.solo.rounds_per_slice, { max: 2, median: 2 });
    assert.match(renderReportTable(metrics), /^batched slices\s+0\.0 % first-fail \(0 of 2\), rounds max 1, median 1$/m);
    assert.match(renderReportTable(metrics), /^solo slices\s+0\.0 % first-fail \(0 of 1\), rounds max 2, median 2$/m);
  });

  test("a wave with an integration red counts once, with the batched slices that passed in it", () => {
    const entries = [...waveOf("wave-1", ["1", "2"], 2, 0), ...waveOf("wave-2", ["3", "4"], 2, 20)];
    const greens: GreensRead = { kind: "read", greens: [], integrationReds: redAt(10) };
    const metrics = verdictMetrics({ entries, skippedLines: 0 }, greens, null, NO_LAUNCHES);
    assert.deepEqual(metrics.escapes, { waves: 1, batched_slices: 2 });
    assert.match(
      renderReportTable(metrics),
      /^escapes\s+1 waves with an integration red held 2 batched-passed slices \(conformance-finding escapes are not recorded\)$/m,
    );
  });

  test("below 20 batched slices the recommendation says the sample is too small", () => {
    const metrics = verdictMetrics({ entries: batchedWaves(9), skippedLines: 0 }, { kind: "read", greens: [], integrationReds: [] }, null, NO_LAUNCHES);
    assert.equal(metrics.recommendation, "none — sample too small: 18 of 20 batched slices needed");
  });

  test("20 batched slices with no escape and no worse first-fail rate keep batching", () => {
    const metrics = verdictMetrics({ entries: batchedWaves(10), skippedLines: 0 }, { kind: "read", greens: [], integrationReds: [] }, null, NO_LAUNCHES);
    assert.match(metrics.recommendation, /^keep — /);
  });

  test("a rare batched escape above solo lowers the batch to 2", () => {
    const entries = [...batchedWaves(10), ...waveOf("solo-wave", ["s"], undefined, 50)];
    const greens: GreensRead = { kind: "read", greens: [], integrationReds: redAt(1) };
    const metrics = verdictMetrics({ entries, skippedLines: 0 }, greens, null, NO_LAUNCHES);
    assert.equal(metrics.batched.escape_rate_percent, 10);
    assert.match(metrics.recommendation, /^lower batch to 2 — /);
  });

  test("a batched escape rate above 10 % reverts", () => {
    const greens: GreensRead = {
      kind: "read",
      greens: [],
      integrationReds: [1, 3, 5].flatMap(redAt),
    };
    const metrics = verdictMetrics({ entries: batchedWaves(10), skippedLines: 0 }, greens, null, NO_LAUNCHES);
    assert.match(metrics.recommendation, /^revert — /);
  });

  test("the armed slice's wave lists each of its slices with its own rounds", () => {
    const entries = waveOf("wave-1", ["1", "2"], 2, 0);
    const metrics = verdictMetrics({ entries, skippedLines: 0 }, notRead, "1", NO_LAUNCHES);
    assert.deepEqual(
      metrics.wave_slices.map((member) => [member.slice, member.rounds]),
      [["1", 1], ["2", 1]],
    );
    assert.match(renderReportTable(metrics), /^wave slice\s+2: 1 round, no diagnosis yet; verdicts pass$/m);
  });
});

describe("a report's verdict shape", () => {
  test("a report with no verdict line is malformed and records verdict none", () => {
    assert.deepEqual(readVerdictShape("status: done\nall criteria hold\n"), { verdict: "none", verdict_shape: "malformed" });
  });

  test("a verdict line outside the vocabulary is malformed", () => {
    assert.deepEqual(readVerdictShape("verdict: maybe\n"), { verdict: "none", verdict_shape: "malformed" });
  });

  test("a blocked verdict line is valid", () => {
    assert.deepEqual(readVerdictShape("the bar could not run\nverdict: BLOCKED\n"), {
      verdict: "blocked",
      verdict_shape: "valid",
    });
  });
});

describe("the report carries the tier an integration verifier launches on", () => {
  test("the table and the json carry it, and a run with no wave started says so", () => {
    const empty = { entries: [], skippedLines: 0 };
    const omitted = { kind: "omitted", reason: "none" } as const;
    const strong = verdictMetrics(empty, omitted, null, { log: [], wave: null, integrationVerifierTier: "strong" });
    assert.match(renderReportTable(strong), /^integration verifier tier\s+strong$/m);
    assert.equal(JSON.parse(JSON.stringify(strong)).integration_verifier_tier, "strong");
    const none = verdictMetrics(empty, omitted, null, NO_LAUNCHES);
    assert.match(renderReportTable(none), /^integration verifier tier\s+no wave started$/m);
    assert.equal(none.integration_verifier_tier, null);
  });
});
