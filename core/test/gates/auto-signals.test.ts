import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { runGate, type GateRun } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { osoInSession } from "../support/state-cli.ts";
import {
  provedTheStateSubjectIsMeasurable,
  skipUnlessSpawnable,
  STATE_FILE,
  STATE_SUBJECT,
  withStateSandbox,
  type StateSandbox,
} from "../support/state-sandbox.ts";

const SESSION = "signals-gate";
const NEW_SESSION = "signals-gate-new";
const TRANSCRIPT = "transcripts/main.jsonl";
const TIME_LINE = /run started \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ, session started \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ, now \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ/;

provedTheStateSubjectIsMeasurable();

function gateRun(sandbox: StateSandbox, gate: string, payload: Readonly<Record<string, unknown>>): GateRun {
  const stdin = JSON.stringify({ cwd: "{cwd}", ...payload });
  return withHookEnvironment({ HOME: sandbox.home }, () =>
    runGate([gate], spawnedEnvelope(sandbox.expandJson(stdin), process.env)),
  );
}

function stop(sandbox: StateSandbox, session = SESSION): GateRun {
  return gateRun(sandbox, "autocontinue", {
    session_id: session,
    hook_event_name: "Stop",
    transcript_path: `{home}/${TRANSCRIPT}`,
  });
}

function sessionStart(sandbox: StateSandbox, source: string, session = SESSION): GateRun {
  return gateRun(sandbox, "reanchor", { session_id: session, hook_event_name: "SessionStart", source });
}

function textLine(id: string, text: string): string {
  return JSON.stringify({ type: "assistant", message: { id, role: "assistant", content: [{ type: "text", text }] } });
}

function toolLine(id: string): string {
  const call = { type: "tool_use", id: "t1", name: "Bash", input: {} };
  return JSON.stringify({ type: "assistant", message: { id, role: "assistant", content: [call] } });
}

function userLine(): string {
  return JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", content: "ok" }] } });
}

function transcript(sandbox: StateSandbox, lines: readonly string[]): void {
  sandbox.seed({ [TRANSCRIPT]: `${lines.join("\n")}\n` });
}

function arm(sandbox: StateSandbox, ...pairs: string[]): void {
  assert.equal(osoInSession(sandbox, SESSION, "set", "mode=plan", "auto_change=demo", ...pairs).exit, 0);
}

function textTurnEvents(run: GateRun): string[] {
  return run.events.filter((event) => event.event === "auto-text-turn").map((event) => event.command ?? "");
}

function contextOf(run: GateRun): string {
  return run.verdict.kind === "context" ? run.verdict.additionalContext : "";
}

function reasonOf(run: GateRun): string {
  return run.verdict.kind === "push" ? run.verdict.reason : "";
}

describe(`${STATE_SUBJECT.name}: the time line`, { skip: skipUnlessSpawnable(STATE_SUBJECT) }, () => {
  test("the continuation push under a running run carries the run start, session start and now", () => {
    withStateSandbox("workspace", (sandbox) => {
      arm(sandbox, "auto=running");
      const run = stop(sandbox);
      assert.equal(run.verdict.kind, "push");
      assert.match(reasonOf(run), TIME_LINE);
    });
  });

  test("the re-anchor context under a live run carries the time line, with the run start kept across a resume", () => {
    withStateSandbox("workspace", (sandbox) => {
      arm(sandbox, "auto=running");
      const runStart = osoInSession(sandbox, SESSION, "get", "run_started").stdout.trim();
      assert.equal(osoInSession(sandbox, NEW_SESSION, "resume", "--owner-gone").exit, 0);
      const anchored = sessionStart(sandbox, "resume", NEW_SESSION);
      assert.match(contextOf(anchored), TIME_LINE);
      assert.ok(contextOf(anchored).includes(`run started ${runStart},`), contextOf(anchored));
    });
  });

  test("a parked run is still live, so its re-anchor context carries the time line", () => {
    withStateSandbox("workspace", (sandbox) => {
      arm(sandbox, "auto=running", "active_slice=2");
      assert.equal(osoInSession(sandbox, SESSION, "set", "auto=parked").exit, 0);
      assert.match(contextOf(sessionStart(sandbox, "resume")), TIME_LINE);
    });
  });

  test("without an unattended run the re-anchor context carries no time line", () => {
    withStateSandbox("workspace", (sandbox) => {
      arm(sandbox, "active_slice=2");
      const anchored = sessionStart(sandbox, "resume");
      assert.equal(anchored.verdict.kind, "context");
      assert.doesNotMatch(contextOf(anchored), /run started/);
    });
  });

  test("a run armed before the clock existed still names now and marks the starts unrecorded", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: `mode=plan\nauto=running\nauto_change=demo\nsession=${SESSION}\n` });
      assert.match(reasonOf(stop(sandbox)), /run started unrecorded, session started unrecorded, now \d{4}-/);
    });
  });
});

