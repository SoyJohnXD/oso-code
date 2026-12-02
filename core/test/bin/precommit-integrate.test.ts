import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { CLI_SUBJECT } from "../support/state-cli.ts";
import { repositoryRoot, withStateSandbox } from "../support/state-sandbox.ts";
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
        ["--session", WAVE_SESSION, "integrate", WAVE_CHANGE, "wave-1", "--generated", "gen", "--regenerate", "node tools/build.mjs", "--check", "node tools/build.mjs --check"],
        { cwd: repository.main, env: { CLAUDE_CODE_SESSION_ID: WAVE_SESSION } },
      );
      assert.equal(integrated.exit, 0, integrated.stdout + integrated.stderr);
      assert.equal(git(repository.main, "log", "-1", "--format=%s"), "chore(build): regenerate generated outputs after wave-1");
      assert.equal(git(repository.main, "status", "--porcelain"), "");
    });
  });
});
