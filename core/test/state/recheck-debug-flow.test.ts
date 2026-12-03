import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { CLI_SUBJECT, linesOf } from "../support/state-cli.ts";
import { STATE_ROOT_THESE_TESTS_SPELL, type StateSandbox, withStateSandbox } from "../support/state-sandbox.ts";

const SESSION = "ses-debug-recheck";
const DEBUG_FIX_STATE = `mode=debug\nactive_slice=fix\nverify_green=false\nsession=${SESSION}\n`;
const DEBUG_GREEN = ["--session", SESSION, "set", "mode=debug", "active_slice=none", "verify_green=true"];

type Repository = Readonly<{ directory: string; stateFile: string; verdictsFile: string }>;

function repositoryIn(sandbox: StateSandbox): Repository {
  const directory = sandbox.seedGitRepository("project");
  const commonDirectory = spawnSync("git", ["-C", directory, "rev-parse", "--path-format=absolute", "--git-common-dir"], {
    encoding: "utf8",
  }).stdout.trim();
  const key = createHash("sha256").update(commonDirectory).digest("hex");
  return {
    directory,
    stateFile: `${STATE_ROOT_THESE_TESTS_SPELL}/${key}.state`,
    verdictsFile: `${STATE_ROOT_THESE_TESTS_SPELL}/runs/${key}/verdicts.jsonl`,
  };
}

function seedDebugFail(sandbox: StateSandbox, repository: Repository): void {
  const arm = { kind: "arm", slice: "fix", session: SESSION, change: "bug-1", time: "2026-12-03T10:00:00Z" };
  const fail = {
    time: "2026-12-03T10:05:00Z",
    host: "claude",
    session: SESSION,
    change: "bug-1",
    slice: "fix",
    attempt: 1,
    role: "verifier",
    model: "sonnet",
    verdict: "fail",
    verdict_shape: "valid",
    escalated: false,
    findings: [{ finding: "a.ts:3 — the regression test is missing", recheck: "test -f fixed.txt" }],
    bar_rechecks: ["true"],
  };
  sandbox.seed({
    [repository.stateFile]: DEBUG_FIX_STATE,
    [repository.verdictsFile]: `${JSON.stringify(arm)}\n${JSON.stringify(fail)}\n`,
  });
}

describe("the debug flow's armed fix slice re-verifies through oso-state recheck", () => {
  test("a recheck-pass on the debug fix slice is recorded and the debug green is accepted", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = repositoryIn(sandbox);
      seedDebugFail(sandbox, repository);
      writeFileSync(path.join(repository.directory, "fixed.txt"), "");
      const rechecked = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck"], { cwd: repository.directory });
      assert.equal(rechecked.exit, 0, rechecked.stderr);
      const passes = linesOf(sandbox, repository.verdictsFile).filter((entry) => entry["kind"] === "recheck-pass");
      assert.deepEqual(
        passes.map(({ slice, verdict_attempt }) => ({ slice, verdict_attempt })),
        [{ slice: "fix", verdict_attempt: 1 }],
      );
      const green = sandbox.run(CLI_SUBJECT, DEBUG_GREEN, { cwd: repository.directory });
      assert.equal(green.exit, 0, green.stderr);
    });
  });

  test("a failing recheck on the debug fix slice records no pass", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = repositoryIn(sandbox);
      seedDebugFail(sandbox, repository);
      const rechecked = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck"], { cwd: repository.directory });
      assert.equal(rechecked.exit, 1);
      assert.deepEqual(
        linesOf(sandbox, repository.verdictsFile).filter((entry) => entry["kind"] === "recheck-pass"),
        [],
      );
    });
  });
});
