import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { REPOSITORY_RUNS_DIR, type StateSandbox, withStateSandbox } from "../support/state-sandbox.ts";
import { CLI_SUBJECT, linesOf, osoInSession } from "../support/state-cli.ts";

const VERDICTS_LOG = `${REPOSITORY_RUNS_DIR}/verdicts.jsonl`;
const SESSION = "ses-caps";

function oso(sandbox: StateSandbox, ...args: string[]) {
  return osoInSession(sandbox, SESSION, ...args);
}

function launch(sandbox: StateSandbox, slice: string, route = "fresh", child?: string) {
  const tail = child === undefined ? [] : [child];
  return oso(sandbox, "applier-launch", slice, "sonnet", "default", "low", route, ...tail);
}

function done(sandbox: StateSandbox, slice: string, outcome: string) {
  return oso(sandbox, "applier-done", slice, "child-1", outcome);
}

function armed(sandbox: StateSandbox, slice: string): void {
  oso(sandbox, "set", "auto_change=alpha");
  oso(sandbox, "set", `active_slice=${slice}`, "verify_green=false");
}

function escalationsOf(sandbox: StateSandbox): number {
  return linesOf(sandbox, VERDICTS_LOG).filter((line) => line["kind"] === "escalated").length;
}

function verdictAt(slice: string, time: string): string {
  const record = {
    time,
    host: "claude",
    session: SESSION,
    change: "alpha",
    slice,
    attempt: 1,
    role: "verifier",
    model: "opus",
    verdict: "fail",
    verdict_shape: "valid",
    escalated: false,
  };
  return `${JSON.stringify(record)}\n`;
}

describe("oso-state applier-launch caps a slice's fix launches", () => {
  test("the build and four fix launches are allowed and the fifth fix launch is refused naming the cap", () => {
    withStateSandbox("workspace", (sandbox) => {
      armed(sandbox, "s1");
      for (let count = 0; count < 5; count += 1) assert.equal(launch(sandbox, "s1").exit, 0, `launch ${count + 1}`);
      const refused = launch(sandbox, "s1");
      assert.notEqual(refused.exit, 0);
      assert.match(refused.stderr, /fix launch/);
      assert.match(refused.stderr, /4/);
      assert.match(refused.stderr, /escalat/);
    });
  });

  test("a continued launch counts as a fix launch", () => {
    withStateSandbox("workspace", (sandbox) => {
      armed(sandbox, "s1");
      assert.equal(launch(sandbox, "s1").exit, 0);
      for (let count = 0; count < 4; count += 1) assert.equal(launch(sandbox, "s1", "continued", "child-1").exit, 0);
      assert.notEqual(launch(sandbox, "s1", "continued", "child-1").exit, 0);
    });
  });

  test("an escalated mark recorded after the arming allows the launch", () => {
    withStateSandbox("workspace", (sandbox) => {
      armed(sandbox, "s1");
      for (let count = 0; count < 5; count += 1) launch(sandbox, "s1");
      assert.notEqual(launch(sandbox, "s1").exit, 0);
      assert.equal(oso(sandbox, "mark", "escalated").exit, 0);
      assert.equal(launch(sandbox, "s1").exit, 0);
    });
  });

  test("another slice's launches never count against the slice", () => {
    withStateSandbox("workspace", (sandbox) => {
      armed(sandbox, "s1");
      for (let count = 0; count < 5; count += 1) launch(sandbox, "s1");
      assert.equal(launch(sandbox, "s2").exit, 0);
    });
  });
});

describe("oso-state applier-done escalates a slice after two consecutive blocked reports", () => {
  test("two consecutive blocked reports write the escalated mark and say so", () => {
    withStateSandbox("workspace", (sandbox) => {
      armed(sandbox, "s1");
      const first = done(sandbox, "s1", "blocked");
      assert.equal(first.exit, 0);
      assert.equal(escalationsOf(sandbox), 0);
      const second = done(sandbox, "s1", "blocked");
      assert.equal(second.exit, 0);
      assert.match(second.stdout, /escalated/);
      assert.equal(escalationsOf(sandbox), 1);
    });
  });

  test("a done report between two blocked ones resets the streak", () => {
    withStateSandbox("workspace", (sandbox) => {
      armed(sandbox, "s1");
      done(sandbox, "s1", "blocked");
      done(sandbox, "s1", "done");
      done(sandbox, "s1", "blocked");
      assert.equal(escalationsOf(sandbox), 0);
    });
  });

  test("blocked reports of different slices never form a streak", () => {
    withStateSandbox("workspace", (sandbox) => {
      armed(sandbox, "s1");
      done(sandbox, "s1", "blocked");
      done(sandbox, "s2", "blocked");
      assert.equal(escalationsOf(sandbox), 0);
    });
  });
});

describe("oso-state report flags over-verified slices", () => {
  function setup(sandbox: StateSandbox, verdicts: number): void {
    armed(sandbox, "s1");
    launch(sandbox, "s1");
    const later = Date.now() + 60 * 60 * 1000;
    const lines = Array.from({ length: verdicts }, (_, index) => verdictAt("s1", new Date(later + index).toISOString()));
    const current = sandbox.read(VERDICTS_LOG);
    sandbox.seed({ [VERDICTS_LOG]: `${current.kind === "file" ? current.content : ""}${lines.join("")}` });
  }

  test("a slice with more than twice as many verdicts as launches is listed in text and JSON", () => {
    withStateSandbox("workspace", (sandbox) => {
      setup(sandbox, 3);
      const metrics = JSON.parse(sandbox.run(CLI_SUBJECT, ["report", "--json"]).stdout) as Record<string, unknown>;
      assert.deepEqual(metrics["over_verified"], [{ slice: "s1", verdicts: 3, launches: 1 }]);
      assert.match(sandbox.run(CLI_SUBJECT, ["report"]).stdout, /^over-verified slices\s+s1: 3 verdicts for 1 launch$/m);
    });
  });

  test("a slice at exactly twice its launches is not listed", () => {
    withStateSandbox("workspace", (sandbox) => {
      setup(sandbox, 2);
      const metrics = JSON.parse(sandbox.run(CLI_SUBJECT, ["report", "--json"]).stdout) as Record<string, unknown>;
      assert.deepEqual(metrics["over_verified"], []);
      assert.match(sandbox.run(CLI_SUBJECT, ["report"]).stdout, /^over-verified slices\s+none$/m);
    });
  });
});
