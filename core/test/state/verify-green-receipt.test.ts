import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import {
  REPOSITORY_RUNS_DIR,
  repositoryRoot,
  STATE_FILE,
  type StateSandbox,
  type StateSubject,
  withStateSandbox,
} from "../support/state-sandbox.ts";

const CLI_SUBJECT: StateSubject = {
  name: "core/src/bin/oso-state.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "oso-state.ts")],
};

const VERDICTS_LOG = `${REPOSITORY_RUNS_DIR}/verdicts.jsonl`;
const SESSION = "ses-receipt";
const ARMED_STATE = `mode=plan\nactive_slice=1\nverify_green=false\nsession=${SESSION}\n`;
const GREEN_PAIRS = ["mode=plan", "active_slice=none", "verify_green=true"];
const UNRECEIPTED_EVENT = '"event":"verify-green-unreceipted"';

function armMarker(slice: string, time: string): string {
  return JSON.stringify({ kind: "arm", slice, session: SESSION, change: "alpha", time });
}

function verifierRecord(slice: string, time: string, verdict: string, verdictShape = "valid"): string {
  return JSON.stringify({
    time,
    host: "claude",
    session: SESSION,
    change: "alpha",
    slice,
    attempt: 1,
    role: "verifier",
    model: "opus",
    verdict,
    verdict_shape: verdictShape,
    escalated: false,
  });
}

function seedArmedSlice(sandbox: StateSandbox, verdictLines: readonly string[]): void {
  sandbox.seed({ [STATE_FILE]: ARMED_STATE, [VERDICTS_LOG]: verdictLines.map((line) => `${line}\n`).join("") });
}

function stateContent(sandbox: StateSandbox): string {
  const state = sandbox.read(STATE_FILE);
  return state.kind === "file" ? state.content : "";
}

for (const verb of ["set", "close-slice"] as const) {
  const argv = verb === "set" ? ["--session", SESSION, "set", ...GREEN_PAIRS] : ["--session", SESSION, "close-slice", "1"];

  describe(`oso-state ${verb} writes verify_green=true with no verifier receipt to read`, () => {
    test("allows the write over no record and logs no unreceipted event", () => {
      withStateSandbox("workspace", (sandbox) => {
        seedArmedSlice(sandbox, [armMarker("1", "2026-09-01T10:00:00Z")]);
        const allowed = sandbox.run(CLI_SUBJECT, argv);
        assert.equal(allowed.exit, 0, allowed.stderr);
        assert.match(stateContent(sandbox), /^active_slice=none$/m);
        assert.match(stateContent(sandbox), /^verify_green=true$/m);
        assert.ok(!sandbox.eventLogLines().some((line) => line.includes(UNRECEIPTED_EVENT)));
      });
    });

    for (const [verdict, shape] of [
      ["fail", "valid"],
      ["blocked", "valid"],
      ["none", "malformed"],
    ] as const) {
      test(`a newest ${shape === "malformed" ? "malformed" : verdict} record left by the retired verifier never refuses`, () => {
        withStateSandbox("workspace", (sandbox) => {
          seedArmedSlice(sandbox, [
            armMarker("1", "2026-09-01T10:00:00Z"),
            verifierRecord("1", "2026-09-01T10:10:00Z", verdict, shape),
          ]);
          const allowed = sandbox.run(CLI_SUBJECT, argv);
          assert.equal(allowed.exit, 0, allowed.stderr);
          assert.match(stateContent(sandbox), /^verify_green=true$/m);
        });
      });
    }
  });
}

describe("a state file written before waves were retired still reads and drops its retired key", () => {
  const OLD_STATE = `mode=plan\nactive_slice=wave-1\nverify_green=true\ngreen_slice=s1\nsession=${SESSION}\n`;

  test("show and get read it, and the next set rewrites it without green_slice", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: OLD_STATE });
      const shown = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "show"]);
      assert.deepEqual(shown, { exit: 0, stdout: OLD_STATE, stderr: "" });
      assert.equal(sandbox.run(CLI_SUBJECT, ["--session", SESSION, "get", "active_slice"]).stdout, "wave-1\n");
      const set = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "set", "active_slice=none", "verify_green=false"]);
      assert.equal(set.exit, 0, set.stderr);
      assert.equal(stateContent(sandbox), `mode=plan\nactive_slice=none\nverify_green=false\nsession=${SESSION}\n`);
    });
  });

  test("close drops green_slice beside the flow keys, so a file left with only its session is removed", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: OLD_STATE });
      const closed = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "close"]);
      assert.equal(closed.exit, 0, closed.stderr);
      assert.deepEqual(sandbox.read(STATE_FILE), { kind: "absent" });
    });
  });
});
