import assert from "node:assert/strict";
import { existsSync, readdirSync, realpathSync, symlinkSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { sha256Hex } from "../../src/state/store.ts";
import { git } from "../support/repository-files.ts";
import { skipUnlessSymlinksNeedNoPrivilege } from "../support/win32-skip-guards.ts";
import {
  repositoryRoot,
  STATE_ROOT_THESE_TESTS_SPELL,
  STATE_SUBJECT,
  type StateSandbox,
  type SubjectRun,
  skipUnlessSpawnable,
  withStateSandbox,
} from "../support/state-sandbox.ts";

const SESSION = "parent-session";
const OSO_GIT_HOOKS = path.join(repositoryRoot, "plugin", "git-hooks");
const NEVER_ARMED = /is no git repository and is never armed/u;

type Workspace = Readonly<{ sandbox: StateSandbox; parent: string; backend: string; frontend: string }>;

function withParentFolder(use: (workspace: Workspace) => void): void {
  withStateSandbox("workspace", (sandbox) => {
    const backend = sandbox.seedGitRepository("parent/backend");
    const frontend = sandbox.seedGitRepository("parent/frontend");
    sandbox.seedGitRepository("x");
    const lib = sandbox.seedGitRepository("outside/lib");
    const parent = path.dirname(backend);
    symlinkSync(lib, path.join(parent, "lib"));
    use({ sandbox, parent, backend, frontend });
  });
}

function planNaming(repos: readonly (string | undefined)[]): string {
  return [
    "# Repaso de cambios",
    "",
    "## Slices",
    "",
    ...repos.flatMap((repo, index) => [
      `- **S${index + 1} — the counter.**`,
      "  Goal: the counter counts.",
      "  Files: `counter.txt`.",
      "  Verify: `grep -q 1 counter.txt`; failing-check: the counter holds 1.",
      "  Depends-on: nothing.",
      ...(repo === undefined ? [] : [`  Repo: ${repo}`]),
    ]),
    "",
  ].join("\n");
}

function oso(sandbox: StateSandbox, cwd: string, argv: readonly string[], stdin = ""): SubjectRun {
  return sandbox.run(STATE_SUBJECT, ["--session", SESSION, ...argv], { cwd, stdin });
}

function publishInto({ sandbox, parent }: Workspace, repository: string, plan: string): SubjectRun {
  return oso(sandbox, parent, ["--repo", path.basename(repository), "capture-plan", sha256Hex(plan), "--root", parent], plan);
}

function stateFilesIn(sandbox: StateSandbox): readonly string[] {
  const stateRoot = path.join(sandbox.home, STATE_ROOT_THESE_TESTS_SPELL);
  return existsSync(stateRoot) ? readdirSync(stateRoot).filter((name) => name.endsWith(".state")) : [];
}

function stateOf(sandbox: StateSandbox, repository: string): string {
  const read = sandbox.read(`${STATE_ROOT_THESE_TESTS_SPELL}/${sha256Hex(gitCommonDirectoryOf(repository))}.state`);
  return read.kind === "file" ? read.content : "";
}

function gitCommonDirectoryOf(repository: string): string {
  return realpathSync.native(git(repository, "rev-parse", "--path-format=absolute", "--git-common-dir"));
}

describe("from a parent folder that is no repository, oso-state reaches each repository with --repo", { skip: skipUnlessSpawnable(STATE_SUBJECT) }, () => {
  test("a plan with a slice naming no Repo is refused at publish and writes no state", () => {
    withParentFolder((workspace) => {
      const run = publishInto(workspace, workspace.backend, planNaming(["backend", undefined]));
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /capture-plan is refused: slice S2: it names no Repo/u);
      assert.deepEqual(stateFilesIn(workspace.sandbox), []);
    });
  });

  test("Repo: backend publishes and arms only backend, never the parent or frontend", () => {
    withParentFolder((workspace) => {
      const { sandbox, parent, backend } = workspace;
      const plan = planNaming(["backend"]);
      const captured = publishInto(workspace, backend, plan);
      assert.equal(captured.exit, 0, captured.stderr);
      const approved = oso(sandbox, parent, ["--repo", "backend", "approve-plan", sha256Hex(plan)]);
      assert.equal(approved.exit, 0, approved.stderr);
      assert.match(stateOf(sandbox, backend), /^plan_approval=approved$/mu);
      assert.ok(stateOf(sandbox, backend).includes(`plan_root=${realpathSync.native(parent)}\n`));
      assert.deepEqual(stateFilesIn(sandbox), [`${sha256Hex(gitCommonDirectoryOf(backend))}.state`]);
    });
  });

  test("a symlinked Repo: lib is inside the parent, while Repo: ../x and an absolute Repo leave it", { skip: skipUnlessSymlinksNeedNoPrivilege() }, () => {
    withParentFolder((workspace) => {
      const { backend } = workspace;
      const linked = publishInto(workspace, backend, planNaming(["backend", "lib"]));
      assert.equal(linked.exit, 0, linked.stderr);
      const escaping = publishInto(workspace, backend, planNaming(["backend", "../x"]));
      assert.equal(escaping.exit, 1);
      assert.match(escaping.stderr, /slice S2: its Repo \.\.\/x leaves the planning folder/u);
      const absolute = publishInto(workspace, backend, planNaming([backend]));
      assert.equal(absolute.exit, 1);
      assert.match(absolute.stderr, /slice S1: its Repo .* leaves the planning folder/u);
    });
  });

  test("the parent itself is never armed, while show still reads it", () => {
    withParentFolder(({ sandbox, parent }) => {
      const armed = oso(sandbox, parent, ["set", "mode=plan", "active_slice=none", "verify_green=false"]);
      assert.equal(armed.exit, 1);
      assert.match(armed.stderr, /set refused: /u);
      assert.match(armed.stderr, NEVER_ARMED);
      const plan = planNaming(["backend"]);
      const captured = oso(sandbox, parent, ["capture-plan", sha256Hex(plan)], plan);
      assert.equal(captured.exit, 1);
      assert.match(captured.stderr, NEVER_ARMED);
      assert.deepEqual(stateFilesIn(sandbox), []);
      assert.equal(oso(sandbox, parent, ["show"]).exit, 0);
      const elsewhere = oso(sandbox, parent, ["--repo", ".", "show"]);
      assert.equal(elsewhere.exit, 1);
      assert.match(elsewhere.stderr, /--repo \. is no git repository/u);
    });
  });

  test("--repo runs show and ready in the repository it names", () => {
    withParentFolder(({ sandbox, parent, backend }) => {
      git(backend, "config", "core.hooksPath", OSO_GIT_HOOKS);
      const ready = oso(sandbox, parent, ["--repo", "backend", "ready"]);
      assert.equal(ready.exit, 0, ready.stderr);
      assert.ok(ready.stdout.includes(`ready: ${realpathSync.native(backend)} is clean`), ready.stdout);
      assert.equal(oso(sandbox, parent, ["--repo", "frontend", "ready"]).exit, 1);
      assert.equal(oso(sandbox, parent, ["--repo", "backend", "set", "roadmap=queue"]).exit, 0);
      assert.match(oso(sandbox, parent, ["--repo", "backend", "show"]).stdout, /^roadmap=queue$/mu);
    });
  });

  test("a roadmap published into a repository with --root keeps its children rooted in the parent, and the parent itself holds no roadmap", () => {
    withParentFolder((workspace) => {
      const { sandbox, parent, backend } = workspace;
      const queue = "# Roadmap\n\n1. the counter.\n";
      assert.equal(publishInto(workspace, backend, queue).exit, 0);
      assert.equal(oso(sandbox, parent, ["--repo", "backend", "approve-plan", sha256Hex(queue)]).exit, 0);
      assert.equal(oso(sandbox, parent, ["--repo", "backend", "set", "roadmap=queue"]).exit, 0);
      const childOf = (plan: string, ...from: string[]) =>
        oso(sandbox, parent, ["--repo", "backend", "child-plan", sha256Hex(plan), ...from], plan);
      const unnamed = childOf(planNaming([undefined]));
      assert.equal(unnamed.exit, 1);
      assert.match(unnamed.stderr, /child-plan is refused: slice S1: it names no Repo/u);
      const fromParent = childOf(planNaming(["backend"]), "--from", parent);
      assert.equal(fromParent.exit, 1);
      assert.match(fromParent.stderr, /is no git repository, so it holds no roadmap/u);
      const named = childOf(planNaming(["backend"]));
      assert.equal(named.exit, 0, named.stderr);
      assert.ok(stateOf(sandbox, backend).includes(`plan_root=${realpathSync.native(parent)}\n`));
    });
  });

  test("an unattended run started in each repository records that repository's own repo_path", () => {
    withParentFolder(({ sandbox, parent, backend, frontend }) => {
      for (const repository of [backend, frontend]) {
        const run = oso(sandbox, parent, ["--repo", path.basename(repository), "set", "auto=running", "auto_change=demo"]);
        assert.equal(run.exit, 0, run.stderr);
        assert.ok(stateOf(sandbox, repository).includes(`repo_path=${realpathSync.native(repository)}\n`));
      }
    });
  });
});
