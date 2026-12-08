import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { withStateSandbox } from "../support/state-sandbox.ts";
import {
  git,
  INTEGRATION_STATE,
  seedWaveRepository,
  WAVE_SESSION,
  type WaveRepository,
  windowStateOf,
  writeFiles,
} from "../support/wave-repository.ts";

type Placed = Readonly<{ state: string; commandLine: (repository: WaveRepository) => string; prepare?: (repository: WaveRepository) => void }>;

function preToolUseVerdict({ state, commandLine, prepare }: Placed): string {
  return withStateSandbox("workspace", (sandbox) => {
    const repository = seedWaveRepository(sandbox, {
      members: [{ slice: "s1", place: "main", files: ["base.txt"] }, { slice: "s2", place: "worktree" }],
      passed: ["s2"],
    });
    repository.setState(state);
    prepare?.(repository);
    const payload = JSON.stringify({
      session_id: WAVE_SESSION,
      cwd: repository.main,
      hook_event_name: "PreToolUse",
      tool_name: "Bash",
      tool_input: { command: commandLine(repository) },
    });
    const run = withHookEnvironment({ HOME: sandbox.home }, () => runGate(["pretooluse"], spawnedEnvelope(payload, process.env)));
    return run.verdict.kind;
  });
}

describe("the PreToolUse layer binds a named window to its member's tree, even when git is redirected", () => {
  test("a worktree member's commit through --git-dir from the main checkout is refused", () => {
    const kind = preToolUseVerdict({ state: windowStateOf("s2"), commandLine: ({ main }) => `git --git-dir='${main}/.git' commit -m x` });
    assert.equal(kind, "deny");
  });

  test("a worktree member's commit through -C into its own worktree goes through", () => {
    const kind = preToolUseVerdict({ state: windowStateOf("s2"), commandLine: ({ worktreeOf }) => `git -C '${worktreeOf("s2")}' commit -m x` });
    assert.notEqual(kind, "deny");
  });

  test("a main member's commit through -C into a worktree is refused", () => {
    const kind = preToolUseVerdict({ state: windowStateOf("s1"), commandLine: ({ worktreeOf }) => `git -C '${worktreeOf("s2")}' commit -m x` });
    assert.equal(kind, "deny");
  });

  test("a main member's commit from the main checkout goes through", () => {
    const kind = preToolUseVerdict({ state: windowStateOf("s1"), commandLine: () => "git commit -m x" });
    assert.notEqual(kind, "deny");
  });

  test("a git failure while the window is named is refused", () => {
    const kind = preToolUseVerdict({ state: windowStateOf("s1"), commandLine: () => "git -C /nonexistent-oso-dir commit -m x" });
    assert.equal(kind, "deny");
  });
});

describe("the PreToolUse layer admits a merge-resolution commit in the main checkout without a green window", () => {
  function conflictWith(branch: string, repository: WaveRepository): void {
    writeFiles(repository.worktreeOf("s2"), { "base.txt": "s2\n" });
    git(repository.worktreeOf("s2"), "commit", "-qam", "s2");
    writeFiles(repository.main, { "base.txt": "main\n" });
    git(repository.main, "commit", "-qam", "main side");
    spawnSync("git", ["-C", repository.main, "merge", "--no-edit", branch], { encoding: "utf8" });
  }

  test("MERGE_HEAD on a receipted member's branch goes through", () => {
    const kind = preToolUseVerdict({ state: INTEGRATION_STATE, prepare: (repository) => conflictWith("oso/alpha/s2", repository), commandLine: () => "git commit --no-edit" });
    assert.notEqual(kind, "deny");
  });

  test("MERGE_HEAD on a foreign branch is refused", () => {
    const kind = preToolUseVerdict({
      state: INTEGRATION_STATE,
      prepare: (repository) => {
        git(repository.main, "checkout", "-q", "-b", "feature");
        writeFiles(repository.main, { "base.txt": "feature\n" });
        git(repository.main, "commit", "-qam", "feature");
        git(repository.main, "checkout", "-q", "-");
        conflictWith("feature", repository);
      },
      commandLine: () => "git commit --no-edit",
    });
    assert.equal(kind, "deny");
  });

  test("no merge in progress is the red verify it always was", () => {
    assert.equal(preToolUseVerdict({ state: INTEGRATION_STATE, commandLine: () => "git commit -m x" }), "deny");
  });
});

describe("with the run in a linked checkout, a main member's green window binds to that checkout", () => {
  function commitFromRunCheckout(from: "run" | "first"): string {
    return withStateSandbox("workspace", (sandbox) => {
      const runCheckout = path.join(sandbox.root, "run");
      const repository = seedWaveRepository(sandbox, { members: [{ slice: "s1", place: "main", files: ["base.txt"] }], recordedBranch: "oso-run/alpha" });
      git(repository.main, "worktree", "add", "-q", "-b", "oso-run/alpha", runCheckout);
      repository.setState(windowStateOf("s1"));
      const payload = JSON.stringify({
        session_id: WAVE_SESSION,
        cwd: from === "run" ? runCheckout : repository.main,
        hook_event_name: "PreToolUse",
        tool_name: "Bash",
        tool_input: { command: "git commit -m x" },
      });
      return withHookEnvironment({ HOME: sandbox.home }, () => runGate(["pretooluse"], spawnedEnvelope(payload, process.env))).verdict.kind;
    });
  }

  test("a commit from the run checkout goes through", () => {
    assert.notEqual(commitFromRunCheckout("run"), "deny");
  });

  test("a commit from the first listed worktree is refused", () => {
    assert.equal(commitFromRunCheckout("first"), "deny");
  });
});
