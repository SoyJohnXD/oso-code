import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { runAmendPlan, runApprovePlan, runCapturePlan, runChildPlan } from "../../src/state/plan.ts";
import { repositoryIdentityFor, sha256Hex } from "../../src/state/store.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { repositoryRoot, STATE_ROOT_THESE_TESTS_SPELL, type StateSandbox, type StateSubject, withStateSandbox } from "../support/state-sandbox.ts";
import { git, writeFiles } from "../support/repository-files.ts";

const SESSION = "multi-session";
const OSO_GIT_HOOKS = path.join(repositoryRoot, "plugin", "git-hooks");

const OSO_STATE: StateSubject = {
  name: "core/src/bin/oso-state.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "oso-state.ts")],
};

function counterPlan(verify: string): string {
  return [
    "# Repaso de cambios",
    "",
    "## Slices",
    "",
    "- **S1 — the counter.**",
    "  Goal: the counter counts.",
    "  Files: `counter.txt`.",
    `  Verify: ${verify}`,
    "  Depends-on: nothing.",
    "",
  ].join("\n");
}

function stateFileOf(repository: string): string {
  return `${STATE_ROOT_THESE_TESTS_SPELL}/${sha256Hex(repositoryIdentityFor(repository))}.state`;
}

function armThinSlice(sandbox: StateSandbox, repository: string, plan: string): void {
  git(repository, "config", "core.hooksPath", OSO_GIT_HOOKS);
  const digest = sha256Hex(plan);
  runCapturePlan(repository, SESSION, digest, plan);
  runApprovePlan(repository, SESSION, digest);
  const stateFile = stateFileOf(repository);
  const held = sandbox.read(stateFile);
  const kept = (held.kind === "file" ? held.content : "").replace(/^(mode|active_slice|verify_green|session)=.*\n/gmu, "");
  sandbox.seed({ [stateFile]: `${kept}mode=plan\nactive_slice=S1\nverify_green=false\nexecution=thin\nsession=${SESSION}\n` });
}

function pretoolVerdict(cwd: string, toolName: string, toolInput: Record<string, string>): string {
  const payload = JSON.stringify({ session_id: SESSION, cwd, hook_event_name: "PreToolUse", tool_name: toolName, tool_input: toolInput });
  return runGate(["pretooluse"], spawnedEnvelope(payload, process.env)).verdict.kind;
}

function withTwoRepositories<T>(use: (sandbox: StateSandbox, front: string, back: string) => T): T {
  return withStateSandbox("workspace", (sandbox) =>
    withHookEnvironment({ HOME: sandbox.home }, () =>
      use(sandbox, sandbox.seedGitRepository("front", { "counter.txt": "0\n" }), sandbox.seedGitRepository("back", { "counter.txt": "0\n" })),
    ),
  );
}

describe("oso-state ready says whether a repository can run a thin slice", () => {
  test("a clean repository wired to oso's hook is ready; a dirty one, an unwired one and one with no commit are refused", () => {
    withTwoRepositories((sandbox, front) => {
      const ready = (cwd: string) => sandbox.run(OSO_STATE, ["--session", SESSION, "ready"], { cwd });
      const unwired = ready(front);
      assert.equal(unwired.exit, 1);
      assert.match(unwired.stderr, /ready refused: .*pre-commit hook does not run/u);
      git(front, "config", "core.hooksPath", OSO_GIT_HOOKS);
      const clean = ready(front);
      assert.equal(clean.exit, 0, clean.stderr);
      assert.match(clean.stdout, /is clean, oso's git hook runs there, base [0-9a-f]{40}/u);
      writeFiles(front, { "draft.txt": "draft\n" });
      const dirty = ready(front);
      assert.equal(dirty.exit, 1);
      assert.match(dirty.stderr, /draft\.txt/u);
      const empty = path.join(sandbox.home, "empty");
      writeFiles(empty, { "a.txt": "a\n" });
      git(empty, "init", "-q");
      assert.equal(ready(empty).exit, 1);
    });
  });
});

describe("a slice amended into the operational plan is the slice verify runs", () => {
  test("the newest text of a slice wins over the approved one", () => {
    withTwoRepositories((sandbox, front) => {
      armThinSlice(sandbox, front, counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1."));
      writeFiles(front, { "counter.txt": "2\n" });
      const verify = () => sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: front });
      assert.notEqual(verify().exit, 0);
      const amended = counterPlan("`grep -q 2 counter.txt`; failing-check: the counter holds 2.").replace(/^[\s\S]*?(?=- \*\*S1)/u, "");
      runAmendPlan(front, SESSION, "S1", amended);
      const run = verify();
      assert.equal(run.exit, 0, run.stderr);
    });
  });
});

