import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { runApprovePlan, runCapturePlan } from "../../src/state/plan.ts";
import { sha256Hex } from "../../src/state/store.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { git, writeFiles } from "../support/repository-files.ts";
import { repositoryRoot, type StateSubject, withStateSandbox } from "../support/state-sandbox.ts";

const SESSION = "checkpoint-session";
const OSO_GIT_HOOKS = path.join(repositoryRoot, "plugin", "git-hooks");

const OSO_STATE: StateSubject = {
  name: "core/src/bin/oso-state.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "oso-state.ts")],
};

const PLAN = [
  "# Repaso de cambios",
  "",
  "## Slices",
  "",
  "- **S1 — a.txt.**",
  "  Goal: a.txt holds 1.",
  "  Files: `a.txt`.",
  "  Verify: `grep -q 1 a.txt`; failing-check: a.txt holds 1.",
  "  Depends-on: nothing.",
  "",
].join("\n");

type Project = Readonly<{
  repository: string;
  oso: (...argv: string[]) => Readonly<{ exit: number; stdout: string; stderr: string }>;
  value: (key: string) => string;
  endTurn: () => void;
  resumeSession: () => void;
}>;

function withArmedSlice<T>(use: (project: Project) => T): T {
  return withStateSandbox("workspace", (sandbox) =>
    withHookEnvironment({ HOME: sandbox.home }, () => {
      const repository = sandbox.seedGitRepository("project", { "a.txt": "0\n" });
      git(repository, "config", "core.hooksPath", OSO_GIT_HOOKS);
      runCapturePlan(repository, SESSION, sha256Hex(PLAN), PLAN);
      runApprovePlan(repository, SESSION, sha256Hex(PLAN));
      const oso = (...argv: string[]) => sandbox.run(OSO_STATE, ["--session", SESSION, ...argv], { cwd: repository });
      assert.equal(oso("set", "mode=plan", "active_slice=S1", "verify_green=false", "execution=thin").exit, 0);
      const hook = (gate: string, extra: Record<string, unknown>) =>
        runGate([gate], spawnedEnvelope(JSON.stringify({ session_id: SESSION, cwd: repository, ...extra }), process.env));
      return use({
        repository,
        oso,
        value: (key) => oso("get", key).stdout.trim(),
        endTurn: () => void hook("autocontinue", { hook_event_name: "Stop", stop_hook_active: false }),
        resumeSession: () => void hook("reanchor", { hook_event_name: "SessionStart", source: "resume" }),
      });
    }),
  );
}

describe("changes made while the session was away hold verification until accepted", () => {
  test("a file edited after the last turn holds verify and close-slice until accept-changes", () => {
    withArmedSlice((project) => {
      writeFiles(project.repository, { "a.txt": "1\n" });
      project.endTurn();
      writeFiles(project.repository, { "a.txt": "1\nedited elsewhere\n" });
      project.resumeSession();
      assert.equal(project.value("resume_hold"), "changed-since-checkpoint");
      const refused = project.oso("verify");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /oso-state accept-changes/u);
      const unclosed = project.oso("close-slice", "S1");
      assert.equal(unclosed.exit, 1);
      assert.match(unclosed.stderr, /oso-state accept-changes/u);
      const accepted = project.oso("accept-changes");
      assert.equal(accepted.exit, 0, accepted.stderr);
      assert.equal(project.value("resume_hold"), "");
      assert.equal(project.oso("verify").exit, 0);
    });
  });

  test("resuming over the files the last turn left holds nothing", () => {
    withArmedSlice((project) => {
      writeFiles(project.repository, { "a.txt": "1\n" });
      project.endTurn();
      project.resumeSession();
      assert.equal(project.value("resume_hold"), "");
      assert.equal(project.oso("verify").exit, 0);
    });
  });

  test("resuming over uncommitted changes with no recorded turn holds them", () => {
    withArmedSlice((project) => {
      writeFiles(project.repository, { "a.txt": "1\n" });
      project.resumeSession();
      assert.equal(project.value("resume_hold"), "no-checkpoint");
    });
  });

  test("the closing commit path refuses changed files while the hold stands", () => {
    withArmedSlice((project) => {
      writeFiles(project.repository, { "a.txt": "1\n" });
      project.endTurn();
      writeFiles(project.repository, { "a.txt": "1\nedited elsewhere\n" });
      project.resumeSession();
      assert.equal(project.oso("set", "active_slice=close", "verify_green=true").exit, 0);
      const commit = runGate(
        ["commit"],
        spawnedEnvelope(
          JSON.stringify({ session_id: SESSION, cwd: project.repository, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "git add -A && git commit -m close" } }),
          process.env,
        ),
      );
      assert.equal(commit.verdict.kind, "deny");
      assert.equal(project.oso("accept-changes").exit, 0);
    });
  });

  test("accept-changes with nothing held is refused", () => {
    withArmedSlice((project) => {
      const refused = project.oso("accept-changes");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /no changes are held/u);
    });
  });
});

describe("verify keeps the operator's staged selection out of a receipt", () => {
  test("a file staged with git add makes verify refuse", () => {
    withArmedSlice((project) => {
      writeFiles(project.repository, { "a.txt": "1\n" });
      git(project.repository, "add", "a.txt");
      const refused = project.oso("verify");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /staged changes/u);
    });
  });

  test("a green verify lists every file changed against HEAD", () => {
    withArmedSlice((project) => {
      writeFiles(project.repository, { "a.txt": "1\n", "extra.txt": "x\n" });
      const verified = project.oso("verify");
      assert.equal(verified.exit, 0, verified.stderr);
      assert.match(verified.stdout, /a\.txt\n/u);
      assert.match(verified.stdout, /extra\.txt\n/u);
    });
  });
});
