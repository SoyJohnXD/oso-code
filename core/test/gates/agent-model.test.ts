import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { runGate, type GateRun } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { renderHooksManifest } from "../../src/routes/render.ts";
import { PRE_TOOL_USE_ROUTE } from "../../src/routes/routes.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { osoInSession } from "../support/state-cli.ts";
import {
  REPOSITORY_RUNS_DIR,
  STATE_FILE,
  type StateSandbox,
  withStateSandbox,
} from "../support/state-sandbox.ts";

const SESSION = "test-session";
const ARMED = `mode=plan\nactive_slice=s1\nverify_green=false\nsession=${SESSION}\n`;
const NOT_ARMED = `active_slice=none\nverify_green=false\nsession=${SESSION}\n`;
const VERDICTS_LOG = `${REPOSITORY_RUNS_DIR}/verdicts.jsonl`;
const LAUNCHES_LOG = `${REPOSITORY_RUNS_DIR}/launches.jsonl`;
const ARMED_AT = "2026-01-01T00:00:00.000Z";

function jsonLine(fields: Readonly<Record<string, unknown>>): string {
  return `${JSON.stringify(fields)}\n`;
}

function armMarkerOf(slice: string): string {
  return jsonLine({ kind: "arm", slice, session: SESSION, change: null, time: ARMED_AT });
}

function opusLaunchAt(slice: string, time: string): string {
  return jsonLine({ kind: "launch", slice, model: "claude-opus-5-5", effort: "high", risk: "high", change: null, session: SESSION, route: "fresh", child: null, time });
}

type Launch = Readonly<{ tool?: string; input: Readonly<Record<string, unknown>>; fromAgent?: string }>;

function launchPayload({ tool = "Agent", input, fromAgent }: Launch): string {
  const subagent = fromAgent === undefined ? {} : { agent_id: fromAgent, agent_type: "oso-code:oso-applier" };
  return JSON.stringify({
    session_id: SESSION,
    cwd: "{cwd}",
    hook_event_name: "PreToolUse",
    ...subagent,
    tool_name: tool,
    tool_input: { description: "map the gates", prompt: "read core/src/gates", ...input },
  });
}

function launched(sandbox: StateSandbox, launch: Launch): GateRun {
  return withHookEnvironment({ HOME: sandbox.home }, () =>
    runGate([PRE_TOOL_USE_ROUTE], spawnedEnvelope(sandbox.expandJson(launchPayload(launch)), process.env)),
  );
}

function inArmedFlow<T>(use: (sandbox: StateSandbox) => T): T {
  return withStateSandbox("workspace", (sandbox) => {
    sandbox.seed({ [STATE_FILE]: ARMED, [VERDICTS_LOG]: armMarkerOf("s1") });
    return use(sandbox);
  });
}

function denialOf(run: GateRun): string {
  assert.equal(run.verdict.kind, "deny", `expected a deny, got ${JSON.stringify(run.verdict)}`);
  assert.equal(run.exit, 0);
  return run.verdict.kind === "deny" ? run.verdict.message : "";
}

function assertAllowed(run: GateRun): void {
  assert.deepEqual({ exit: run.exit, stdout: run.stdout, verdict: run.verdict }, { exit: 0, stdout: "", verdict: { kind: "allow" } });
}

