import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { osoInSession } from "../support/state-cli.ts";
import {
  provedTheStateSubjectIsMeasurable,
  REPOSITORY_RUNS_DIR,
  skipUnlessSpawnable,
  STATE_FILE,
  STATE_SUBJECT,
  withStateSandbox,
  type StateSandbox,
} from "../support/state-sandbox.ts";

const SESSION = "live-run";
const NEW_SESSION = "second-window";
const LIVE_MARKER = `${REPOSITORY_RUNS_DIR}/live-auto`;
const WAVES = `${REPOSITORY_RUNS_DIR}/waves.jsonl`;

provedTheStateSubjectIsMeasurable();

function waveRecord(wave: string, change: string | null): string {
  return `${JSON.stringify({ kind: "wave", wave, change, session: SESSION })}\n`;
}

function sessionStart(source: string): string {
  return `{"session_id":"${SESSION}","cwd":"{cwd}","hook_event_name":"SessionStart","source":"${source}"}`;
}

const COMMIT_CALL = `{"session_id":"${SESSION}","cwd":"{cwd}","hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"git commit -m x"}}`;

function gateRun(sandbox: StateSandbox, gate: string, stdin: string) {
  return withHookEnvironment({ HOME: sandbox.home }, () =>
    runGate([gate], spawnedEnvelope(sandbox.expandJson(stdin), process.env)),
  );
}

describe(`${STATE_SUBJECT.name}: a live unattended run`, { skip: skipUnlessSpawnable(STATE_SUBJECT) }, () => {
  test("set auto=running is refused without an auto_change, and writes nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      const run = osoInSession(sandbox, SESSION, "set", "auto=running");
      assert.notEqual(run.exit, 0);
      assert.match(run.stderr, /auto=running needs auto_change/);
      assert.deepEqual(sandbox.read(STATE_FILE), { kind: "absent" });
    });
  });

  test("set auto=running is accepted with an auto_change in the same call or one already recorded", () => {
    withStateSandbox("workspace", (sandbox) => {
      assert.equal(osoInSession(sandbox, SESSION, "set", "auto=running", "auto_change=demo").exit, 0);
      assert.equal(osoInSession(sandbox, SESSION, "set", "auto=parked").exit, 0);
      assert.equal(osoInSession(sandbox, SESSION, "set", "auto=running").exit, 0);
      assert.deepEqual(sandbox.read(LIVE_MARKER), { kind: "file", content: "auto=running\nauto_change=demo\n" });
    });
  });

  test("a parked run whose state is lost is told to re-arm it parked, and is never told to continue", () => {
    withStateSandbox("workspace", (sandbox) => {
      osoInSession(sandbox, SESSION, "set", "mode=plan", "auto=running", "auto_change=demo");
      osoInSession(sandbox, SESSION, "set", "auto=parked");
      assert.deepEqual(sandbox.read(LIVE_MARKER), { kind: "file", content: "auto=parked\nauto_change=demo\n" });
      rmSync(path.join(sandbox.home, STATE_FILE.replace("{repo}", sandbox.repositoryKey)));
      const rearm = `oso-state --session ${SESSION} set mode=plan auto=parked auto_change=demo`;
      const reanchored = gateRun(sandbox, "reanchor", sessionStart("resume"));
      assert.ok(reanchored.stdout.includes(rearm), reanchored.stdout);
      assert.doesNotMatch(reanchored.stdout, /continue it now/);
      const commit = gateRun(sandbox, "pretooluse", COMMIT_CALL);
      assert.ok(commit.stdout.includes(rearm), commit.stdout);
    });
  });

  test("auto=done and clear both drop the marker that makes a lost state deny", () => {
    withStateSandbox("workspace", (sandbox) => {
      osoInSession(sandbox, SESSION, "set", "auto=running", "auto_change=demo");
      osoInSession(sandbox, SESSION, "set", "auto=done");
      assert.deepEqual(sandbox.read(LIVE_MARKER), { kind: "absent" });
      osoInSession(sandbox, SESSION, "set", "auto=running", "auto_change=demo");
      osoInSession(sandbox, SESSION, "clear");
      assert.deepEqual(sandbox.read(LIVE_MARKER), { kind: "absent" });
    });
  });

  test("with no auto_change the journal goes to the change the newest wave record names", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({
        [STATE_FILE]: `mode=plan\nsession=${SESSION}\n`,
        [WAVES]: waveRecord("wave-1", "alpha") + waveRecord("wave-2", "beta"),
      });
      assert.match(osoInSession(sandbox, SESSION, "journal", "--path").stdout, /runs[\\/][0-9a-f]+[\\/]beta\.log\n$/);
    });
  });

  test("with no auto_change and no change on any wave the journal falls back to run.log", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: `mode=plan\nsession=${SESSION}\n`, [WAVES]: waveRecord("wave-1", null) });
      assert.match(osoInSession(sandbox, SESSION, "journal", "--path").stdout, /run\.log\n$/);
    });
  });

  test("a journal line written while the state is missing is logged as such", () => {
    withStateSandbox("workspace", (sandbox) => {
      osoInSession(sandbox, SESSION, "journal", "a milestone");
      assert.ok(sandbox.eventLogLines().some((line) => line.includes('"event":"journal-state-missing"')));
    });
  });

  test("resume hands the live run's state to the calling session, and refuses when no run is live", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: `mode=plan\nauto=running\nauto_change=demo\nsession=${SESSION}\n` });
      assert.equal(osoInSession(sandbox, NEW_SESSION, "resume").exit, 0);
      assert.match(osoInSession(sandbox, NEW_SESSION, "show").stdout, new RegExp(`session=${NEW_SESSION}`));
      osoInSession(sandbox, NEW_SESSION, "set", "auto=done");
      const refused = osoInSession(sandbox, NEW_SESSION, "resume");
      assert.notEqual(refused.exit, 0);
      assert.match(refused.stderr, /no live unattended run/);
    });
  });

  test("a session end then a resume leaves the armed run intact and re-anchors it", () => {
    withStateSandbox("workspace", (sandbox) => {
      osoInSession(sandbox, SESSION, "set", "mode=plan", "active_slice=3", "auto=running", "auto_change=demo");
      const before = sandbox.read(STATE_FILE);
      const teardown = gateRun(sandbox, "teardown", `{"session_id":"${SESSION}","cwd":"{cwd}"}`);
      assert.equal(teardown.exit, 0);
      assert.deepEqual(sandbox.read(STATE_FILE), before);
      const resumed = gateRun(sandbox, "reanchor", sessionStart("resume"));
      assert.match(resumed.stdout, /this session was resumed while a run was in flight/);
      assert.match(resumed.stdout, /runs[\\/]+[0-9a-f]+[\\/]+demo\.log/);
    });
  });
});
