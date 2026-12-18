import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { type LaunchLog, launchWindowStartOf } from "../../src/verdict/launch.ts";
import { type Marker, readVerdicts } from "../../src/verdict/record.ts";
import { type LaunchesRead, renderReportTable, verdictMetrics } from "../../src/verdict/report.ts";

const NO_LAUNCHES: LaunchesRead = { log: [], windowStart: Number.POSITIVE_INFINITY };

function armedBy(change: string, time: string): Marker {
  return { kind: "arm", slice: "1", session: `ses-${change}`, change, time };
}

function markedBy(kind: Marker["kind"], time: string): Marker {
  return { kind, slice: "1", session: "ses-alpha", change: "alpha", time };
}

describe("the verdicts log reads markers only", () => {
  const sandbox = mkdtempSync(path.join(tmpdir(), "oso-report-"));
  after(() => rmSync(sandbox, { recursive: true, force: true }));

  test("a verifier record or recheck pass left by a retired flow is dropped silently, a line that is no record is skipped and counted", () => {
    const file = path.join(sandbox, "verdicts.jsonl");
    const lines = [
      JSON.stringify(armedBy("alpha", "2026-09-01T10:00:00Z")),
      JSON.stringify({ time: "2026-09-01T10:05:00Z", host: "claude", session: "ses-alpha", change: "alpha", slice: "1", attempt: 1, role: "verifier", model: "opus", verdict: "fail", verdict_shape: "valid", escalated: false }),
      JSON.stringify({ kind: "recheck-pass", slice: "1", session: "ses-alpha", change: "alpha", verdict_attempt: 1, time: "2026-09-01T10:06:00Z" }),
      "not a record",
    ];
    writeFileSync(file, `${lines.join("\n")}\n`);
    const log = readVerdicts(file);
    assert.deepEqual(log.entries, [armedBy("alpha", "2026-09-01T10:00:00Z")]);
    assert.equal(log.skippedLines, 1);
    assert.match(renderReportTable(verdictMetrics(log, null, NO_LAUNCHES)), /^skipped lines\s+1$/m);
  });
});

describe("the report names the armed slice and counts escalated armings", () => {
  const entries: Marker[] = [armedBy("alpha", "2026-09-01T10:00:00Z")];

  test("with no armed slice the row says so and its JSON value is null", () => {
    const metrics = verdictMetrics({ entries, skippedLines: 0 }, null, NO_LAUNCHES);
    assert.equal(metrics.active_slice, null);
    assert.match(renderReportTable(metrics), /^active slice\s+none — no slice is armed$/m);
  });

  test("an armed slice is named as it is", () => {
    assert.match(renderReportTable(verdictMetrics({ entries, skippedLines: 0 }, "1", NO_LAUNCHES)), /^active slice\s+1$/m);
  });

  test("two escalated markers in one arming count that arming once", () => {
    const escalated = [...entries, markedBy("escalated", "2026-09-01T10:05:00Z"), markedBy("escalated", "2026-09-01T10:06:00Z")];
    const metrics = verdictMetrics({ entries: escalated, skippedLines: 0 }, "1", NO_LAUNCHES);
    assert.equal(metrics.escalated_slices, 1);
    assert.match(renderReportTable(metrics), /^escalated slices\s+1$/m);
  });
});

describe("the report's pending launches open at the armed slice's newest arming", () => {
  const entries: Marker[] = [armedBy("alpha", "2026-09-01T10:00:00Z"), armedBy("alpha", "2026-09-01T11:00:00Z")];

  function launchAt(time: string, child: string): LaunchLog[number] {
    return { kind: "launch", slice: "1", model: "sonnet", effort: "default", risk: "low", change: "alpha", session: "ses-alpha", route: "fresh", child, time };
  }

  const log: LaunchLog = [
    launchAt("2026-09-01T09:30:00Z", "before-any-arming"),
    launchAt("2026-09-01T10:30:00Z", "before-the-newest-arming"),
    launchAt("2026-09-01T11:10:00Z", "answered"),
    { kind: "applier-done", slice: "1", child: "answered", outcome: "done", change: "alpha", session: "ses-alpha", time: "2026-09-01T11:20:00Z" },
    launchAt("2026-09-01T11:30:00Z", "unanswered"),
  ];

  function pendingChildren(armedSlice: string | null): readonly (string | null)[] {
    const metrics = verdictMetrics({ entries, skippedLines: 0 }, armedSlice, { log, windowStart: launchWindowStartOf(entries, armedSlice) });
    return metrics.pending_launches.map((launch) => launch.child);
  }

  test("only the unanswered launch since the newest arming is pending; an older unanswered launch stays closed", () => {
    assert.deepEqual(pendingChildren("1"), ["unanswered"]);
  });

  test("with no armed slice, or an armed slice never armed in the log, no launch is pending", () => {
    assert.deepEqual(pendingChildren(null), []);
    assert.deepEqual(pendingChildren("2"), []);
  });

  test("launches are counted by route", () => {
    const metrics = verdictMetrics({ entries, skippedLines: 0 }, "1", { log, windowStart: launchWindowStartOf(entries, "1") });
    assert.deepEqual(metrics.launches_by_route.find((row) => row.route === "fresh"), { route: "fresh", launches: 4 });
  });
});
