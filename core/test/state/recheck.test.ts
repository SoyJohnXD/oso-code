import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import type { Finding } from "../../src/verdict/grammar.ts";
import { CLI_SUBJECT, linesOf } from "../support/state-cli.ts";
import { STATE_ROOT_THESE_TESTS_SPELL, type StateSandbox, withStateSandbox } from "../support/state-sandbox.ts";

const SESSION = "ses-recheck";
const SEQUENTIAL_STATE = `mode=plan\nactive_slice=1\nverify_green=false\nsession=${SESSION}\n`;
const WAVE_STATE = `mode=plan\nactive_slice=wave-1\nverify_green=false\nsession=${SESSION}\n`;
const SEQUENTIAL_GREEN = ["--session", SESSION, "set", "mode=plan", "active_slice=none", "verify_green=true"];
const WAVE_WINDOW = ["--session", SESSION, "set", "mode=plan", "active_slice=wave-1", "verify_green=true", "green_slice=s1"];

type Repository = Readonly<{ directory: string; stateFile: string; verdictsFile: string; wavesFile: string }>;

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
    wavesFile: `${STATE_ROOT_THESE_TESTS_SPELL}/runs/${key}/waves.jsonl`,
  };
}

function armMarker(slice: string, wave?: string): string {
  return JSON.stringify({ kind: "arm", slice, session: SESSION, change: "alpha", time: "2026-09-01T10:00:00Z", ...(wave === undefined ? {} : { wave }) });
}

function failRecord(slice: string, attempt: number, findings: readonly Finding[], barRechecks: readonly string[]): string {
  return JSON.stringify({
    time: "2026-09-01T10:05:00Z",
    host: "claude",
    session: SESSION,
    change: "alpha",
    slice,
    attempt,
    role: "verifier",
    model: "opus",
    verdict: "fail",
    verdict_shape: "valid",
    escalated: false,
    findings,
    bar_rechecks: barRechecks,
  });
}

function jsonLines(lines: readonly string[]): string {
  return lines.map((line) => `${line}\n`).join("");
}

function seedSequential(sandbox: StateSandbox, repository: Repository, records: readonly string[]): void {
  sandbox.seed({ [repository.stateFile]: SEQUENTIAL_STATE, [repository.verdictsFile]: jsonLines([armMarker("1"), ...records]) });
}

function recheckPassesIn(sandbox: StateSandbox, repository: Repository): Record<string, unknown>[] {
  return linesOf(sandbox, repository.verdictsFile).filter((entry) => entry["kind"] === "recheck-pass");
}

function stateOf(sandbox: StateSandbox, repository: Repository): string {
  const state = sandbox.read(repository.stateFile);
  return state.kind === "file" ? state.content : "";
}

const FIXED = { finding: "a.ts:3 — the debug log stays", recheck: "test -f fixed.txt" };

