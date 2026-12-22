import { mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { repositoriesOfPlan, runAmendPlan, runApprovePlan, runCancelApprovedPlan, runCapturePlan, runChildPlan, runRestorePlan } from "../../src/state/plan.ts";
import { repositoryIdentityFor, sha256Hex } from "../../src/state/store.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { skipUnlessSymlinksNeedNoPrivilege } from "../support/win32-skip-guards.ts";
import { repositoryRoot, STATE_ROOT_THESE_TESTS_SPELL, type StateSandbox, type StateSubject, withStateSandbox } from "../support/state-sandbox.ts";
import { git, writeFiles } from "../support/repository-files.ts";
import { posixRelativeTo } from "../support/repository-paths.ts";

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

function slicePlan(slices: readonly Readonly<{ id: string; file: string; repo?: string }>[]): string {
  return [
    "# Repaso de cambios",
    "",
    "## Slices",
    "",
    ...slices.flatMap(({ id, file, repo }) => [
      `- **${id} — ${file}.**`,
      `  Goal: ${file} holds 1.`,
      `  Files: \`${file}\`.`,
      `  Verify: \`grep -q 1 ${file}\`; failing-check: ${file} holds 1.`,
      "  Depends-on: nothing.",
      ...(repo === undefined ? [] : [`  Repo: ${repo}`]),
    ]),
    "",
  ].join("\n");
}

function approveIn(repository: string, plan: string, root?: string): void {
  git(repository, "config", "core.hooksPath", OSO_GIT_HOOKS);
  runCapturePlan(repository, SESSION, sha256Hex(plan), plan, root);
  runApprovePlan(repository, SESSION, sha256Hex(plan));
}

function armSlice(sandbox: StateSandbox, repository: string, slice: string): void {
  const stateFile = stateFileOf(repository);
  const held = sandbox.read(stateFile);
  const kept = (held.kind === "file" ? held.content : "").replace(/^(mode|active_slice|verify_green|session|execution)=.*\n/gmu, "");
  sandbox.seed({ [stateFile]: `${kept}mode=plan\nactive_slice=${slice}\nverify_green=false\nexecution=thin\nsession=${SESSION}\n` });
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
      sandbox.seed({ [stateFile]: `${kept}active_slice=S1\nsession=${SESSION}\n` });
      writeFiles(front, { "counter.txt": "1\n" });
      const verified = sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: front });
      assert.equal(verified.exit, 0, verified.stderr);
    });
  });
});

