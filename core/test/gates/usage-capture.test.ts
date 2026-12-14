import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import {
  REPOSITORY_RUNS_DIR,
  repositoryRoot,
  STATE_FILE,
  withStateSandbox,
  type SeededEntry,
  type StateSandbox,
  type StateSubject,
} from "../support/state-sandbox.ts";

const SESSION = "sess-usage";
const CLI_SUBJECT: StateSubject = {
  name: "core/src/bin/oso-state.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "oso-state.ts")],
};
const USAGE = `${REPOSITORY_RUNS_DIR}/usage.jsonl`;
const LAUNCHES = `${REPOSITORY_RUNS_DIR}/launches.jsonl`;
const ARMED = `mode=plan\nactive_slice=1\nverify_green=false\nsession=${SESSION}\n`;
const MAIN_TRANSCRIPT = `projects/proj/${SESSION}.jsonl`;
const AGENT_TRANSCRIPT = `projects/proj/${SESSION}/subagents/agent-a1.jsonl`;

function assistantLine(id: string, model: string, input: number, output: number): string {
  const usage = { input_tokens: input, output_tokens: output, cache_read_input_tokens: 10, cache_creation_input_tokens: 5 };
  return JSON.stringify({ type: "assistant", message: { id, model, usage, content: [] } });
}

function transcriptOf(...lines: string[]): SeededEntry {
  return `${lines.join("\n")}\n`;
}

function launchLine(route: string): string {
  const launch = { kind: "launch", slice: "1", route, child: null, model: "sonnet", effort: "default", risk: "low", change: null, session: SESSION, time: "2026-09-29T00:00:00Z" };
  return JSON.stringify(launch);
}

function envelopeOf(event: string, agentType: string): string {
  return JSON.stringify({
    session_id: SESSION,
    transcript_path: `{home}/${MAIN_TRANSCRIPT}`,
    cwd: "{cwd}",
    agent_id: "a1",
    agent_type: agentType,
    hook_event_name: event,
    last_assistant_message: "",
  });
}

function fire(sandbox: StateSandbox, gate: string, payload: string): number {
  return withHookEnvironment({ HOME: sandbox.home }, () => runGate([gate], spawnedEnvelope(sandbox.expandJson(payload), process.env)).exit);
}

function usageRecords(sandbox: StateSandbox): Record<string, unknown>[] {
  const log = sandbox.read(USAGE);
  if (log.kind !== "file") return [];
  return log.content.split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as Record<string, unknown>);
}

type Usage = Readonly<{
  by_model: Record<string, unknown>[];
  by_role: Record<string, unknown>[];
  inline_share: Record<string, unknown>;
}>;

function reportedUsage(sandbox: StateSandbox): Usage {
  const run = sandbox.run(CLI_SUBJECT, ["report", "--json"]);
  assert.equal(run.exit, 0, run.stderr);
  return (JSON.parse(run.stdout) as { usage: Usage }).usage;
}

