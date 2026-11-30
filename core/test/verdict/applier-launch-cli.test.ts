import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import {
  REPOSITORY_RUNS_DIR,
  repositoryRoot,
  type StateSandbox,
  type StateSubject,
  withStateSandbox,
} from "../support/state-sandbox.ts";

const CLI_SUBJECT: StateSubject = {
  name: "core/src/bin/oso-state.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "oso-state.ts")],
};

const VERDICTS_LOG = `${REPOSITORY_RUNS_DIR}/verdicts.jsonl`;
const LAUNCHES_LOG = `${REPOSITORY_RUNS_DIR}/launches.jsonl`;
const SESSION = "ses-applier";
const APPLIER_USAGE_LINE = "       oso-state --session <id> applier-launch <slice> <model> <effort> <risk>\n";

function oso(sandbox: StateSandbox, ...args: string[]) {
  return sandbox.run(CLI_SUBJECT, ["--session", SESSION, ...args]);
}

function applierLaunch(sandbox: StateSandbox, ...args: string[]) {
  return sandbox.run(CLI_SUBJECT, ["applier-launch", ...args]);
}

function linesOf(sandbox: StateSandbox, file: string): Record<string, unknown>[] {
  const read = sandbox.read(file);
  if (read.kind !== "file") return [];
  return read.content
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

function verifierVerdict(slice: string, verdict: "pass" | "fail", time: string): Record<string, unknown> {
  return {
    time,
    host: "claude",
    session: SESSION,
    change: "alpha",
    slice,
    attempt: 1,
    role: "verifier",
    model: "opus",
    verdict,
    verdict_shape: "valid",
    escalated: false,
  };
}

function appendVerdicts(sandbox: StateSandbox, records: readonly Record<string, unknown>[]): void {
  const current = sandbox.read(VERDICTS_LOG);
  const existing = current.kind === "file" ? current.content : "";
  const appended = records.map((record) => `${JSON.stringify(record)}\n`).join("");
  sandbox.seed({ [VERDICTS_LOG]: `${existing}${appended}` });
}

function laterThanNow(): string {
  return new Date(Date.now() + 60 * 60 * 1000).toISOString();
}

describe("oso-state applier-launch", () => {
  test("records each launch with its slice, model, effort, risk and the change it belongs to", () => {
    withStateSandbox("workspace", (sandbox) => {
      assert.equal(oso(sandbox, "set", "auto_change=alpha").exit, 0);
      assert.equal(applierLaunch(sandbox, "s1", "haiku", "low", "low").exit, 0);
      assert.equal(applierLaunch(sandbox, "s2", "sonnet", "default", "none").exit, 0);
      const launches = linesOf(sandbox, LAUNCHES_LOG).map(({ time, ...named }) => named);
      assert.deepEqual(launches, [
        { kind: "launch", slice: "s1", model: "haiku", effort: "low", risk: "low", change: "alpha", session: null },
        { kind: "launch", slice: "s2", model: "sonnet", effort: "default", risk: "none", change: "alpha", session: null },
      ]);
    });
  });

  test("accepts the --session flag every write verb takes and records the session with the launch", () => {
    withStateSandbox("workspace", (sandbox) => {
      assert.equal(oso(sandbox, "set", "auto_change=alpha").exit, 0);
      assert.equal(oso(sandbox, "applier-launch", "s1", "haiku", "low", "low").exit, 0);
      const launches = linesOf(sandbox, LAUNCHES_LOG).map(({ time, ...named }) => named);
      assert.deepEqual(launches, [
        { kind: "launch", slice: "s1", model: "haiku", effort: "low", risk: "low", change: "alpha", session: SESSION },
      ]);
    });
  });

  test("is refused with the usage text for missing arguments, a bad risk, a bad effort, a bad slice id or an extra argument, and writes nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      const malformed = [
        [],
        ["s1", "haiku", "low"],
        ["s1", "haiku", "low", "medium"],
        ["s1", "haiku", "huge", "low"],
        ["s:1", "haiku", "low", "low"],
        ["s1", "haiku", "low", "low", "extra"],
      ];
      for (const args of malformed) {
        const refused = applierLaunch(sandbox, ...args);
        assert.equal(refused.exit, 1, `applier-launch ${args.join(" ")} should exit 1`);
        assert.ok(refused.stderr.includes(APPLIER_USAGE_LINE), refused.stderr);
      }
      assert.deepEqual(sandbox.read(LAUNCHES_LOG), { kind: "absent" });
    });
  });
});

describe("oso-state report crosses each slice's first verdict with its registered launch", () => {
  test("two launches on low-risk slices show one row per model in the low band, the failing first verdict counted against its model", () => {
    withStateSandbox("workspace", (sandbox) => {
      oso(sandbox, "set", "auto_change=alpha");
      oso(sandbox, "set", "active_slice=s1", "verify_green=false");
      assert.equal(applierLaunch(sandbox, "s1", "haiku", "low", "low").exit, 0);
      oso(sandbox, "set", "active_slice=s2", "verify_green=false");
      assert.equal(applierLaunch(sandbox, "s2", "sonnet", "low", "low").exit, 0);
      appendVerdicts(sandbox, [verifierVerdict("s1", "fail", laterThanNow()), verifierVerdict("s2", "pass", laterThanNow())]);

      const metrics = JSON.parse(sandbox.run(CLI_SUBJECT, ["report", "--json"]).stdout) as Record<string, unknown>;
      assert.deepEqual(metrics["applier_models"], [
        {
          risk: "low",
          model: "haiku",
          slices: 1,
          first_fail_slices: 1,
          first_fail_rate_percent: 100,
          rounds_per_slice: { max: 1, median: 1 },
        },
        {
          risk: "low",
          model: "sonnet",
          slices: 1,
          first_fail_slices: 0,
          first_fail_rate_percent: 0,
          rounds_per_slice: { max: 1, median: 1 },
        },
      ]);
      const table = sandbox.run(CLI_SUBJECT, ["report"]).stdout;
      assert.match(table, /^applier models\s+risk low, haiku: 100\.0 % first-fail \(1 of 1\), rounds max 1, median 1$/m);
      assert.match(table, /risk low, sonnet: 0\.0 % first-fail \(0 of 1\), rounds max 1, median 1$/m);
    });
  });

  test("a slice armed with no launch registered reads under the unregistered row, never dropped", () => {
    withStateSandbox("workspace", (sandbox) => {
      oso(sandbox, "set", "auto_change=alpha");
      oso(sandbox, "set", "active_slice=s3", "verify_green=false");
      appendVerdicts(sandbox, [verifierVerdict("s3", "fail", laterThanNow())]);

      const metrics = JSON.parse(sandbox.run(CLI_SUBJECT, ["report", "--json"]).stdout) as Record<string, unknown>;
      assert.deepEqual(metrics["applier_models"], [
        {
          risk: null,
          model: null,
          slices: 1,
          first_fail_slices: 1,
          first_fail_rate_percent: 100,
          rounds_per_slice: { max: 1, median: 1 },
        },
      ]);
      assert.match(sandbox.run(CLI_SUBJECT, ["report"]).stdout, /^applier models\s+unregistered: 100\.0 % first-fail \(1 of 1\), rounds max 1, median 1$/m);
    });
  });
});