describe("a receipt holds only for its own plan, its own repository and its own child", () => {
  test("an operational plan edited outside an amendment is refused by verify", () => {
    withTwoRepositories((sandbox, front) => {
      armThinSlice(sandbox, front, counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1."));
      const stateFile = sandbox.read(stateFileOf(front));
      const current = /^plan_current_file=(.*)$/mu.exec(stateFile.kind === "file" ? stateFile.content : "")?.[1] as string;
      writeFileSync(current, readFileSync(current, "utf8").replace("`grep -q 1 counter.txt`", "`true`"));
      const run = sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: front });
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /operational plan changed outside an approval or an amendment/u);
    });
  });

  test("a slice whose Repo names another repository is refused there, and scope counts only this repository's files", () => {
    withTwoRepositories((sandbox, front, back) => {
      const plan = slicePlan([
        { id: "S1", file: "counter.txt", repo: "." },
        { id: "S2", file: "counter.txt", repo: posixRelativeTo(front, back) },
      ]);
      approveIn(front, plan);
      approveIn(back, plan, front);
      armSlice(sandbox, back, "S1");
      writeFiles(back, { "counter.txt": "1\n" });
      const wrong = sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: back });
      assert.equal(wrong.exit, 1);
      assert.match(wrong.stderr, /slice S1 belongs to .*front/u);
      armSlice(sandbox, back, "S2");
      const right = sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: back });
      assert.equal(right.exit, 0, right.stderr);
    });
  });

  test("repositories that hold different versions of the plan refuse to verify, in each of them", () => {
    withTwoRepositories((sandbox, front, back) => {
      const plan = slicePlan([
        { id: "S1", file: "counter.txt", repo: "." },
        { id: "S2", file: "counter.txt", repo: posixRelativeTo(front, back) },
      ]);
      approveIn(front, plan);
      approveIn(back, plan, front);
      const amended = slicePlan([
        { id: "S1", file: "counter.txt", repo: "." },
        { id: "S2", file: "counter.txt", repo: posixRelativeTo(front, back) },
        { id: "S3", file: "extra.txt", repo: "." },
      ]);
      assert.equal(runAmendPlan(front, SESSION, "S3", amended), 0);
      armSlice(sandbox, front, "S1");
      writeFiles(front, { "counter.txt": "1\n" });
      const inFront = sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: front });
      assert.equal(inFront.exit, 1);
      assert.match(inFront.stderr, /holds another version of this plan/u);
      armSlice(sandbox, back, "S2");
      writeFiles(back, { "counter.txt": "1\n" });
      const inBack = sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: back });
      assert.equal(inBack.exit, 1);
      assert.match(inBack.stderr, /holds another version of this plan/u);
    });
  });

  test("two roadmap children with the same slice id never share a receipt, and the second publishes after the first closes", () => {
    withTwoRepositories((sandbox, front, back) => {
      const queue = "# Roadmap\n\n1. first.\n2. second.\n";
      approveIn(front, queue);
      const stateFile = stateFileOf(front);
      const held = sandbox.read(stateFile);
      sandbox.seed({ [stateFile]: `${held.kind === "file" ? held.content : ""}roadmap=queue\n` });
      const first = slicePlan([{ id: "S1", file: "counter.txt" }]);
      assert.equal(runChildPlan(front, SESSION, sha256Hex(first), first), 0);
      armSlice(sandbox, front, "S1");
      writeFiles(front, { "counter.txt": "1\n" });
      assert.equal(sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: front }).exit, 0);
      assert.equal(sandbox.run(OSO_STATE, ["--session", SESSION, "close"], { cwd: front }).exit, 0);
      const second = slicePlan([
        { id: "S1", file: "counter.txt" },
        { id: "S2", file: "counter.txt", repo: posixRelativeTo(front, back) },
      ]);
      assert.equal(runChildPlan(front, SESSION, sha256Hex(second), second), 0);
      armSlice(sandbox, front, "S1");
      assert.equal(pretoolVerdict(front, "Bash", { command: "git add -A && git commit -m second" }), "deny");
      git(back, "config", "core.hooksPath", OSO_GIT_HOOKS);
      assert.equal(runChildPlan(back, SESSION, sha256Hex(second), second, front), 0);
      armSlice(sandbox, back, "S2");
      writeFiles(back, { "counter.txt": "1\n" });
      const inBack = sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: back });
      assert.equal(inBack.exit, 0, inBack.stderr);
    });
  });
});

describe("a resume restores a granted approval after the session ended", () => {
  test("restore-plan brings back the approval and its amendments, and refuses a digest never approved here", () => {
    withTwoRepositories((sandbox, front) => {
      const plan = counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1.");
      armThinSlice(sandbox, front, plan);
      const amended = counterPlan("`grep -q 2 counter.txt`; failing-check: the counter holds 2.").replace(/^[\s\S]*?(?=- \*\*S1)/u, "");
      runAmendPlan(front, SESSION, "S1", amended);
      runGate(["teardown"], spawnedEnvelope(JSON.stringify({ session_id: SESSION }), process.env));
      assert.equal(sandbox.read(stateFileOf(front)).kind, "absent");
      assert.throws(() => runRestorePlan(front, SESSION, sha256Hex("never approved\n")), /ever approved here/u);
      assert.equal(runRestorePlan(front, SESSION, sha256Hex(plan)), 0);
      armSlice(sandbox, front, "S1");
      writeFiles(front, { "counter.txt": "2\n" });
      const run = sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: front });
      assert.equal(run.exit, 0, run.stderr);
    });
  });
});

