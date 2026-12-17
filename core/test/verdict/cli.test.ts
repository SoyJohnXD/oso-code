import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import {
  EVENTS_LOG,
  REPOSITORY_RUNS_DIR,
  repositoryRoot,
  STATE_FILE,
  type StateSubject,
  withStateSandbox,
} from "../support/state-sandbox.ts";

const CLI_SUBJECT: StateSubject = {
  name: "core/src/bin/oso-state.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "oso-state.ts")],
};

const VERDICTS_LOG = `${REPOSITORY_RUNS_DIR}/verdicts.jsonl`;
const REPORT_MARKERS = [
  { kind: "arm", slice: "1", session: "ses-report", change: "alpha", time: "2026-09-01T10:00:00Z" },
  { kind: "escalated", slice: "1", session: "ses-report", change: "alpha", time: "2026-09-01T10:05:00Z" },
  { kind: "arm", slice: "3", session: "ses-report", change: "alpha", time: "2026-09-01T11:00:00Z" },
]
  .map((marker) => `${JSON.stringify(marker)}\n`)
  .join("");

function verdictLines(content: string): Record<string, unknown>[] {
  return content
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe("oso-state set writes an arm marker when it arms a slice", () => {
  test("active_slice=<X> with verify_green=false appends one arm marker naming the slice, session and change", () => {
    withStateSandbox("workspace", (sandbox) => {
      assert.equal(sandbox.run(CLI_SUBJECT, ["--session", "ses-arm", "set", "auto_change=alpha"]).exit, 0);
      const armingPairs = ["mode=plan", "active_slice=2", "verify_green=false"];
      const armed = sandbox.run(CLI_SUBJECT, ["--session", "ses-arm", "set", ...armingPairs]);
      assert.equal(armed.exit, 0, armed.stderr);
      const log = sandbox.read(VERDICTS_LOG);
      assert.equal(log.kind, "file");
      const [marker, ...rest] = verdictLines(log.kind === "file" ? log.content : "");
      assert.deepEqual(rest, []);
      const { time, ...named } = marker ?? {};
      assert.deepEqual(named, { kind: "arm", slice: "2", session: "ses-arm", change: "alpha" });
      assert.match(String(time), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    });
  });

  test("a set that closes, moves or greens a slice writes no marker, and a change never armed is null", () => {
    withStateSandbox("workspace", (sandbox) => {
      for (const pairs of [["active_slice=none", "verify_green=false"], ["active_slice=3"], ["verify_green=true"]]) {
        assert.equal(sandbox.run(CLI_SUBJECT, ["--session", "ses-arm", "set", ...pairs]).exit, 0);
      }
      assert.deepEqual(sandbox.read(VERDICTS_LOG), { kind: "absent" });
      sandbox.run(CLI_SUBJECT, ["--session", "ses-arm", "set", "active_slice=4", "verify_green=false"]);
      const log = sandbox.read(VERDICTS_LOG);
      assert.equal(verdictLines(log.kind === "file" ? log.content : "")[0]?.["change"], null);
    });
  });

  test("re-arming the slice already armed writes no second marker", () => {
    withStateSandbox("workspace", (sandbox) => {
      const armingPairs = ["--session", "ses-arm", "set", "mode=plan", "active_slice=1", "verify_green=false"];
      assert.equal(sandbox.run(CLI_SUBJECT, armingPairs).exit, 0);
      assert.equal(sandbox.run(CLI_SUBJECT, armingPairs).exit, 0);
      const log = sandbox.read(VERDICTS_LOG);
      assert.equal(verdictLines(log.kind === "file" ? log.content : "").filter((line) => line["kind"] === "arm").length, 1);
      const metrics = JSON.parse(sandbox.run(CLI_SUBJECT, ["report", "--json"]).stdout) as Record<string, unknown>;
      assert.equal(metrics["active_slice"], "1");
    });
  });

  test("an arm marker that cannot be written logs telemetry-write-failed and never blocks the set", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [REPOSITORY_RUNS_DIR]: "a file where the runs directory belongs" });
      const armed = sandbox.run(CLI_SUBJECT, ["--session", "ses-arm", "set", "active_slice=2", "verify_green=false"]);
      assert.equal(armed.exit, 0, armed.stderr);
      assert.match(armed.stdout, /^active_slice=2$/m);
      assert.ok(sandbox.eventLogLines().some((line) => line.includes('"event":"telemetry-write-failed"')));
    });
  });
});

