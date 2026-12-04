import assert from "node:assert/strict";
import { symlinkSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { withStateSandbox } from "../support/state-sandbox.ts";
import { git, INTEGRATION_STATE, seedWaveRepository, WAVE_SESSION, type WaveRepository } from "../support/wave-repository.ts";

type EditAttempt = Readonly<{ state?: string; target: (repository: WaveRepository, root: string) => string }>;

function editVerdict({ state = INTEGRATION_STATE, target }: EditAttempt): Readonly<{ kind: string; message: string }> {
  return withStateSandbox("workspace", (sandbox) => {
    const repository = seedWaveRepository(sandbox, {
      members: [{ slice: "s1", place: "main", files: ["base.txt"] }, { slice: "s2", place: "worktree" }],
    });
    git(repository.main, "worktree", "add", "-q", "-b", "scratch", path.join(sandbox.root, "foreign"));
    repository.setState(state);
    const payload = JSON.stringify({
      session_id: WAVE_SESSION,
      cwd: repository.main,
      hook_event_name: "PreToolUse",
      tool_name: "Edit",
      tool_input: { file_path: target(repository, sandbox.root), old_string: "a", new_string: "b" },
    });
    const { verdict } = withHookEnvironment({ HOME: sandbox.home }, () => runGate(["pretooluse"], spawnedEnvelope(payload, process.env)));
    return { kind: verdict.kind, message: verdict.kind === "deny" ? verdict.message : "" };
  });
}

describe("with a wave armed, an edit inside this repository's worktrees lands only in the main checkout or a worktree member's own tree", () => {
  test("an edit inside the main checkout goes through", () => {
    assert.equal(editVerdict({ target: ({ main }) => path.join(main, "src", "a.ts") }).kind, "allow");
  });

  test("a relative path resolves against the call's cwd, the main checkout", () => {
    assert.equal(editVerdict({ target: () => "src/a.ts" }).kind, "allow");
  });

  test("an applier's edit inside its worktree member's tree goes through", () => {
    assert.equal(editVerdict({ target: ({ worktreeOf }) => path.join(worktreeOf("s2"), "src", "a.ts") }).kind, "allow");
  });

  test("an edit in a worktree that holds no member's branch is refused", () => {
    const verdict = editVerdict({ target: (_repository, root) => path.join(root, "foreign", "src", "a.ts") });
    assert.equal(verdict.kind, "deny");
    assert.match(verdict.message, /wave-1 is armed/);
  });

  test("an edit reaching the foreign worktree through an alias of the sandbox root is refused", () => {
    const verdict = editVerdict({
      target: (_repository, root) => {
        const alias = path.join(root, "alias");
        symlinkSync(root, alias, "junction");
        return path.join(alias, "foreign", "src", "a.ts");
      },
    });
    assert.equal(verdict.kind, "deny");
    assert.match(verdict.message, /wave-1 is armed/);
  });

  test("an edit outside every worktree of the repository goes through", () => {
    assert.equal(editVerdict({ target: (_repository, root) => path.join(root, "elsewhere.ts") }).kind, "allow");
  });

  test("with no wave armed an edit in the foreign worktree goes through", () => {
    const state = INTEGRATION_STATE.replace("active_slice=wave-1", "active_slice=3");
    assert.equal(editVerdict({ state, target: (_repository, root) => path.join(root, "foreign", "src", "a.ts") }).kind, "allow");
  });
});