describe(`${STATE_SUBJECT.name}: text-bearing turns under AUTO`, { skip: skipUnlessSpawnable(STATE_SUBJECT) }, () => {
  test("a turn that ends in text logs auto-text-turn with the word count and never the text", () => {
    withStateSandbox("workspace", (sandbox) => {
      arm(sandbox, "auto=running");
      transcript(sandbox, [userLine(), textLine("m1", "one two  three\nfour secretword")]);
      const run = stop(sandbox);
      assert.deepEqual(textTurnEvents(run), ["words=5"]);
      assert.doesNotMatch(JSON.stringify(run.events), /secretword/);
    });
  });

  test("a message split over several transcript lines counts the text of all its lines", () => {
    withStateSandbox("workspace", (sandbox) => {
      arm(sandbox, "auto=running");
      transcript(sandbox, [userLine(), textLine("m1", "alpha beta"), toolLine("m1")]);
      assert.deepEqual(textTurnEvents(stop(sandbox)), ["words=2"]);
    });
  });

  test("a tool-only turn logs nothing, even when an earlier message held text", () => {
    withStateSandbox("workspace", (sandbox) => {
      arm(sandbox, "auto=running");
      transcript(sandbox, [textLine("m0", "earlier words"), userLine(), toolLine("m1")]);
      assert.deepEqual(textTurnEvents(stop(sandbox)), []);
    });
  });

  test("without a live run nothing is logged", () => {
    withStateSandbox("workspace", (sandbox) => {
      arm(sandbox, "active_slice=2");
      transcript(sandbox, [userLine(), textLine("m1", "some words here")]);
      assert.deepEqual(textTurnEvents(stop(sandbox)), []);
    });
  });

  test("an absent transcript has no turn to count and never fails the stop", () => {
    withStateSandbox("workspace", (sandbox) => {
      arm(sandbox, "auto=running");
      const absent = stop(sandbox);
      assert.deepEqual(textTurnEvents(absent), []);
      assert.deepEqual(absent.events.filter((event) => event.event === "auto-text-turn-unreadable"), []);
      assert.equal(absent.verdict.kind, "push");
    });
  });

  test("a transcript that cannot be read logs its cause as auto-text-turn-unreadable and never fails the stop", () => {
    withStateSandbox("workspace", (sandbox) => {
      arm(sandbox, "auto=running");
      sandbox.seed({ [`${TRANSCRIPT}/inner.txt`]: "a directory where the transcript should be\n" });
      const run = stop(sandbox);
      assert.deepEqual(textTurnEvents(run), []);
      assert.equal(run.verdict.kind, "push");
      const unreadable = run.events.filter((event) => event.event === "auto-text-turn-unreadable");
      assert.equal(unreadable.length, 1);
      assert.match(unreadable[0]?.command ?? "", /EISDIR/);
    });
  });

  test("a garbled transcript logs no text turn and never fails the stop", () => {
    withStateSandbox("workspace", (sandbox) => {
      arm(sandbox, "auto=running");
      transcript(sandbox, ["{not json", ""]);
      const run = stop(sandbox);
      assert.deepEqual(textTurnEvents(run), []);
      assert.equal(run.verdict.kind, "push");
    });
  });

  test("only the tail of a long transcript is read", () => {
    withStateSandbox("workspace", (sandbox) => {
      arm(sandbox, "auto=running");
      const filler = Array.from({ length: 4000 }, (_, index) => textLine(`f${index}`, "filler words in the history"));
      transcript(sandbox, [...filler, userLine(), textLine("last", "just three words")]);
      assert.deepEqual(textTurnEvents(stop(sandbox)), ["words=3"]);
    });
  });
});