describe("an operational plan changed outside the lanes, or abandoned, is never trusted again", () => {
  test("amend-plan refuses a tampered operational plan, and restore-plan falls back to the approved snapshot", () => {
    withTwoRepositories((sandbox, front) => {
      const plan = counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1.");
      armThinSlice(sandbox, front, plan);
      const held = sandbox.read(stateFileOf(front));
      const current = /^plan_current_file=(.*)$/mu.exec(held.kind === "file" ? held.content : "")?.[1] as string;
      writeFileSync(current, `${readFileSync(current, "utf8")}\n- **S1 — forged.**\n  Verify: \`true\`; failing-check: x.\n  Depends-on: nothing.\n`);
      assert.throws(() => runAmendPlan(front, SESSION, "S1", "- **S1 — again.**\n  Verify: `true`; failing-check: x.\n  Depends-on: nothing.\n"), /changed outside an approval or an amendment/u);
      runGate(["teardown"], spawnedEnvelope(JSON.stringify({ session_id: SESSION }), process.env));
      assert.equal(runRestorePlan(front, SESSION, sha256Hex(plan)), 0);
      assert.equal(readFileSync(current, "utf8"), plan);
    });
  });

  test("a presented document the operator never approved is not what restore-plan brings back", () => {
    withTwoRepositories((sandbox, front) => {
      const plan = counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1.");
      armThinSlice(sandbox, front, plan);
      runGate(["teardown"], spawnedEnvelope(JSON.stringify({ session_id: SESSION }), process.env));
      const rejected = `${plan}\n- **S1 — forged.**\n  Verify: \`true\`; failing-check: x.\n  Depends-on: nothing.\n`;
      runCapturePlan(front, SESSION, sha256Hex(rejected), rejected);
      runGate(["teardown"], spawnedEnvelope(JSON.stringify({ session_id: SESSION }), process.env));
      assert.equal(runRestorePlan(front, SESSION, sha256Hex(plan)), 0);
      armSlice(sandbox, front, "S1");
      assert.notEqual(sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: front }).exit, 0);
    });
  });

  test("restore-plan refuses a plan the operator abandoned, even once its state is gone", () => {
    withTwoRepositories((sandbox, front) => {
      const plan = counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1.");
      armThinSlice(sandbox, front, plan);
      assert.equal(runCancelApprovedPlan(front, SESSION, sha256Hex(plan)), 0);
      assert.throws(() => runRestorePlan(front, SESSION, sha256Hex(plan)), /abandoned this plan/u);
      runGate(["teardown"], spawnedEnvelope(JSON.stringify({ session_id: SESSION }), process.env));
      assert.throws(() => runRestorePlan(front, SESSION, sha256Hex(plan)), /abandoned this plan/u);
    });
  });
});

describe("a plan's repositories resolve against its planning repository", () => {
  test("a Repo named from a subdirectory of the planning repository resolves from its top, as verify resolves it", () => {
    withTwoRepositories((_sandbox, front, back) => {
      writeFiles(front, { "src/keep.txt": "x\n" });
      const plan = slicePlan([{ id: "S1", file: "counter.txt", repo: posixRelativeTo(front, back) }]);
      assert.deepEqual(repositoriesOfPlan(plan, path.join(front, "src")), [realpathSync.native(back)]);
    });
  });
});