describe("oso-state recheck closes a fail only by running the judge's own recheck commands", () => {
  test("every recorded command exiting 0 writes a recheck-pass the receipt then accepts as the slice's green", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = repositoryIn(sandbox);
      seedSequential(sandbox, repository, [failRecord("1", 1, [FIXED], ["true"])]);
      writeFileSync(path.join(repository.directory, "fixed.txt"), "");
      const rechecked = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck"], { cwd: repository.directory });
      assert.equal(rechecked.exit, 0, rechecked.stderr);
      assert.deepEqual(
        recheckPassesIn(sandbox, repository).map(({ slice, verdict_attempt, session }) => ({ slice, verdict_attempt, session })),
        [{ slice: "1", verdict_attempt: 1, session: SESSION }],
      );
      const green = sandbox.run(CLI_SUBJECT, SEQUENTIAL_GREEN, { cwd: repository.directory });
      assert.equal(green.exit, 0, green.stderr);
      assert.match(stateOf(sandbox, repository), /^verify_green=true$/m);
    });
  });

  test("one command exiting 1 writes nothing passing, names that command with its exit code, and the green stays refused", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = repositoryIn(sandbox);
      seedSequential(sandbox, repository, [failRecord("1", 1, [FIXED], ["true"])]);
      const rechecked = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck"], { cwd: repository.directory });
      assert.equal(rechecked.exit, 1);
      assert.match(rechecked.stderr, /test -f fixed\.txt exited 1/);
      assert.deepEqual(recheckPassesIn(sandbox, repository), []);
      const green = sandbox.run(CLI_SUBJECT, SEQUENTIAL_GREEN, { cwd: repository.directory });
      assert.equal(green.exit, 1);
      assert.ok(green.stderr.startsWith("oso-state: set refused: "), green.stderr);
      assert.equal(stateOf(sandbox, repository), SEQUENTIAL_STATE);
    });
  });

  test("a verdict holding a finding without a recheck is refused, naming that finding, and nothing runs", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = repositoryIn(sandbox);
      const unrechecked = { finding: "b.ts:9 — the name reads as a generic" };
      seedSequential(sandbox, repository, [failRecord("1", 1, [{ ...FIXED, recheck: "touch ran.txt" }, unrechecked], ["true"])]);
      const refused = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck"], { cwd: repository.directory });
      assert.equal(refused.exit, 1);
      assert.ok(refused.stderr.startsWith("oso-state: recheck refused: "), refused.stderr);
      assert.ok(refused.stderr.includes(unrechecked.finding), refused.stderr);
      assert.equal(existsSync(path.join(repository.directory, "ran.txt")), false);
      assert.deepEqual(recheckPassesIn(sandbox, repository), []);
    });
  });

  test("the commands run are the stored record's, and no command is taken from the arguments", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = repositoryIn(sandbox);
      seedSequential(sandbox, repository, [failRecord("1", 1, [{ ...FIXED, recheck: "touch ran.txt" }], ["true"])]);
      const handed = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck", "1", "true"], { cwd: repository.directory });
      assert.equal(handed.exit, 1);
      assert.deepEqual(recheckPassesIn(sandbox, repository), []);
      assert.equal(existsSync(path.join(repository.directory, "ran.txt")), false);
      const rechecked = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck"], { cwd: repository.directory });
      assert.equal(rechecked.exit, 0, rechecked.stderr);
      assert.equal(existsSync(path.join(repository.directory, "ran.txt")), true);
    });
  });

  test("a verdict newer than the recheck-pass takes the receipt back", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = repositoryIn(sandbox);
      seedSequential(sandbox, repository, [failRecord("1", 1, [{ ...FIXED, recheck: "true" }], ["true"])]);
      assert.equal(sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck"], { cwd: repository.directory }).exit, 0);
      const log = sandbox.read(repository.verdictsFile);
      const before = log.kind === "file" ? log.content : "";
      sandbox.seed({ [repository.verdictsFile]: `${before}${failRecord("1", 2, [{ finding: "c.ts:1 — new" }], [])}\n` });
      const green = sandbox.run(CLI_SUBJECT, SEQUENTIAL_GREEN, { cwd: repository.directory });
      assert.equal(green.exit, 1);
      assert.equal(stateOf(sandbox, repository), SEQUENTIAL_STATE);
    });
  });

  test("a wave slice's rechecks run in the worktree holding its branch and open its named window", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = repositoryIn(sandbox);
      const worktree = path.join(sandbox.home, "worktrees", "s1");
      spawnSync("git", ["-C", repository.directory, "worktree", "add", "-q", "-b", "oso/alpha/s1", worktree], { encoding: "utf8" });
      writeFileSync(path.join(worktree, "fixed.txt"), "");
      const wave = JSON.stringify({
        kind: "wave",
        wave: "wave-1",
        slices: [{ slice: "s1", risk: "low" }],
        session: SESSION,
        change: "alpha",
        time: "2026-09-01T09:59:00Z",
      });
      sandbox.seed({
        [repository.stateFile]: WAVE_STATE,
        [repository.wavesFile]: `${wave}\n`,
        [repository.verdictsFile]: jsonLines([armMarker("s1", "wave-1"), failRecord("s1", 1, [FIXED], ["true"])]),
      });
      assert.equal(sandbox.run(CLI_SUBJECT, WAVE_WINDOW, { cwd: repository.directory }).exit, 1);
      const rechecked = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck", "s1"], { cwd: repository.directory });
      assert.equal(rechecked.exit, 0, rechecked.stderr);
      const window = sandbox.run(CLI_SUBJECT, WAVE_WINDOW, { cwd: repository.directory });
      assert.equal(window.exit, 0, window.stderr);
      assert.match(stateOf(sandbox, repository), /^green_slice=s1$/m);
    });
  });

  test("a main wave member's rechecks run in the main checkout, where no worktree holds its branch", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = repositoryIn(sandbox);
      writeFileSync(path.join(repository.directory, "fixed.txt"), "");
      const wave = JSON.stringify({
        kind: "wave",
        wave: "wave-1",
        slices: [{ slice: "s1", risk: "low", place: "main", files: ["a.ts"] }],
        session: SESSION,
        change: "alpha",
        time: "2026-09-01T09:59:00Z",
      });
      sandbox.seed({
        [repository.stateFile]: WAVE_STATE,
        [repository.wavesFile]: `${wave}\n`,
        [repository.verdictsFile]: jsonLines([armMarker("s1", "wave-1"), failRecord("s1", 1, [FIXED], ["true"])]),
      });
      const rechecked = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck", "s1"], { cwd: repository.directory });
      assert.equal(rechecked.exit, 0, rechecked.stderr);
      assert.deepEqual(
        recheckPassesIn(sandbox, repository).map(({ slice, verdict_attempt }) => ({ slice, verdict_attempt })),
        [{ slice: "s1", verdict_attempt: 1 }],
      );
    });
  });

  test("report counts the slice a recheck-pass closed", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = repositoryIn(sandbox);
      seedSequential(sandbox, repository, [failRecord("1", 1, [{ ...FIXED, recheck: "true" }], ["true"])]);
      assert.equal(sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck"], { cwd: repository.directory }).exit, 0);
      const report = sandbox.run(CLI_SUBJECT, ["report", "--json"], { cwd: repository.directory });
      assert.equal(report.exit, 0, report.stderr);
      assert.equal((JSON.parse(report.stdout) as Record<string, unknown>)["recheck_closed_slices"], 1);
    });
  });
});
