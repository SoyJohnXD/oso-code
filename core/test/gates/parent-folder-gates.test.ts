import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate, type GateRun } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { inFlightRegistryOf, runsDirectoryOf, stateFileFor } from "../../src/state/store.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { CLI_SUBJECT } from "../support/state-cli.ts";
import { skipUnlessGitSeedsRepositories, withStateSandbox, type StateSandbox } from "../support/state-sandbox.ts";

const SESSION = "parent-session";
const AGENT = "a1f00d";
const LEGACY_WAIT_MARK = `${SESSION}.waiting`;

type Workspace = Readonly<{ sandbox: StateSandbox; parent: string; backend: string; frontend: string }>;

function withParentFolder(use: (workspace: Workspace) => void): void {
  withStateSandbox("workspace", (sandbox) => {
    const backend = sandbox.seedGitRepository("parent/backend");
    const frontend = sandbox.seedGitRepository("parent/frontend");
    use({ sandbox, parent: path.dirname(backend), backend, frontend });
  });
}

function armedFrom({ sandbox, parent }: Workspace, repository: string, ...pairs: string[]): void {
  const armed = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "--repo", path.basename(repository), "set", ...pairs], { cwd: parent });
  assert.equal(armed.exit, 0, armed.stderr);
}

function hookFrom({ sandbox, parent }: Workspace, gate: readonly string[], fields: Readonly<Record<string, unknown>>): GateRun {
  const payload = JSON.stringify({ session_id: SESSION, cwd: parent, ...fields });
  return withHookEnvironment({ HOME: sandbox.home }, () => runGate(gate, spawnedEnvelope(payload, process.env)));
}

function inHome<T>({ sandbox }: Workspace, read: () => T): T {
  return withHookEnvironment({ HOME: sandbox.home }, read);
}

function legacyWaitMarkIn(workspace: Workspace, repository: string): string {
  const mark = inHome(workspace, () => path.join(runsDirectoryOf(stateFileFor(repository)), LEGACY_WAIT_MARK));
  mkdirSync(path.dirname(mark), { recursive: true });
  writeFileSync(mark, `session=${SESSION}\n`);
  return mark;
}

function runningIn(workspace: Workspace, repository: string): void {
  armedFrom(workspace, repository, "mode=plan", "active_slice=S1", "verify_green=false", "auto=running", "auto_change=demo");
}

describe("from a parent folder that is no repository, the gates read every state file of the session", { skip: skipUnlessGitSeedsRepositories() }, () => {
  test("a production deploy is denied while backend runs unattended", () => {
    withParentFolder((workspace) => {
      runningIn(workspace, workspace.backend);
      const run = hookFrom(workspace, ["proddeploy"], { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "vercel deploy --prod" } });
      assert.equal(run.verdict.kind, "deny");
    });
  });

  test("autocontinue pushes on while frontend runs after backend is done, and stops when both are done", () => {
    withParentFolder((workspace) => {
      runningIn(workspace, workspace.backend);
      runningIn(workspace, workspace.frontend);
      armedFrom(workspace, workspace.backend, "auto=done");
      const stop = { hook_event_name: "Stop", stop_hook_active: false };
      assert.equal(hookFrom(workspace, ["autocontinue"], stop).verdict.kind, "push");
      armedFrom(workspace, workspace.frontend, "auto=done");
      assert.equal(hookFrom(workspace, ["autocontinue"], stop).verdict.kind, "allow");
    });
  });

  test("a launch naming no model is denied while backend holds an armed flow", () => {
    withParentFolder((workspace) => {
      runningIn(workspace, workspace.backend);
      const run = hookFrom(workspace, ["agentmodel"], {
        hook_event_name: "PreToolUse",
        tool_name: "Agent",
        tool_input: { description: "map", prompt: "read", subagent_type: "general-purpose" },
      });
      assert.equal(run.verdict.kind, "deny");
    });
  });

  test("a release-shaped tool is denied while backend carries run state", () => {
    withParentFolder((workspace) => {
      runningIn(workspace, workspace.backend);
      const run = hookFrom(workspace, ["unknown", "--allow", "Read|Bash"], { hook_event_name: "PreToolUse", tool_name: "mcp__host__publish" });
      assert.equal(run.verdict.kind, "deny");
    });
  });

  test("a resumed session is re-anchored on backend's run journal", () => {
    withParentFolder((workspace) => {
      runningIn(workspace, workspace.backend);
      const run = hookFrom(workspace, ["reanchor"], { hook_event_name: "SessionStart", source: "resume" });
      assert.equal(run.verdict.kind, "context");
      const journal = inHome(workspace, () => path.join(runsDirectoryOf(stateFileFor(workspace.backend)), "demo.log"));
      assert.ok(run.verdict.kind === "context" && run.verdict.additionalContext.includes(journal), run.stdout);
    });
  });

  test("a subagent started from the parent is registered in backend's in-flight registry", () => {
    withParentFolder((workspace) => {
      runningIn(workspace, workspace.backend);
      hookFrom(workspace, ["subagentstart"], { hook_event_name: "SubagentStart", agent_id: AGENT, agent_type: "oso-code:applier" });
      const entry = inHome(workspace, () => path.join(inFlightRegistryOf(stateFileFor(workspace.backend), SESSION), AGENT));
      assert.ok(existsSync(entry), entry);
    });
  });

  test("session start clears the legacy wait marks of backend", () => {
    withParentFolder((workspace) => {
      runningIn(workspace, workspace.backend);
      const mark = legacyWaitMarkIn(workspace, workspace.backend);
      hookFrom(workspace, ["stale"], { hook_event_name: "SessionStart", source: "startup" });
      assert.equal(existsSync(mark), false);
    });
  });

  test("session end clears the legacy wait marks of backend and keeps its live run", () => {
    withParentFolder((workspace) => {
      runningIn(workspace, workspace.backend);
      const mark = legacyWaitMarkIn(workspace, workspace.backend);
      hookFrom(workspace, ["teardown"], { hook_event_name: "SessionEnd" });
      assert.equal(existsSync(mark), false);
      assert.ok(inHome(workspace, () => existsSync(stateFileFor(workspace.backend))));
    });
  });
});