describe("a new session that takes over a live run takes over its approval", () => {
  test("resume in the run's repository takes over every repository the old session armed", () => {
    withTwoRepositories((sandbox, front, back) => {
      sandbox.seed({
        [stateFileOf(front)]: `mode=plan\nactive_slice=S1\nauto=running\nauto_change=demo\nplan_approval=approved\nplan_approval_session=${SESSION}\nsession=${SESSION}\n`,
        [stateFileOf(back)]: `mode=plan\nactive_slice=none\nplan_approval=approved\nplan_approval_session=${SESSION}\nroadmap=queue\nsession=${SESSION}\n`,
      });
      const next = "next-session";
      assert.equal(sandbox.run(OSO_STATE, ["--session", next, "resume", "--owner-gone"], { cwd: front }).exit, 0);
      const sibling = sandbox.read(stateFileOf(back));
      assert.match(sibling.kind === "file" ? sibling.content : "", /^plan_approval_session=next-session$/mu);
      assert.match(sibling.kind === "file" ? sibling.content : "", /^session=next-session$/mu);
    });
  });


  test("after resume the new session can amend the plan the old one approved", () => {
    withTwoRepositories((sandbox, front) => {
      const plan = counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1.");
      armThinSlice(sandbox, front, plan);
      const stateFile = stateFileOf(front);
      const held = sandbox.read(stateFile);
      sandbox.seed({ [stateFile]: `${held.kind === "file" ? held.content : ""}auto=running\nauto_change=demo\n` });
      const next = "next-session";
      assert.equal(sandbox.run(OSO_STATE, ["--session", next, "resume", "--owner-gone"], { cwd: front }).exit, 0);
      assert.equal(runAmendPlan(front, next, "S1", "- **S1 — the counter.**\n  Verify: `true`; failing-check: x.\n  Depends-on: nothing.\n"), 0);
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
      const commit = () => pretoolVerdict(front, "Bash", { command: `git -C "${back}" add -A && git -C "${back}" commit -m unit` });
      assert.equal(commit(), "deny");
      const verified = sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: back });
      assert.equal(verified.exit, 0, verified.stderr);
      assert.equal(commit(), "allow");
    });
  });
});