describe("a subagent's end records the real models and tokens read from its transcript", () => {
  test("a transcript with two models and a repeated streamed id appends one applier record with per-model tokens", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({
        [STATE_FILE]: ARMED,
        [AGENT_TRANSCRIPT]: transcriptOf(
          assistantLine("m1", "opus", 1, 2),
          assistantLine("m1", "opus", 100, 200),
          assistantLine("m2", "sonnet", 7, 9),
        ),
      });
      assert.equal(fire(sandbox, "subagentstop", envelopeOf("SubagentStop", "oso-code:oso-applier")), 0);
      const [record, ...rest] = usageRecords(sandbox);
      assert.deepEqual(rest, []);
      assert.equal(record?.["role"], "applier");
      assert.equal(record?.["scope"], "subagent");
      assert.deepEqual(record?.["models"], [
        { model: "opus", input_tokens: 100, output_tokens: 200, cache_read_input_tokens: 10, cache_creation_input_tokens: 5 },
        { model: "sonnet", input_tokens: 7, output_tokens: 9, cache_read_input_tokens: 10, cache_creation_input_tokens: 5 },
      ]);
    });
  });

  test("an unreadable or missing transcript records nothing and the hook still exits 0", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: ARMED, [AGENT_TRANSCRIPT]: { kind: "directory" } });
      assert.equal(fire(sandbox, "subagentstop", envelopeOf("SubagentStop", "oso-code:oso-applier")), 0);
      assert.equal(fire(sandbox, "subagentstop", envelopeOf("SubagentStop", "Explore")), 0);
      assert.deepEqual(usageRecords(sandbox), []);
    });
  });

  test("a repository holding no flow records nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: `session=${SESSION}\n`, [AGENT_TRANSCRIPT]: transcriptOf(assistantLine("m1", "opus", 1, 2)) });
      assert.equal(fire(sandbox, "subagentstop", envelopeOf("SubagentStop", "oso-code:oso-applier")), 0);
      assert.deepEqual(usageRecords(sandbox), []);
    });
  });
});

describe("the main thread's stop records cumulative orchestrator usage", () => {
  test("two stops over a growing transcript are not double counted in the report", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: ARMED, [MAIN_TRANSCRIPT]: transcriptOf(assistantLine("m1", "opus", 100, 50)) });
      assert.equal(fire(sandbox, "autocontinue", envelopeOf("Stop", "")), 0);
      sandbox.seed({ [MAIN_TRANSCRIPT]: transcriptOf(assistantLine("m1", "opus", 100, 50), assistantLine("m2", "opus", 20, 30)) });
      assert.equal(fire(sandbox, "autocontinue", envelopeOf("Stop", "")), 0);
      assert.equal(usageRecords(sandbox).length, 2);
      assert.deepEqual(reportedUsage(sandbox).by_role, [
        { role: "orchestrator", input_tokens: 120, output_tokens: 80, cache_read_input_tokens: 20, cache_creation_input_tokens: 10 },
      ]);
    });
  });

  test("a missing main transcript records nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: ARMED });
      assert.equal(fire(sandbox, "autocontinue", envelopeOf("Stop", "")), 0);
      assert.deepEqual(usageRecords(sandbox), []);
    });
  });
});

describe("oso-state report shows the usage split", () => {
  test("tokens by model and by role and the inline share, in json and in the table", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({
        [STATE_FILE]: ARMED,
        [MAIN_TRANSCRIPT]: transcriptOf(assistantLine("m1", "opus", 100, 50)),
        [AGENT_TRANSCRIPT]: transcriptOf(assistantLine("m9", "sonnet", 7, 9)),
        [LAUNCHES]: `${["inline", "fresh", "fresh"].map(launchLine).join("\n")}\n`,
      });
      fire(sandbox, "autocontinue", envelopeOf("Stop", ""));
      fire(sandbox, "subagentstop", envelopeOf("SubagentStop", "oso-code:oso-verifier"));
      const usage = reportedUsage(sandbox);
      assert.deepEqual(usage.by_model.map((row) => row["model"]), ["opus", "sonnet"]);
      assert.deepEqual(usage.by_role.map((row) => row["role"]), ["orchestrator", "verifier"]);
      assert.deepEqual(usage.inline_share, { inline_launches: 1, delegated_launches: 2, inline_percent: 33.3 });
      const table = sandbox.run(CLI_SUBJECT, ["report"]).stdout;
      assert.match(table, /tokens by model\s+opus: input 100, output 50/);
      assert.match(table, /tokens by role\s+orchestrator: input 100/);
      assert.match(table, /inline-written share\s+33\.3 % \(1 inline, 2 delegated launches\)/);
    });
  });

  test("with no usage records the section says so", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: ARMED });
      assert.deepEqual(reportedUsage(sandbox).by_model, []);
      assert.match(sandbox.run(CLI_SUBJECT, ["report"]).stdout, /tokens by model\s+none — no usage recorded/);
    });
  });
});