describe("the agent-model gate under an armed flow, for a launch from the main thread", () => {
  test("a launch naming no model is refused, and the refusal says how to relaunch", () => {
    inArmedFlow((sandbox) => {
      const message = denialOf(launched(sandbox, { input: { subagent_type: "general-purpose" } }));
      assert.match(message, /model/);
      assert.match(message, /sonnet/);
      assert.match(message, /haiku/);
      assert.match(message, /oso-code:oso-explorer/);
    });
  });

  test("a Task launch naming no model is refused the same way", () => {
    inArmedFlow((sandbox) => {
      denialOf(launched(sandbox, { tool: "Task", input: { subagent_type: "general-purpose" } }));
    });
  });

  test("an opus launch with no justification is refused and names both ways to justify it", () => {
    inArmedFlow((sandbox) => {
      const message = denialOf(launched(sandbox, { input: { subagent_type: "general-purpose", model: "opus" } }));
      assert.match(message, /applier-launch/);
      assert.match(message, /strong-launch opus/);
    });
  });

  test("a full fable model id with no justification is refused", () => {
    inArmedFlow((sandbox) => {
      denialOf(launched(sandbox, { input: { subagent_type: "general-purpose", model: "claude-fable-1" } }));
    });
  });

  test("an opus launch passes while an applier launch on opus is open for this session", () => {
    inArmedFlow((sandbox) => {
      assert.equal(osoInSession(sandbox, SESSION, "applier-launch", "s1", "claude-opus-5-5", "high", "high").exit, 0);
      assertAllowed(launched(sandbox, { input: { subagent_type: "oso-code:oso-applier", model: "opus" } }));
    });
  });

  for (const subagentType of ["general-purpose", "Explore", "oso-code:oso-verifier"]) {
    test(`an open applier launch on opus does not justify an opus ${subagentType} launch`, () => {
      inArmedFlow((sandbox) => {
        assert.equal(osoInSession(sandbox, SESSION, "applier-launch", "s1", "claude-opus-5-5", "high", "high").exit, 0);
        denialOf(launched(sandbox, { input: { subagent_type: subagentType, model: "opus" } }));
      });
    });
  }

  test("a model named outside tool_input names no model for the launch", () => {
    inArmedFlow((sandbox) => {
      const payload = { input: { subagent_type: "general-purpose", context: { model: "sonnet" } } };
      const message = denialOf(launched(sandbox, payload));
      assert.match(message, /names none/);
    });
  });

  test("an open applier launch on sonnet does not justify an opus launch", () => {
    inArmedFlow((sandbox) => {
      assert.equal(osoInSession(sandbox, SESSION, "applier-launch", "s1", "sonnet", "high", "low").exit, 0);
      denialOf(launched(sandbox, { input: { subagent_type: "oso-code:oso-applier", model: "opus" } }));
    });
  });

  test("a fork is refused even when it names a model", () => {
    inArmedFlow((sandbox) => {
      const message = denialOf(launched(sandbox, { input: { subagent_type: "fork", model: "sonnet" } }));
      assert.match(message, /strong-launch fork/);
    });
  });

  test("a reason recorded with strong-launch lets exactly one opus launch through", () => {
    inArmedFlow((sandbox) => {
      const recorded = osoInSession(sandbox, SESSION, "strong-launch", "opus", "the security pass needs the strong model");
      assert.equal(recorded.exit, 0, recorded.stderr);
      const opus = { input: { subagent_type: "general-purpose", model: "opus" } };
      assertAllowed(launched(sandbox, opus));
      denialOf(launched(sandbox, opus));
    });
  });

  test("a reason recorded for a fork lets one fork through", () => {
    inArmedFlow((sandbox) => {
      assert.equal(osoInSession(sandbox, SESSION, "strong-launch", "fork", "the fork needs this context").exit, 0);
      assertAllowed(launched(sandbox, { input: { subagent_type: "fork", model: "sonnet" } }));
    });
  });

  test("strong-launch is refused for a model that needs no reason", () => {
    inArmedFlow((sandbox) => {
      const refused = osoInSession(sandbox, SESSION, "strong-launch", "sonnet", "no need");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /strong-launch refused/);
    });
  });

  test("an applier launch on opus left unanswered before the armed slice's newest arming does not justify an opus launch", () => {
    inArmedFlow((sandbox) => {
      sandbox.seed({ [LAUNCHES_LOG]: opusLaunchAt("s1", "2025-12-31T23:59:00.000Z") });
      denialOf(launched(sandbox, { input: { subagent_type: "oso-code:oso-applier", model: "opus" } }));
    });
  });

  test("an applier launch on opus justifies nothing while no slice is armed", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: `mode=debug\nactive_slice=none\nverify_green=false\nsession=${SESSION}\n`, [VERDICTS_LOG]: armMarkerOf("fix") });
      sandbox.seed({ [LAUNCHES_LOG]: opusLaunchAt("fix", "2026-01-01T00:01:00.000Z") });
      denialOf(launched(sandbox, { input: { subagent_type: "oso-code:oso-applier", model: "opus" } }));
    });
  });

  for (const model of ["sonnet", "haiku", "claude-sonnet-4-6", "claude-haiku-4-5"]) {
    test(`a launch on ${model} passes`, () => {
      inArmedFlow((sandbox) => {
        assertAllowed(launched(sandbox, { input: { subagent_type: "oso-code:oso-explorer", model } }));
      });
    });
  }
});

describe("the agent-model gate leaves alone what it does not govern", () => {
  test("a launch from inside a subagent passes with no model", () => {
    inArmedFlow((sandbox) => {
      assertAllowed(launched(sandbox, { input: { subagent_type: "general-purpose" }, fromAgent: "a1b2c3" }));
    });
  });

  test("a launch with no armed flow passes with no model", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: NOT_ARMED });
      assertAllowed(launched(sandbox, { input: { subagent_type: "fork" } }));
    });
  });

  test("a launch with no state file passes with no model", () => {
    withStateSandbox("workspace", (sandbox) => {
      assertAllowed(launched(sandbox, { input: { model: "opus" } }));
    });
  });
});

describe("the Claude manifest routes subagent launches to the agent-model gate", () => {
  for (const toolName of ["Agent", "Task"]) {
    test(`a ${toolName} call matches the PreToolUse handler`, () => {
      const document = JSON.parse(renderHooksManifest("claude")) as { hooks: Record<string, { matcher?: string }[]> };
      const matcher = document.hooks["PreToolUse"]?.[0]?.matcher ?? "";
      assert.ok(new RegExp(matcher).test(toolName), `${matcher} does not match ${toolName}`);
      assert.ok(!new RegExp(matcher).test(`${toolName}Output`), `${matcher} matches more than ${toolName}`);
    });
  }
});