describe("a roadmap child publishes its own plan under the roadmap's approval", () => {
  test("verify runs the child's slice; a repository with no approved roadmap and a digest that does not match are refused", () => {
    withTwoRepositories((sandbox, front) => {
      git(front, "config", "core.hooksPath", OSO_GIT_HOOKS);
      const queue = "# Roadmap\n\n1. the counter.\n";
      const child = counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1.");
      const publish = () => runChildPlan(front, SESSION, sha256Hex(child), child);
      runCapturePlan(front, SESSION, sha256Hex(queue), queue);
      runApprovePlan(front, SESSION, sha256Hex(queue));
      assert.throws(publish, /no approved roadmap/u);
      const stateFile = stateFileOf(front);
      const held = sandbox.read(stateFile);
      sandbox.seed({ [stateFile]: `${held.kind === "file" ? held.content : ""}roadmap=queue\n` });
      assert.throws(() => runChildPlan(front, SESSION, sha256Hex(queue), child), /does not hash to the digest/u);
      assert.equal(publish(), 0);
      const armed = sandbox.read(stateFile);
      const kept = (armed.kind === "file" ? armed.content : "").replace(/^(active_slice|session)=.*\n/gmu, "");
      sandbox.seed({ [stateFile]: `${kept}active_slice=S1\nexecution=thin\nsession=${SESSION}\n` });
      writeFiles(front, { "counter.txt": "1\n" });
      const verified = sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: front });
      assert.equal(verified.exit, 0, verified.stderr);
    });
  });
});

describe("the gates judge the repository the tool call touches", () => {
  test("an edit to another repository's file is judged by that repository's state", () => {
    withTwoRepositories((sandbox, front, back) => {
      sandbox.seed({ [stateFileOf(back)]: `mode=plan\nactive_slice=none\nverify_green=false\nsession=${SESSION}\n` });
      const edit = (file: string) => pretoolVerdict(front, "Edit", { file_path: file, old_string: "0", new_string: "1" });
      assert.equal(edit(path.join(front, "counter.txt")), "allow");
      assert.equal(edit(path.join(back, "counter.txt")), "deny");
    });
  });

  test("git -C <repository> commit is judged by that repository's receipt", () => {
    withTwoRepositories((sandbox, front, back) => {
      armThinSlice(sandbox, back, counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1."));
      writeFiles(back, { "counter.txt": "1\n" });
      const commit = () => pretoolVerdict(front, "Bash", { command: `git -C ${back} add -A && git -C ${back} commit -m unit` });
      assert.equal(commit(), "deny");
      const verified = sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: back });
      assert.equal(verified.exit, 0, verified.stderr);
      assert.equal(commit(), "allow");
    });
  });
});

describe("teardown releases every repository the session armed", () => {
  test("each state file the session owns is dropped, another session's is kept", () => {
    withTwoRepositories((sandbox, front, back) => {
      sandbox.seed({
        [stateFileOf(front)]: `mode=plan\nactive_slice=S1\nsession=${SESSION}\n`,
        [stateFileOf(back)]: `mode=plan\nactive_slice=S2\nsession=${SESSION}\n`,
        [`${STATE_ROOT_THESE_TESTS_SPELL}/someone-else.state`]: "mode=plan\nsession=someone-else\n",
      });
      const run = runGate(["teardown"], spawnedEnvelope(JSON.stringify({ session_id: SESSION }), process.env));
      assert.equal(run.exit, 0);
      assert.equal(sandbox.read(stateFileOf(front)).kind, "absent");
      assert.equal(sandbox.read(stateFileOf(back)).kind, "absent");
      assert.equal(sandbox.read(`${STATE_ROOT_THESE_TESTS_SPELL}/someone-else.state`).kind, "file");
    });
  });
});