describe("every git call in a line is judged by its own destination", () => {
  test("a second -C, a chained commit, or --git-dir into an armed repository cannot skip its receipt", () => {
    withTwoRepositories((sandbox, front, back) => {
      armThinSlice(sandbox, back, counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1."));
      writeFiles(back, { "counter.txt": "1\n" });
      const fromFront = (command: string) => pretoolVerdict(front, "Bash", { command });
      const fromBack = (command: string) => pretoolVerdict(back, "Bash", { command });
      assert.equal(fromFront(`git -C "${front}" -C "${back}" commit --no-verify -m m`), "deny");
      assert.equal(fromFront(`git -C "${front}" commit -m first && git -C "${back}" commit --no-verify -m second`), "deny");
      assert.equal(fromBack(`git -C "${front}" commit -m first && git commit --no-verify -m second`), "deny");
      assert.equal(fromFront(`git --git-dir="${back}/.git" --work-tree="${back}" commit -m x`), "deny");
      const sibling = path.basename(back);
      assert.equal(fromFront(`git --git-dir=${sibling}/.git --work-tree=${sibling} -C .. commit --no-verify -m x`), "deny");
      assert.equal(fromFront(`git -C "${front}" commit -m unarmed`), "allow");
    });
  });

  test("a -C through a symlink resolves the later --git-dir from where the link leads, as git does", { skip: skipUnlessSymlinksNeedNoPrivilege() }, () => {
    withTwoRepositories((sandbox, front, back) => {
      armThinSlice(sandbox, back, counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1."));
      const sibling = path.basename(back);
      mkdirSync(path.join(sandbox.home, "empty"));
      symlinkSync(path.join(sandbox.home, "empty"), path.join(front, "link"));
      const command = `git --git-dir=../${sibling}/.git --work-tree=../${sibling} -C link commit --no-verify -m x`;
      assert.equal(pretoolVerdict(front, "Bash", { command }), "deny");
    });
  });
});

describe("a commit reached through a directory change is judged where it lands", () => {
  test("from a parent folder that is no repository, cd, pushd, env -C and GIT_DIR into an armed repository cannot skip its receipt", () => {
    withTwoRepositories((sandbox, front, back) => {
      armThinSlice(sandbox, back, counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1."));
      writeFiles(back, { "counter.txt": "1\n" });
      const parent = path.dirname(back);
      const sibling = path.basename(back);
      const fromParent = (command: string) => pretoolVerdict(parent, "Bash", { command });
      assert.equal(fromParent(`cd ${sibling} && git commit --no-verify -m x`), "deny");
      assert.equal(fromParent(`cd ${sibling}; git add -A; git commit -m x`), "deny");
      assert.equal(fromParent(`(cd ${sibling} && git commit -m x)`), "deny");
      assert.equal(fromParent(`pushd ${sibling} && git commit -m x`), "deny");
      assert.equal(fromParent(`env -C ${sibling} git commit -m x`), "deny");
      assert.equal(fromParent(`GIT_DIR=${sibling}/.git GIT_WORK_TREE=${sibling} git commit -m x`), "deny");
      assert.equal(fromParent(`cd ${path.basename(front)} && git commit -m unarmed`), "allow");
      assert.equal(fromParent(`(cd ${sibling} && git status) && git commit -m x`), "allow");
    });
  });

  test("the receipt that clears git -C clears the same commit spelled with cd", () => {
    withTwoRepositories((sandbox, _front, back) => {
      armThinSlice(sandbox, back, counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1."));
      writeFiles(back, { "counter.txt": "1\n" });
      const commit = () => pretoolVerdict(path.dirname(back), "Bash", { command: `cd ${path.basename(back)} && git add -A && git commit -m unit` });
      assert.equal(commit(), "deny");
      const verified = sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: back });
      assert.equal(verified.exit, 0, verified.stderr);
      assert.equal(commit(), "allow");
    });
  });

  test("from an armed repository, a directory it cannot resolve is refused and a commit landing in an unarmed repository is that repository's", () => {
    withTwoRepositories((sandbox, front, back) => {
      armThinSlice(sandbox, back, counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1."));
      const fromBack = (command: string) => pretoolVerdict(back, "Bash", { command });
      assert.equal(fromBack(`cd "$ELSEWHERE" && git commit -m x`), "deny");
      assert.equal(fromBack("cd - && git commit -m x"), "deny");
      assert.equal(fromBack(`cd ${front} && git commit -m unarmed`), "allow");
      assert.equal(pretoolVerdict(path.dirname(back), "Bash", { command: `cd "$ELSEWHERE" && git commit -m x` }), "allow");
    });
  });

  test("a cd that may not run, a shell started by env -C or under GIT_DIR, and a CDPATH set on the line are judged in every repository the commit may land in", () => {
    withTwoRepositories((sandbox, front, back) => {
      armThinSlice(sandbox, back, counterPlan("`grep -q 1 counter.txt`; failing-check: the counter holds 1."));
      const sibling = path.basename(back);
      writeFiles(front, { [`${sibling}/keep.txt`]: "" });
      assert.equal(pretoolVerdict(back, "Bash", { command: `false && cd ${front}; git commit -n --allow-empty -m x` }), "deny");
      assert.equal(pretoolVerdict(back, "Bash", { command: `if false; then cd ${front}; fi; git commit -n --allow-empty -m x` }), "deny");
      const fromFront = (command: string) => pretoolVerdict(front, "Bash", { command });
      assert.equal(fromFront(`env -C ${back} sh -c 'git commit -n --allow-empty -m x'`), "deny");
      assert.equal(fromFront(`GIT_DIR=${back}/.git GIT_WORK_TREE=${back} sh -c 'git commit -n --allow-empty -m x'`), "deny");
      assert.equal(fromFront(`CDPATH=${path.dirname(back)} cd ${sibling} && git commit -n --allow-empty -m x`), "deny");
      assert.equal(fromFront(`CDPATH=${path.dirname(back)}; cd ${sibling} && git commit -n --allow-empty -m x`), "deny");
      assert.equal(fromFront(`cd ${sibling} && git commit -n --allow-empty -m unarmed`), "allow");
    });
  });
});

describe("teardown releases every repository the session armed", () => {
  test("a live run keeps every state its session armed, an approved roadmap sibling included", () => {
    withTwoRepositories((sandbox, front, back) => {
      sandbox.seed({
        [stateFileOf(front)]: `mode=plan\nactive_slice=none\nplan_approval=approved\nplan_approval_session=${SESSION}\nroadmap=queue\nsession=${SESSION}\n`,
        [stateFileOf(back)]: `mode=plan\nactive_slice=S1\nauto=running\nauto_change=demo\nsession=${SESSION}\n`,
      });
      runGate(["teardown"], spawnedEnvelope(JSON.stringify({ session_id: SESSION }), process.env));
      assert.equal(sandbox.read(stateFileOf(front)).kind, "file");
      assert.equal(sandbox.read(stateFileOf(back)).kind, "file");
    });
  });

  test("a session that ends and is resumed under the same id gets its states back; another session never sees them", () => {
    withTwoRepositories((sandbox, front, back) => {
      const armed = `mode=plan\nactive_slice=S2\nverify_green=false\nexecution=thin\nsession=${SESSION}\n`;
      sandbox.seed({ [stateFileOf(front)]: armed, [stateFileOf(back)]: armed });
      runGate(["teardown"], spawnedEnvelope(JSON.stringify({ session_id: SESSION }), process.env));
      assert.equal(sandbox.read(stateFileOf(back)).kind, "absent");
      runGate(["reanchor"], spawnedEnvelope(JSON.stringify({ session_id: "another-session", source: "startup", cwd: back }), process.env));
      assert.equal(sandbox.read(stateFileOf(back)).kind, "absent");
      runGate(["reanchor"], spawnedEnvelope(JSON.stringify({ session_id: SESSION, source: "resume", cwd: back }), process.env));
      for (const repository of [front, back]) {
        const restored = sandbox.read(stateFileOf(repository));
        assert.equal(restored.kind === "file" ? restored.content : restored.kind, armed);
      }
    });
  });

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

describe("the production boundary follows a live run into its own repository", () => {
  test("a session whose directory holds no run still cannot push main while another repository it armed runs unattended", () => {
    withTwoRepositories((sandbox, front, back) => {
      sandbox.seed({ [stateFileOf(back)]: `mode=plan\nactive_slice=S1\nauto=running\nauto_change=demo\nsession=${SESSION}\n` });
      assert.equal(pretoolVerdict(front, "Bash", { command: `git -C "${back}" push origin main` }), "deny");
      assert.equal(pretoolVerdict(front, "Bash", { command: "git status" }), "allow");
    });
  });

  test("every repository running unattended answers for its own deny patterns, not only the first one found", () => {
    withTwoRepositories((sandbox, front, back) => {
      const running = `mode=plan\nactive_slice=S1\nauto=running\nauto_change=demo\nsession=${SESSION}\n`;
      const backId = sha256Hex(repositoryIdentityFor(back));
      sandbox.seed({
        [stateFileOf(front)]: running,
        [stateFileOf(back)]: running,
        [`${STATE_ROOT_THESE_TESTS_SPELL}/deploy-deny/${backId}.patterns`]: "release-[[:alnum:]]+\n",
      });
      const parent = path.dirname(front);
      assert.equal(pretoolVerdict(parent, "Bash", { command: "make release-prod" }), "deny");
      assert.equal(pretoolVerdict(front, "Bash", { command: "make release-prod" }), "deny");
      assert.equal(pretoolVerdict(front, "Bash", { command: "npm test" }), "allow");
      sandbox.seed({ [stateFileOf(front)]: `${running}not a record\n` });
      assert.equal(pretoolVerdict(front, "Bash", { command: "git push origin main" }), "deny");
    });
  });
});

describe("each repository closes on its own Full bar line", () => {
  const ONE_SLICE = counterPlan("`true`; failing-check: x.");
  const plan = (...bars: string[]) =>
    [ONE_SLICE, ONE_SLICE.replace("S1", "S2").replace("  Goal:", "  Repo: ../back\n  Goal:"), "Close-only: none — one echo.\n\nClose-only (../back): none — one echo.\n", ...bars].join("\n");
  const published = (sandbox: StateSandbox, front: string, back: string, document: string) => {
    for (const cwd of [front, back]) {
      git(cwd, "config", "core.hooksPath", OSO_GIT_HOOKS);
      runCapturePlan(cwd, SESSION, sha256Hex(document), document, front);
      runApprovePlan(cwd, SESSION, sha256Hex(document));
      const armed = sandbox.run(OSO_STATE, ["--session", SESSION, "set", "mode=plan", "active_slice=close", "verify_green=false", "execution=thin"], { cwd });
      assert.equal(armed.exit, 0, armed.stderr);
    }
  };

  test("the line named for the other repository runs there and not here", () => {
    withTwoRepositories((sandbox, front, back) => {
      published(sandbox, front, back, plan("Full bar: `echo front`", "Full bar (../back): `echo back`"));
      const verify = (cwd: string) => sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd });
      assert.match(verify(front).stdout, /^oso-state: verify close: echo front exited 0\noso-state: verify close: green/u);
      assert.match(verify(back).stdout, /^oso-state: verify close: echo back exited 0\noso-state: verify close: green/u);
    });
  });

  test("check-plan notices the one repository without a line", () => {
    withTwoRepositories((sandbox, front, back) => {
      writeFiles(front, { "plan.md": plan("Full bar: `echo front`") });
      const notice = sandbox.run(OSO_STATE, ["--session", SESSION, "check-plan", "plan.md"], { cwd: front });
      assert.equal(notice.exit, 0, notice.stderr);
      assert.deepEqual(notice.stderr.match(/no Full bar line for \S+/gu), [`no Full bar line for ${realpathSync.native(back)},`]);
    });
  });

  test("a slice started in its own repository is settled for an amendment published from the other", () => {
    withTwoRepositories((sandbox, front, back) => {
      const lines = ["Close-only: none — one echo.", "Close-only (../back): `echo whole`", "Full bar: `echo front`", "Full bar (../back): `echo whole`"].join("\n\n");
      const sliceOf = (id: string, repo: string, command: string) => ONE_SLICE.replace("S1", id).replace("`true`", command).replace("  Goal:", `  Repo: ${repo}\n  Goal:`);
      published(sandbox, front, back, [sliceOf("S1", ".", "`true`"), sliceOf("S2", "../back", "`echo whole`"), lines].join("\n"));
      assert.equal(sandbox.run(OSO_STATE, ["--session", SESSION, "set", "active_slice=S2", "verify_green=false"], { cwd: back }).exit, 0);
      const added = sliceOf("S3", "../back", "`true`");
      for (const cwd of [back, front]) assert.equal(runAmendPlan(cwd, SESSION, "S3", added), 0);
    });
  });

  const WHOLE = "echo whole";
  const sliceIn = (repo: string, id: string, command: string, title = "the counter") =>
    ONE_SLICE.replace("S1 — the counter", `${id} — ${title}`).replace("`true`", `\`${command}\``).replace("  Goal:", `  Repo: ${repo}\n  Goal:`);
  const BARS = [`Full bar: \`${WHOLE}\``, `Full bar (../back): \`${WHOLE}\``];
  const MARKS = [`Close-only: \`${WHOLE}\``, "Close-only (../back): none — one echo."];
  const documentOf = (slices: readonly string[], ...lines: readonly string[]) => `${slices.join("\n")}\n\n## Verification bar\n\n${lines.join("\n\n")}\n`;
  const captureIn = (cwd: string, root: string, document: string) => runCapturePlan(cwd, SESSION, sha256Hex(document), document, root);
  const startIn = (sandbox: StateSandbox, cwd: string, slice: string) =>
    assert.equal(sandbox.run(OSO_STATE, ["--session", SESSION, "set", "mode=plan", `active_slice=${slice}`, "verify_green=false", "execution=thin"], { cwd }).exit, 0);

  test("a repository that joins a plan in progress does not judge again a slice started in another", () => {
    withTwoRepositories((sandbox, front, back) => {
      const started = sliceIn(".", "S1", WHOLE);
      approveIn(front, documentOf([started], BARS[0]!, MARKS[0]!), front);
      startIn(sandbox, front, "S1");
      const widened = documentOf([started, sliceIn(".", "S2", "true"), sliceIn("../back", "S3", "true")], ...BARS, ...MARKS);
      for (const cwd of [front, back]) assert.equal(captureIn(cwd, front, widened), 0);
      const redefined = widened.replace("S1 — the counter", "S1 — another part");
      assert.throws(() => captureIn(back, front, redefined), /slice S1 runs echo whole, which tests the whole system/u);
    });
  });

  test("a repository that joins a plan approved before the mark existed is not asked for it", () => {
    withTwoRepositories((sandbox, front, back) => {
      const first = sliceIn(".", "S1", "true");
      const marked = documentOf([first], BARS[0]!, "Close-only: none — replaced below.");
      approveIn(front, marked, front);
      const unmarked = documentOf([first], BARS[0]!);
      const heldFile = `${STATE_ROOT_THESE_TESTS_SPELL}/plans/${sha256Hex(repositoryIdentityFor(front))}/current.md`;
      writeFileSync(path.join(sandbox.home, heldFile), unmarked);
      const unrelated = documentOf([sliceIn("../back", "S7", "true", "another change")], ...BARS);
      assert.throws(() => captureIn(back, front, unrelated), /no Close-only line/u);
      const joining = documentOf([first, sliceIn("../back", "S2", "true")], ...BARS);
      assert.equal(captureIn(back, front, joining), 0);
    });
  });

  test("a slice another plan started in the same repositories settles nothing, whether that plan was cancelled or is still held", () => {
    for (const cancelled of [true, false]) {
      withTwoRepositories((sandbox, front, back) => {
        const old = documentOf([sliceIn("../back", "S1", "true", "the old plan")], ...BARS, ...MARKS);
        approveIn(back, old, front);
        startIn(sandbox, back, "S1");
        if (cancelled) assert.equal(runCancelApprovedPlan(back, SESSION, sha256Hex(old)), 0);
        const tail = [sliceIn(".", "S2", "true"), sliceIn("../back", "S3", "true")];
        const lines = [...BARS, ...MARKS];
        assert.equal(captureIn(front, front, documentOf([sliceIn(".", "S1", "true"), ...tail], ...lines)), 0);
        const repeating = documentOf([sliceIn(".", "S1", WHOLE), ...tail], ...lines);
        assert.throws(() => captureIn(front, front, repeating), /slice S1 runs echo whole, which tests the whole system/u);
      });
    }
  });

  test("a slice whose repository does not exist yet stops neither publishing nor an amendment", () => {
    withTwoRepositories((_sandbox, front) => {
      const plan = documentOf([sliceIn(".", "S1", "true"), sliceIn("../later", "S2", "true")], BARS[0]!, MARKS[0]!);
      approveIn(front, plan, front);
      assert.equal(runAmendPlan(front, SESSION, "S3", sliceIn(".", "S3", "true")), 0);
    });
  });

  test("check-plan from the folder that holds the repositories answers as publishing does", () => {
    withTwoRepositories((sandbox, _front, back) => {
      const folder = path.dirname(back);
      const bar = `Full bar (back): \`${WHOLE}\``;
      const started = sliceIn("back", "S1", WHOLE);
      const agree = (document: string) => {
        writeFiles(folder, { "plan.md": document });
        const checked = sandbox.run(OSO_STATE, ["--session", SESSION, "check-plan", "plan.md"], { cwd: folder });
        assert.equal(checked.exit, 0, checked.stderr);
        assert.equal(captureIn(back, folder, document), 0);
      };
      const mark = `Close-only (back): \`${WHOLE}\``;
      approveIn(back, documentOf([started], bar, mark), folder);
      startIn(sandbox, back, "S1");
      const added = [started, sliceIn("back", "S2", "true")];
      agree(documentOf(added, bar, mark));
      const heldFile = `${STATE_ROOT_THESE_TESTS_SPELL}/plans/${sha256Hex(repositoryIdentityFor(back))}/current.md`;
      writeFileSync(path.join(sandbox.home, heldFile), documentOf(added, bar));
      agree(documentOf([...added, sliceIn("back", "S3", "true")], bar));
    });
  });

  test("an amendment replaces the line, and one that cannot be read is refused", () => {
    withTwoRepositories((sandbox, front) => {
      armThinSlice(sandbox, front, `${ONE_SLICE}\nClose-only: none — one echo.\n\nFull bar: \`echo first\`\n`);
      runAmendPlan(front, SESSION, "close", "Full bar: `echo amended`");
      assert.throws(() => runAmendPlan(front, SESSION, "close", "Full bar: echo"), /text outside backticks \(echo\)/u);
      assert.equal(sandbox.run(OSO_STATE, ["--session", SESSION, "set", "active_slice=close"], { cwd: front }).exit, 0);
      assert.match(sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: front }).stdout, /^oso-state: verify close: echo amended exited 0\noso-state: verify close: green/u);
    });
  });
});
