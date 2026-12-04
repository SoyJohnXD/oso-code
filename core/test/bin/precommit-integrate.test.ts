import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { CLI_SUBJECT } from "../support/state-cli.ts";
import { repositoryRoot, type StateSandbox, type StateSubject, type SubjectRun, withStateSandbox } from "../support/state-sandbox.ts";
import { git, INTEGRATION_STATE, seedWaveRepository, WAVE_CHANGE, WAVE_SESSION, writeFiles } from "../support/wave-repository.ts";

const BUILD_SCRIPT = `import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const sources = readdirSync("src").sort().map((name) => readFileSync("src/" + name, "utf8")).join("");
if (process.argv[2] === "--check") process.exit(readFileSync("gen/out.txt", "utf8") === sources ? 0 : 1);
writeFileSync("gen/out.txt", sources);
`;

const PRE_COMMIT_SHIM = `#!/bin/sh
exec "${process.execPath}" --experimental-strip-types "${path.join(repositoryRoot, "core", "src", "bin", "precommit.ts")}"
`;

function wireThePreCommitHook(main: string, root: string): void {
  const hooks = path.join(root, "hooks");
  mkdirSync(hooks, { recursive: true });
  writeFileSync(path.join(hooks, "pre-commit"), PRE_COMMIT_SHIM);
  chmodSync(path.join(hooks, "pre-commit"), 0o755);
  git(main, "config", "core.hooksPath", hooks);
}

const REGENERATION = ["--generated", "gen", "--regenerate", "node tools/build.mjs", "--check", "node tools/build.mjs --check"];

const HOST_SESSION = { CLAUDE_CODE_SESSION_ID: WAVE_SESSION };

const ORCHESTRATOR_GIT: StateSubject = { name: "git", command: ["git"] };

function integrateWaveOne(sandbox: StateSandbox, main: string): SubjectRun {
  return sandbox.run(CLI_SUBJECT, ["--session", WAVE_SESSION, "integrate", WAVE_CHANGE, "wave-1", ...REGENERATION], { cwd: main, env: HOST_SESSION });
}

describe("oso-state integrate commits through the armed pre-commit hook while the wave's verify is red", () => {
  test("a wave whose members conflict on a generated output lands with exit 0 and its regenerate commit", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = seedWaveRepository(sandbox, {
        members: [{ slice: "s1", place: "worktree" }, { slice: "s2", place: "worktree" }],
        generated: ["gen"],
        passed: ["s1", "s2"],
        committed: { "src/a.txt": "a\n", "src/b.txt": "b\n", "gen/out.txt": "a\nb\n", "tools/build.mjs": BUILD_SCRIPT },
      });
      for (const [slice, files] of [
        ["s1", { "src/a.txt": "a1\n", "gen/out.txt": "a1\nb\n" }],
        ["s2", { "src/b.txt": "b2\n", "gen/out.txt": "a\nb2\n" }],
      ] as const) {
        writeFiles(repository.worktreeOf(slice), files);
        git(repository.worktreeOf(slice), "commit", "-qam", slice);
      }
      wireThePreCommitHook(repository.main, sandbox.root);
      repository.setState(INTEGRATION_STATE);
      const integrated = sandbox.run(
        CLI_SUBJECT,
        ["--session", WAVE_SESSION, "integrate", WAVE_CHANGE, "wave-1", ...REGENERATION],
        { cwd: repository.main, env: HOST_SESSION },
      );
      assert.equal(integrated.exit, 0, integrated.stdout + integrated.stderr);
      assert.equal(git(repository.main, "log", "-1", "--format=%s"), "chore(build): regenerate generated outputs after wave-1");
      assert.equal(git(repository.main, "status", "--porcelain"), "");
    });
  });

  test("a mixed wave resumes to done after the orchestrator commits its conflict resolution through the hook", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = seedWaveRepository(sandbox, {
        members: [
          { slice: "s0", place: "main", files: ["src/c.txt"] },
          { slice: "s1", place: "worktree" },
          { slice: "s2", place: "worktree" },
        ],
        generated: ["gen"],
        passed: ["s0", "s1", "s2"],
        committed: { "src/a.txt": "a\n", "src/b.txt": "b\n", "gen/out.txt": "a\nb\n", "tools/build.mjs": BUILD_SCRIPT },
      });
      const { main } = repository;
      writeFiles(main, { "src/c.txt": "c\n" });
      git(main, "add", "src/c.txt");
      git(main, "commit", "-qm", "s0");
      for (const [slice, files] of [
        ["s1", { "src/a.txt": "a1\n" }],
        ["s2", { "src/a.txt": "a2\n" }],
      ] as const) {
        writeFiles(repository.worktreeOf(slice), files);
        git(repository.worktreeOf(slice), "commit", "-qam", slice);
      }
      wireThePreCommitHook(main, sandbox.root);
      repository.setState(INTEGRATION_STATE);

      const conflicted = integrateWaveOne(sandbox, main);
      assert.equal(conflicted.exit, 2, conflicted.stdout + conflicted.stderr);
      assert.match(conflicted.stdout, /^status: conflict\nat: s2 oso\/alpha\/s2\n/);

      writeFiles(main, { "src/a.txt": "a1\na2\n", "stray.txt": "stray\n" });
      git(main, "add", "src/a.txt", "stray.txt");
      const contaminated = sandbox.run(ORCHESTRATOR_GIT, ["-C", main, "commit", "--no-edit"], { env: HOST_SESSION });
      assert.notEqual(contaminated.exit, 0, contaminated.stdout);
      assert.match(contaminated.stderr, /stages paths that branch never changed: stray\.txt/);
      git(main, "rm", "-q", "--cached", "stray.txt");
      git(main, "clean", "-fq", "stray.txt");
      const resolved = sandbox.run(ORCHESTRATOR_GIT, ["-C", main, "commit", "--no-edit"], { env: HOST_SESSION });
      assert.equal(resolved.exit, 0, resolved.stdout + resolved.stderr);

      const resumed = integrateWaveOne(sandbox, main);
      assert.equal(resumed.exit, 0, resumed.stdout + resumed.stderr);
      assert.match(resumed.stdout, /^status: done\nalready_in: s1 oso\/alpha\/s1\nalready_in: s2 oso\/alpha\/s2\nnext_wave_start: /);
      assert.equal(git(main, "log", "-1", "--format=%s"), "chore(build): regenerate generated outputs after wave-1");
      assert.equal(git(main, "show", "HEAD:gen/out.txt"), "a1\na2\nb\nc");
      assert.equal(git(main, "status", "--porcelain"), "");
    });
  });
});
