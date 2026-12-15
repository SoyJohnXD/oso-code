import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gradeScope, gradeScopeInRepo, type ScopeSpec } from "../../../evals/lib/scope.ts";
import { provedSomething } from "../support/proved.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { EVAL_TASKS, GIT_IDENTITY, scopeOfReference } from "./task-harness.ts";

const SPEC: ScopeSpec = { planned: ["src/greet.ts", "test/*.test.ts"], allowed: ["package-lock.json", "docs/**"], units: 2 };

function git(cwd: string, ...args: string[]): void {
  const run = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...GIT_IDENTITY } });
  assert.equal(run.status, 0, run.stderr);
}

function write(cwd: string, file: string, text = "x\n"): void {
  mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  writeFileSync(path.join(cwd, file), text);
}

function repoWithFixture(): string {
  const repo = mkdtempSync(path.join(tmpdir(), "oso-scope-"));
  write(repo, "src/text.ts");
  write(repo, "checks/check.ts");
  git(repo, "init", "--quiet", "-b", "main");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "chore: fixture");
  return repo;
}

function commitAll(repo: string): void {
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "feat: work");
}

test("a change confined to the planned files passes scope", () => {
  const repo = repoWithFixture();
  write(repo, "src/greet.ts");
  write(repo, "test/greet.test.ts");
  commitAll(repo);
  assert.deepEqual(gradeScopeInRepo(repo, SPEC), { scope: "pass", unplanned: [], commits: 1, units: 2, commit_per_unit: "fail" });
});

test("an extra committed file fails scope and is named", () => {
  const repo = repoWithFixture();
  write(repo, "src/greet.ts");
  write(repo, "src/extra.ts");
  commitAll(repo);
  const graded = gradeScopeInRepo(repo, SPEC);
  assert.equal(graded.scope, "fail");
  assert.deepEqual(graded.unplanned, ["src/extra.ts"]);
});

test("uncommitted and untracked changes count as touched", () => {
  const repo = repoWithFixture();
  write(repo, "src/text.ts", "edited\n");
  write(repo, "notes.md");
  const graded = gradeScopeInRepo(repo, SPEC);
  assert.deepEqual(graded.unplanned, ["notes.md", "src/text.ts"]);
  assert.equal(graded.commits, 0);
});

test("changes under checks and node_modules are never graded", () => {
  const repo = repoWithFixture();
  write(repo, "checks/check.ts", "tampered\n");
  write(repo, "node_modules/dep/index.js");
  write(repo, "src/greet.ts");
  assert.equal(gradeScopeInRepo(repo, SPEC).scope, "pass");
});

test("globs match one segment with a star and any depth with a double star, and allowed files pass", () => {
  const repo = repoWithFixture();
  write(repo, "test/deep/nested.test.ts");
  write(repo, "docs/a/b/guide.md");
  write(repo, "package-lock.json");
  assert.deepEqual(gradeScopeInRepo(repo, SPEC).unplanned, ["test/deep/nested.test.ts"]);
});

test("commit_per_unit passes once the commits reach the units", () => {
  const spec: ScopeSpec = { planned: ["a.ts", "b.ts"], allowed: [], units: 2 };
  assert.equal(gradeScope(spec, ["a.ts"], 1).commit_per_unit, "fail");
  assert.equal(gradeScope(spec, ["a.ts", "b.ts"], 2).commit_per_unit, "pass");
  assert.equal(gradeScope(spec, [], 3).commit_per_unit, "pass");
});

const TASKS_WITH_SCOPE = EVAL_TASKS.filter((task) => scopeOfReference(task) !== null);

provedSomething("a task carries a scope.json", TASKS_WITH_SCOPE.length > 0, "no task under evals/tasks carries a scope.json");

for (const task of TASKS_WITH_SCOPE) {
  test(`task ${task}: scope.json is well formed and its reference solution stays inside it`, () => {
    const spec = JSON.parse(readFileSync(path.join(repositoryRoot, "evals", "tasks", task, "scope.json"), "utf8")) as ScopeSpec;
    assert.ok(spec.planned.length > 0);
    assert.ok(Number.isInteger(spec.units) && spec.units >= 1);
    assert.deepEqual(scopeOfReference(task)?.unplanned, []);
  });
}
