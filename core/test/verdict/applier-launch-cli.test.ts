import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  REPOSITORY_RUNS_DIR,
  type StateSandbox,
  withStateSandbox,
} from "../support/state-sandbox.ts";
import { CLI_SUBJECT, linesOf, osoInSession } from "../support/state-cli.ts";

const LAUNCHES_LOG = `${REPOSITORY_RUNS_DIR}/launches.jsonl`;
const SESSION = "ses-applier";
const APPLIER_USAGE_LINE =
  "       oso-state [--session <id>] applier-launch <slice> <model> <effort> <risk> [inline|fresh|continued] [child]\n";

function oso(sandbox: StateSandbox, ...args: string[]) {
  return osoInSession(sandbox, SESSION, ...args);
}

function applierLaunch(sandbox: StateSandbox, ...args: string[]) {
  return sandbox.run(CLI_SUBJECT, ["applier-launch", ...args]);
}

describe("oso-state applier-launch", () => {
  test("records each launch with its slice, model, effort, risk and the change it belongs to", () => {
    withStateSandbox("workspace", (sandbox) => {
      assert.equal(oso(sandbox, "set", "auto_change=alpha").exit, 0);
      assert.equal(applierLaunch(sandbox, "s1", "haiku", "low", "low").exit, 0);
      assert.equal(applierLaunch(sandbox, "s2", "sonnet", "default", "none").exit, 0);
      const launches = linesOf(sandbox, LAUNCHES_LOG).map(({ time, ...named }) => named);
      assert.deepEqual(launches, [
        { kind: "launch", slice: "s1", model: "haiku", effort: "low", risk: "low", change: "alpha", session: null, route: "fresh", child: null },
        { kind: "launch", slice: "s2", model: "sonnet", effort: "default", risk: "none", change: "alpha", session: null, route: "fresh", child: null },
      ]);
    });
  });

  test("accepts the --session flag every write verb takes and records the session with the launch", () => {
    withStateSandbox("workspace", (sandbox) => {
      assert.equal(oso(sandbox, "set", "auto_change=alpha").exit, 0);
      assert.equal(oso(sandbox, "applier-launch", "s1", "haiku", "low", "low").exit, 0);
      const launches = linesOf(sandbox, LAUNCHES_LOG).map(({ time, ...named }) => named);
      assert.deepEqual(launches, [
        { kind: "launch", slice: "s1", model: "haiku", effort: "low", risk: "low", change: "alpha", session: SESSION, route: "fresh", child: null },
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
        ["s1", "haiku", "low", "low", "fresh", "agent-1", "extra"],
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
