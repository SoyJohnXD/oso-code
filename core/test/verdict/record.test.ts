import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { isPrivateRegularFile, splitPair } from "../../src/state/store.ts";
import { appendMarker, newestArmingOf, newlyArmedSliceOf, readVerdicts } from "../../src/verdict/record.ts";

const SESSION = "ses-record";

const OLD_VERIFIER_RECORD = {
  time: "2026-09-01T10:05:00Z",
  host: "claude",
  session: SESSION,
  change: "alpha",
  slice: "s1",
  attempt: 1,
  role: "verifier",
  model: "opus",
  verdict: "fail",
  verdict_shape: "valid",
  escalated: false,
  findings: [{ finding: "a.ts:3", recheck: "true" }],
  bar_rechecks: ["npm test"],
};

let stateDirectory = "";
let verdictsFile = "";

beforeEach(() => {
  stateDirectory = mkdtempSync(path.join(tmpdir(), "oso-verdicts-"));
  process.env["OSO_STATE_DIR"] = stateDirectory;
  verdictsFile = path.join(stateDirectory, "runs", "repo", "verdicts.jsonl");
});

afterEach(() => {
  delete process.env["OSO_STATE_DIR"];
  rmSync(stateDirectory, { recursive: true, force: true });
});

describe("the slice marker log", () => {
  test("with two slices armed together a mark of slice A never joins slice B's arming", () => {
    for (const slice of ["A", "B"]) {
      appendMarker(verdictsFile, { kind: "arm", slice, session: SESSION, change: "alpha" });
    }
    appendMarker(verdictsFile, { kind: "empty-result", slice: "A", session: SESSION, change: "alpha" });
    appendMarker(verdictsFile, { kind: "escalated", slice: "A", session: SESSION, change: "alpha" });
    const { entries } = readVerdicts(verdictsFile);
    assert.deepEqual(newestArmingOf(entries, "A").map((entry) => entry.kind), ["empty-result", "escalated"]);
    assert.deepEqual(newestArmingOf(entries, "B"), []);
    assert.deepEqual(newestArmingOf(entries, null), []);
  });

  test("each marker is one JSON line in the arm marker's field order, in an owner-only file", () => {
    appendMarker(verdictsFile, { kind: "arm", slice: "2", session: SESSION, change: null });
    appendMarker(verdictsFile, { kind: "diagnosed", slice: "2", session: SESSION, change: null });
    const lines = readFileSync(verdictsFile, "utf8").trimEnd().split("\n");
    for (const line of lines) assert.deepEqual(Object.keys(JSON.parse(line) as object), ["kind", "slice", "session", "change", "time"]);
    assert.ok(isPrivateRegularFile(verdictsFile));
  });

  test("an unknown marker kind is skipped and counted", () => {
    appendMarker(verdictsFile, { kind: "arm", slice: "2", session: SESSION, change: "alpha" });
    appendFileSync(verdictsFile, `${JSON.stringify({ kind: "fixed", slice: "2", session: SESSION, change: null, time: "t" })}\n`);
    const log = readVerdicts(verdictsFile);
    assert.deepEqual(log.entries.map((entry) => entry.kind), ["arm"]);
    assert.equal(log.skippedLines, 1);
  });

  test("a log written before waves and the verifier were retired keeps its markers and drops every retired line uncounted", () => {
    const retired = [
      { kind: "arm", slice: "s1", session: SESSION, change: "alpha", time: "2026-09-01T10:00:00Z", wave: "wave-1" },
      { kind: "risk-high", slice: "s1", session: SESSION, change: "alpha", time: "2026-09-01T10:01:00Z", reason: "auth" },
      { kind: "batch-blocked", slice: "s1", session: SESSION, change: "alpha", time: "2026-09-01T10:02:00Z" },
      { kind: "verify-recheck-pass", slice: "s1", session: SESSION, change: "alpha", commands: [{ command: "true", exit: 0 }], time: "2026-09-01T10:03:00Z" },
      OLD_VERIFIER_RECORD,
      { kind: "recheck-pass", slice: "s1", session: SESSION, change: "alpha", verdict_attempt: 1, time: "2026-09-01T10:06:00Z" },
      { kind: "escalated", slice: "s1", session: SESSION, change: "alpha", time: "2026-09-01T10:07:00Z" },
    ];
    mkdirSync(path.dirname(verdictsFile), { recursive: true });
    writeFileSync(verdictsFile, retired.map((line) => `${JSON.stringify(line)}\n`).join(""));
    const log = readVerdicts(verdictsFile);
    assert.deepEqual(log.entries.map((entry) => entry.kind), ["arm", "escalated"]);
    assert.equal(log.skippedLines, 0);
  });

  test("a write that fails returns false and logs telemetry-write-failed instead of throwing", () => {
    writeFileSync(path.join(stateDirectory, "runs"), "a file where the runs directory belongs");
    assert.equal(appendMarker(verdictsFile, { kind: "arm", slice: "2", session: SESSION, change: null }), false);
    const events = readFileSync(path.join(stateDirectory, "events.jsonl"), "utf8");
    assert.match(events, /"event":"telemetry-write-failed"/);
  });
});

function writtenOf(pairs: readonly string[]): ReadonlyMap<string, string> {
  return new Map(pairs.map(splitPair));
}

describe("the pairs that arm a slice", () => {
  test("active_slice=<X> together with verify_green=false arms X over no slice or another slice", () => {
    assert.equal(newlyArmedSliceOf("none", writtenOf(["mode=plan", "active_slice=3", "verify_green=false"])), "3");
    assert.equal(newlyArmedSliceOf("2", writtenOf(["active_slice=3", "verify_green=false"])), "3");
  });

  test("active_slice=none, a slice without verify_green=false, or a green slice arms nothing", () => {
    assert.equal(newlyArmedSliceOf("none", writtenOf(["active_slice=none", "verify_green=false"])), undefined);
    assert.equal(newlyArmedSliceOf("none", writtenOf(["active_slice=3"])), undefined);
    assert.equal(newlyArmedSliceOf("none", writtenOf(["active_slice=3", "verify_green=true"])), undefined);
  });

  test("naming the slice already armed again, as a resume does, arms nothing", () => {
    assert.equal(newlyArmedSliceOf("3", writtenOf(["mode=plan", "active_slice=3", "verify_green=false"])), undefined);
  });
});