describe("oso-state mark", () => {
  test("appends one marker of the word for the armed slice, naming the session and change", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: "mode=plan\nactive_slice=2\nverify_green=false\nauto_change=alpha\n" });
      for (const word of ["diagnosed", "escalated", "empty-result"]) {
        const marked = sandbox.run(CLI_SUBJECT, ["--session", "ses-mark", "mark", word]);
        assert.equal(marked.exit, 0, marked.stderr);
      }
      const log = sandbox.read(VERDICTS_LOG);
      const markers = verdictLines(log.kind === "file" ? log.content : "").map(({ time, ...named }) => named);
      assert.deepEqual(
        markers,
        ["diagnosed", "escalated", "empty-result"].map((kind) => ({ kind, slice: "2", session: "ses-mark", change: "alpha" })),
      );
    });
  });

  test("is refused with no armed slice or a word outside the three, and writes nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: "mode=plan\nactive_slice=none\nverify_green=true\n" });
      const unarmed = sandbox.run(CLI_SUBJECT, ["--session", "ses-mark", "mark", "diagnosed"]);
      assert.equal(unarmed.exit, 1);
      assert.equal(unarmed.stderr, "oso-state: mark diagnosed refused: no slice is armed\n");
      sandbox.seed({ [STATE_FILE]: "mode=plan\nactive_slice=2\nverify_green=false\n" });
      const unknown = sandbox.run(CLI_SUBJECT, ["--session", "ses-mark", "mark", "fixed"]);
      assert.equal(unknown.exit, 1);
      assert.equal(unknown.stderr, "oso-state: mark refused: fixed is not one of diagnosed, escalated, empty-result\n");
      assert.deepEqual(sandbox.read(VERDICTS_LOG), { kind: "absent" });
    });
  });

  test("a marker that cannot be written logs telemetry-write-failed and never blocks", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({
        [STATE_FILE]: "mode=plan\nactive_slice=2\nverify_green=false\n",
        [REPOSITORY_RUNS_DIR]: "a file where the runs directory belongs",
      });
      const marked = sandbox.run(CLI_SUBJECT, ["--session", "ses-mark", "mark", "empty-result"]);
      assert.equal(marked.exit, 0, marked.stderr);
      assert.ok(sandbox.eventLogLines().some((line) => line.includes('"event":"telemetry-write-failed"')));
    });
  });
});

describe("oso-state report", () => {
  test("prints the metrics as a table, and the same fields as JSON under --json, with no --session", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [VERDICTS_LOG]: REPORT_MARKERS, [EVENTS_LOG]: "" });
      const table = sandbox.run(CLI_SUBJECT, ["report"]);
      assert.equal(table.exit, 0, table.stderr);
      assert.match(table.stdout, /^active slice\s+none — no slice is armed$/m);
      assert.match(table.stdout, /^escalated slices\s+1$/m);
      assert.doesNotMatch(table.stdout, /first-fail|rounds|unreceipted/);
      const json = sandbox.run(CLI_SUBJECT, ["report", "--json"]);
      assert.equal(json.exit, 0, json.stderr);
      const metrics = JSON.parse(json.stdout) as Record<string, unknown>;
      assert.equal(metrics["active_slice"], null);
      assert.equal(metrics["escalated_slices"], 1);
    });
  });

  test("the state file's active slice is read and named", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [VERDICTS_LOG]: REPORT_MARKERS, [EVENTS_LOG]: "", [STATE_FILE]: "mode=plan\nactive_slice=3\n" });
      const table = sandbox.run(CLI_SUBJECT, ["report"]);
      assert.equal(table.exit, 0, table.stderr);
      assert.match(table.stdout, /^active slice\s+3$/m);
      const metrics = JSON.parse(sandbox.run(CLI_SUBJECT, ["report", "--json"]).stdout) as Record<string, unknown>;
      assert.equal(metrics["active_slice"], "3");
    });
  });

  test("an unknown flag is a usage error", () => {
    withStateSandbox("workspace", (sandbox) => {
      const refused = sandbox.run(CLI_SUBJECT, ["report", "--all"]);
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /^usage: oso-state/);
    });
  });
});
