import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { osoInSession } from "../support/state-cli.ts";
import {
  provedTheStateSubjectIsMeasurable,
  REPOSITORY_RUNS_DIR,
  skipUnlessSpawnable,
  STATE_SUBJECT,
  withStateSandbox,
  type StateSandbox,
} from "../support/state-sandbox.ts";

const SESSION = "signals-run";
const OTHER_SESSION = "signals-resumed";
const JOURNAL = `${REPOSITORY_RUNS_DIR}/demo.log`;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

provedTheStateSubjectIsMeasurable();

function valueOf(sandbox: StateSandbox, session: string, key: string): string {
  return osoInSession(sandbox, session, "get", key).stdout.trim();
}

function journalOf(sandbox: StateSandbox): string {
  const read = sandbox.read(JOURNAL);
  return read.kind === "file" ? read.content : "";
}

function eventsNamed(sandbox: StateSandbox, name: string): string[] {
  return sandbox.eventLogLines().filter((line) => line.includes(`"event":"${name}"`));
}

describe(`${STATE_SUBJECT.name}: the environment report`, { skip: skipUnlessSpawnable(STATE_SUBJECT) }, () => {
  test("env-report appends an env-report milestone to the run journal and logs an env-report event with the text", () => {
    withStateSandbox("workspace", (sandbox) => {
      osoInSession(sandbox, SESSION, "set", "auto=running", "auto_change=demo");
      const run = osoInSession(sandbox, SESSION, "env-report", "gate.js is missing");
      assert.equal(run.exit, 0, run.stderr);
      assert.match(journalOf(sandbox), /Z env-report: gate\.js is missing\n$/);
      const events = eventsNamed(sandbox, "env-report");
      assert.equal(events.length, 1);
      assert.match(events[0] as string, /gate\.js is missing/);
      assert.equal(valueOf(sandbox, SESSION, "auto"), "running");
    });
  });

  test("env-report --park parks a live run in the same call", () => {
    withStateSandbox("workspace", (sandbox) => {
      osoInSession(sandbox, SESSION, "set", "auto=running", "auto_change=demo");
      const run = osoInSession(sandbox, SESSION, "env-report", "--park", "the teardown failed");
      assert.equal(run.exit, 0, run.stderr);
      assert.equal(valueOf(sandbox, SESSION, "auto"), "parked");
      assert.match(journalOf(sandbox), /env-report: the teardown failed/);
      assert.equal(eventsNamed(sandbox, "env-report").length, 1);
    });
  });

  test("env-report --park is refused with a message when no live run is armed, and writes nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      const run = osoInSession(sandbox, SESSION, "env-report", "--park", "the teardown failed");
      assert.notEqual(run.exit, 0);
      assert.match(run.stderr, /no live unattended run/);
      assert.deepEqual(eventsNamed(sandbox, "env-report"), []);
      assert.equal(sandbox.read(JOURNAL).kind, "absent");
    });
  });

  test("env-report without --park leaves the run flags alone and refuses an empty text", () => {
    withStateSandbox("workspace", (sandbox) => {
      osoInSession(sandbox, SESSION, "set", "auto=running", "auto_change=demo");
      assert.notEqual(osoInSession(sandbox, SESSION, "env-report", "").exit, 0);
      assert.notEqual(osoInSession(sandbox, SESSION, "env-report", "--park").exit, 0);
    });
  });
});

describe(`${STATE_SUBJECT.name}: the run clock`, { skip: skipUnlessSpawnable(STATE_SUBJECT) }, () => {
  test("auto=running records the run start and the session start, and a resume keeps the run start", () => {
    withStateSandbox("workspace", (sandbox) => {
      osoInSession(sandbox, SESSION, "set", "auto=running", "auto_change=demo");
      const runStart = valueOf(sandbox, SESSION, "run_started");
      assert.match(runStart, TIMESTAMP);
      assert.match(valueOf(sandbox, SESSION, "session_started"), TIMESTAMP);

      assert.equal(osoInSession(sandbox, OTHER_SESSION, "resume", "--owner-gone").exit, 0);
      assert.equal(valueOf(sandbox, OTHER_SESSION, "run_started"), runStart);
      assert.match(valueOf(sandbox, OTHER_SESSION, "session_started"), TIMESTAMP);

      osoInSession(sandbox, OTHER_SESSION, "set", "auto=parked");
      osoInSession(sandbox, OTHER_SESSION, "set", "auto=running");
      assert.equal(valueOf(sandbox, OTHER_SESSION, "run_started"), runStart);
    });
  });

  test("a run that was done and is armed again starts a new run clock", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({
        [`.local/state/oso-code/{repo}.state`]:
          "mode=plan\nauto=done\nauto_change=demo\nrun_started=2020-01-01T00:00:00Z\nsession=" + SESSION + "\n",
      });
      osoInSession(sandbox, SESSION, "set", "auto=running");
      assert.notEqual(valueOf(sandbox, SESSION, "run_started"), "2020-01-01T00:00:00Z");
    });
  });
});
