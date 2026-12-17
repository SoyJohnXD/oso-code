import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { physicalPathOf } from "../../src/gates/thin-commit-line.ts";
import { commandsWithTheirDirectory } from "../../src/shell/working-directory.ts";
import { skipUnlessKernelRunsScriptFixtures, skipUnlessSymlinksNeedNoPrivilege } from "../support/win32-skip-guards.ts";

const PROBE = "git";
const ELSEWHERE_CDPATH = "/nonexistent-cdpath-root";

const LINES_THE_SHELL_SETTLES = [
  "cd a && git",
  "cd a; git",
  "cd a\ngit",
  "cd a/b && cd .. && git",
  "(cd a && git)",
  "(cd a); git",
  "cd a && (cd b && git)",
  "{ cd a; } && git",
  "if cd a; then git; fi",
  'cd "a" && git',
  "cd a/ && git",
  "cd -- a && git",
  "pushd a >/dev/null && git",
  "env -C a git",
  "env --chdir=a git",
  "cd link/.. && git",
  "cd -P link/.. && git",
  "env -C link/.. git",
  "cd ./a && git",
] as const;

const LINES_IT_CANNOT_SETTLE = [
  "cd $TARGET && git",
  "cd - && git",
  "cd && git",
  "cd ~ && git",
  "cd a* && git",
  "cd a | true; git",
  "cd a || exit 1; git",
  "cd a & git",
  "popd; git",
  "export GIT_DIR=a/.git; git",
  "cd missing && git",
  "cd a b && git",
] as const;

function withTree<T>(use: (root: string) => T): T {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "oso-cd-")));
  try {
    mkdirSync(path.join(root, "a", "b"), { recursive: true });
    mkdirSync(path.join(root, "bin"));
    symlinkSync(path.join(root, "a", "b"), path.join(root, "link"));
    writeFileSync(path.join(root, "bin", PROBE), "#!/bin/sh\npwd -P\n");
    chmodSync(path.join(root, "bin", PROBE), 0o755);
    return use(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function directoryTheShellRunsGitIn(root: string, line: string, cdPath?: string): string {
  const environment: NodeJS.ProcessEnv = { ...process.env, PATH: `${path.join(root, "bin")}${path.delimiter}${process.env["PATH"] ?? ""}` };
  delete environment["CDPATH"];
  if (cdPath !== undefined) environment["CDPATH"] = cdPath;
  const run = spawnSync("bash", ["-c", line], { cwd: root, env: environment, encoding: "utf8" });
  return run.stdout.trim();
}

function directoryTheReadingJudges(root: string, line: string, cdPath?: string): string | undefined | "no git call" {
  const git = commandsWithTheirDirectory(line, root, cdPath).find(({ command }) => command.tokens[0] === PROBE);
  if (git === undefined) return "no git call";
  return git.directory === undefined ? undefined : physicalPathOf(git.directory);
}

describe("the directory a command starts in, read against the real shell", () => {
  test(
    `${LINES_THE_SHELL_SETTLES.length} lines put git where bash puts it`,
    { skip: skipUnlessSymlinksNeedNoPrivilege() || skipUnlessKernelRunsScriptFixtures() },
    () => {
      withTree((root) => {
        const disagreements = LINES_THE_SHELL_SETTLES.map((line) => ({
          line,
          shell: directoryTheShellRunsGitIn(root, line),
          reading: directoryTheReadingJudges(root, line, undefined),
        })).filter(({ shell, reading }) => shell === "" || shell !== reading);
        assert.deepEqual(disagreements, []);
      });
    },
  );

  test("a logical cd through a symlink lands where bash lands, not where git -C would", { skip: skipUnlessSymlinksNeedNoPrivilege() }, () => {
    withTree((root) => {
      assert.equal(directoryTheReadingJudges(root, "cd link/.. && git"), root);
      assert.equal(directoryTheReadingJudges(root, "cd -P link/.. && git"), path.join(root, "a"));
    });
  });

  test(`${LINES_IT_CANNOT_SETTLE.length} lines whose directory needs running them are left unresolved`, { skip: skipUnlessSymlinksNeedNoPrivilege() }, () => {
    withTree((root) => {
      const settled = LINES_IT_CANNOT_SETTLE.filter((line) => directoryTheReadingJudges(root, line) !== undefined);
      assert.deepEqual(settled, []);
    });
  });

  test("with CDPATH set, a bare relative cd is unresolved while ./ and absolute targets still resolve", { skip: skipUnlessSymlinksNeedNoPrivilege() || skipUnlessKernelRunsScriptFixtures() }, () => {
    withTree((root) => {
      assert.equal(directoryTheReadingJudges(root, "cd a && git", ELSEWHERE_CDPATH), undefined);
      assert.equal(directoryTheReadingJudges(root, "cd ./a && git", ELSEWHERE_CDPATH), directoryTheShellRunsGitIn(root, "cd ./a && git", ELSEWHERE_CDPATH));
      const absolute = `cd ${path.join(root, "a")} && git`;
      assert.equal(directoryTheReadingJudges(root, absolute, ELSEWHERE_CDPATH), directoryTheShellRunsGitIn(root, absolute, ELSEWHERE_CDPATH));
    });
  });

  test("a command with no directory change starts where the line starts", () => {
    withTree((root) => {
      assert.equal(directoryTheReadingJudges(root, "git"), root);
      assert.equal(directoryTheReadingJudges(root, "echo cd a && git"), root);
    });
  });
});
