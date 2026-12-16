import assert from "node:assert/strict";
import { appendFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { runApprovePlan, runCapturePlan } from "../../src/state/plan.ts";
import { repositoryIdentityFor, sha256Hex } from "../../src/state/store.ts";
import { approvedVerifyOf } from "../../src/verdict/green-receipt.ts";
import { plannedFilesOf } from "../../src/verdict/scope.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import {
  repositoryRoot,
  STATE_ROOT_THESE_TESTS_SPELL,
  type StateSandbox,
  type StateSubject,
  withStateSandbox,
} from "../support/state-sandbox.ts";
import { git, writeFiles } from "../support/wave-repository.ts";

const SESSION = "receipt-session";
const OTHER_SESSION = "other-session";

const OSO_STATE: StateSubject = {
  name: "core/src/bin/oso-state.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "oso-state.ts")],
};

const PRE_COMMIT_HOOK: StateSubject = {
  name: "node core/src/bin/precommit.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "precommit.ts")],
};

const EVERY_SLICE_NAMES_ITS_CHECK = readFileSync(
  path.join(repositoryRoot, "core", "test", "fixtures", "plan-documents", "every-slice-names-its-check.md"),
  "utf8",
);

const COUNTER_HOLDS_ONE = "`grep -q 1 counter.txt`; failing-check: the counter holds 1.";

function planWithVerify(verify: string): string {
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

type Project = Readonly<{
  repository: string;
  sandbox: StateSandbox;
  verify: (options?: { session?: string; cwd?: string }) => Readonly<{ exit: number; stdout: string; stderr: string }>;
  commit: (commandLine?: string) => string;
  hook: () => Readonly<{ exit: number; stderr: string }>;
  oso: (...argv: string[]) => Readonly<{ exit: number; stdout: string; stderr: string }>;
  runsFile: (name: string) => string;
  snapshotFile: () => string;
}>;

function withThinSlice<T>(plan: string, use: (project: Project) => T): T {
  return withStateSandbox("workspace", (sandbox) =>
    withHookEnvironment({ HOME: sandbox.home }, () => {
      const repository = sandbox.seedGitRepository("project", { "counter.txt": "0\n" });
      const digest = sha256Hex(plan);
      runCapturePlan(repository, SESSION, digest, plan);
      runApprovePlan(repository, SESSION, digest);
      const key = sha256Hex(repositoryIdentityFor(repository));
      const stateFile = `${STATE_ROOT_THESE_TESTS_SPELL}/${key}.state`;
      const held = sandbox.read(stateFile);
      const content = held.kind === "file" ? held.content : "";
      const kept = content.replace(/^(mode|active_slice|verify_green|session)=.*\n/gmu, "");
      sandbox.seed({ [stateFile]: `${kept}mode=plan\nactive_slice=S1\nverify_green=false\nexecution=thin\nsession=${SESSION}\n` });
      const oso = (...argv: string[]) => sandbox.run(OSO_STATE, argv, { cwd: repository });
      return use({
        repository,
        sandbox,
        oso,
        verify: ({ session = SESSION, cwd = repository } = {}) => sandbox.run(OSO_STATE, ["--session", session, "verify"], { cwd }),
        commit: (commandLine = "git add -A && git commit -m unit") => commitVerdict(repository, commandLine),
        hook: () => sandbox.run(PRE_COMMIT_HOOK, [], { env: { CLAUDE_CODE_SESSION_ID: SESSION }, cwd: repository }),
        runsFile: (name) => path.join(sandbox.home, STATE_ROOT_THESE_TESTS_SPELL, "runs", key, name),
        snapshotFile: () => path.join(sandbox.home, STATE_ROOT_THESE_TESTS_SPELL, "plans", key, `approved-${digest}.md`),
      });
    }),
  );
}

function commitVerdict(repository: string, commandLine: string): string {
  const payload = JSON.stringify({
    session_id: SESSION,
    cwd: repository,
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_input: { command: commandLine },
  });
  return runGate(["pretooluse"], spawnedEnvelope(payload, process.env)).verdict.kind;
}

describe("the approved Verify line names the commands a green receipt runs", () => {
  test("the backticked commands before failing-check: are the slice's commands, in order, wrapped lines joined", () => {
    assert.deepEqual(approvedVerifyOf(planWithVerify("`npm test`; `npm run\n    typecheck`; failing-check: `npm run other` goes red.")), {
      kind: "commands",
      commands: ["npm test", "npm run typecheck"],
    });
  });

  test("a Verify-exception slice is receipted as the exception it states", () => {
    const slice = EVERY_SLICE_NAMES_ITS_CHECK.slice(EVERY_SLICE_NAMES_ITS_CHECK.indexOf("- **S3"));
    assert.deepEqual(approvedVerifyOf(slice), { kind: "exception", reason: "prose only, and no automated check over a changelog entry is sensible." });
  });

  test("an exception with no reason, an exception mixed with commands, an empty command and no command are refused", () => {
    for (const verify of [
      "Verify-exception:",
      "`false`; Verify-exception: none; failing-check: red.",
      "`npm test`; `  `; failing-check: red.",
      "the tests pass; failing-check: a red test.",
    ]) {
      assert.equal(approvedVerifyOf(planWithVerify(verify)).kind, "missing", verify);
    }
  });

  test("Verify-exception: written inside the failing-check description is no exception", () => {
    assert.deepEqual(approvedVerifyOf(planWithVerify("`false`; failing-check: the parser rejects Verify-exception: with no reason")), {
      kind: "commands",
      commands: ["false"],
    });
  });
});

describe("oso-state verify runs the approved commands with their real exit status", () => {
  test("a command that prints PASS and exits 7 behind a grep filter fails with exit 7, and the commit is refused", () => {
    withThinSlice(planWithVerify("`(echo PASS; exit 7) | grep PASS`; failing-check: the counter test."), ({ verify, commit, hook }) => {
      const run = verify();
      assert.equal(run.exit, 1);
      assert.match(run.stdout, /exited 7/u);
      assert.equal(commit(), "deny");
      assert.equal(hook().exit, 1);
    });
  });

  test("passing commands record a receipt and both layers admit the commit of those exact files", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, verify, commit, hook }) => {
      writeFiles(repository, { "counter.txt": "1\n" });
      assert.equal(verify().exit, 0);
      assert.equal(commit(), "allow");
      git(repository, "add", "-A");
      const h = hook();
      assert.equal(h.exit, 0, h.stderr);
    });
  });

  test("a failed verify after a green one withdraws the green, even with unchanged files", () => {
    withThinSlice(planWithVerify("`test -f flag`; failing-check: the flag."), ({ repository, verify, commit }) => {
      writeFileSync(path.join(repository, ".git", "info", "exclude"), "flag\n");
      writeFiles(repository, { flag: "" });
      assert.equal(verify().exit, 0);
      rmSync(path.join(repository, "flag"));
      assert.equal(verify().exit, 1);
      assert.equal(commit(), "deny");
    });
  });

  test("an edit after the receipt, a review fix included, refuses the commit until verify runs again", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, verify, commit }) => {
      writeFiles(repository, { "counter.txt": "1\n" });
      assert.equal(verify().exit, 0);
      writeFiles(repository, { "counter.txt": "1\nreviewed\n" });
      assert.equal(commit(), "deny");
      assert.equal(verify().exit, 0);
      assert.equal(commit(), "allow");
    });
  });

  test("commands that change the files they verify are refused until the files settle", () => {
    withThinSlice(planWithVerify("`echo built >> counter.txt`; failing-check: the build."), ({ verify, commit }) => {
      assert.equal(verify().exit, 1);
      assert.equal(commit(), "deny");
    });
  });

  test("the commands run from the repository root, whatever directory verify is called from", () => {
    withThinSlice(planWithVerify("`test -f counter.txt`; failing-check: the counter exists."), ({ repository, verify }) => {
      writeFiles(repository, { "sub/counter.txt": "x\n", "sub/keep.txt": "" });
      git(repository, "add", "-A");
      git(repository, "commit", "-qm", "sub");
      git(repository, "rm", "-q", "counter.txt");
      assert.equal(verify({ cwd: path.join(repository, "sub") }).exit, 1);
    });
  });

  test("another session can neither verify nor reuse this session's slice", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ verify }) => {
      const run = verify({ session: OTHER_SESSION });
      assert.notEqual(run.exit, 0);
    });
  });
});

describe("a receipt counts only while it matches the approved plan", () => {
  test("a snapshot edited after approval is refused", () => {
    withThinSlice(planWithVerify("`false`; failing-check: red."), ({ verify, snapshotFile }) => {
      writeFileSync(snapshotFile(), readFileSync(snapshotFile(), "utf8").replace("`false`", "`true`"));
      const run = verify();
      assert.notEqual(run.exit, 0);
      assert.match(run.stderr, /no longer hashes/u);
    });
  });

  test("a hand-written receipt with a failed command or other commands is refused by both layers", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, verify, commit, hook, runsFile }) => {
      writeFiles(repository, { "counter.txt": "1\n" });
      assert.equal(verify().exit, 0);
      git(repository, "add", "-A");
      const receipts = runsFile("receipts.jsonl");
      const newest = JSON.parse(readFileSync(receipts, "utf8").trim().split("\n").at(-1)!);
      for (const forged of [
        { ...newest, commands: [{ command: "grep -q 1 counter.txt", exit: 7 }] },
        { ...newest, commands: [{ command: "true", exit: 0 }] },
        { ...newest, passed: false },
      ]) {
        appendFileSync(receipts, `${JSON.stringify(forged)}\n`);
        assert.equal(commit(), "deny");
        assert.equal(hook().exit, 1);
      }
    });
  });
});

describe("the thin path keeps the commit in its checkout and its hook", () => {
  test("redirected repositories and hook bypasses are refused even with a valid receipt", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, verify, commit }) => {
      writeFiles(repository, { "counter.txt": "1\n" });
      assert.equal(verify().exit, 0);
      for (const line of [
        "git -C ../elsewhere commit -m unit",
        `git --git-dir=${repository}/.git commit -m unit`,
        "git commit --no-verify -m unit",
        "git commit -n -m unit",
        "git -c core.hooksPath=/dev/null commit -m unit",
      ]) {
        assert.equal(commit(line), "deny", line);
      }
      assert.equal(commit("git commit -am unit"), "allow");
    });
  });

  test("staging a subset of the receipted files is refused by the git layer", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, verify, hook }) => {
      writeFiles(repository, { "counter.txt": "1\n", "notes.txt": "draft\n" });
      assert.equal(verify().exit, 0);
      git(repository, "add", "counter.txt");
      const partial = hook();
      assert.equal(partial.exit, 1);
      assert.match(partial.stderr, /files changed after slice S1's green receipt/u);
      git(repository, "add", "-A");
      assert.equal(hook().exit, 0);
    });
  });

  test("a thin slice closes only once its receipted files are committed", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, verify, oso }) => {
      writeFiles(repository, { "counter.txt": "1\n" });
      assert.notEqual(oso("--session", SESSION, "close-slice", "S1").exit, 0);
      assert.equal(verify().exit, 0);
      assert.notEqual(oso("--session", SESSION, "close-slice", "S1").exit, 0);
      git(repository, "add", "-A");
      git(repository, "commit", "-qm", "unit");
      assert.equal(oso("--session", SESSION, "close-slice", "S1").exit, 0);
    });
  });
});

describe("files outside the approved plan are warned and recorded at commit, never blocked", () => {
  test("the Files lines of every slice are the planned files, directories and globs included", () => {
    const planned = plannedFilesOf(EVERY_SLICE_NAMES_ITS_CHECK);
    assert.deepEqual(planned, ["core/src/state/plan.ts", "core/test/state/", "core/src/install/", "opencode/dist/oso-code.js", "CHANGELOG.md"]);
  });

  test("a planned file commits silently; an unplanned one commits with a warning and reaches the report", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, verify, hook, oso }) => {
      writeFiles(repository, { "counter.txt": "1\n" });
      assert.equal(verify().exit, 0);
      git(repository, "add", "-A");
      assert.deepEqual(hook(), { exit: 0, stdout: "", stderr: "" });
      writeFiles(repository, { "notes.txt": "draft\n" });
      assert.equal(verify().exit, 0);
      git(repository, "add", "-A");
      const warned = hook();
      assert.equal(warned.exit, 0);
      assert.match(warned.stderr, /slice S1 commits files outside the approved plan, recorded for the final review: notes\.txt/u);
      const report = JSON.parse(oso("report", "--json").stdout);
      assert.deepEqual(report.thin.out_of_plan, [{ slice: "S1", files: ["notes.txt"] }]);
    });
  });

  test("a receipted Verify-exception reaches the report as a visible exception", () => {
    withThinSlice(planWithVerify("Verify-exception: a counter needs no test."), ({ verify, oso }) => {
      assert.equal(verify().exit, 0);
      const report = JSON.parse(oso("report", "--json").stdout);
      assert.deepEqual(report.thin.verify_exceptions, [{ slice: "S1", reason: "a counter needs no test." }]);
      assert.match(oso("report").stdout, /verify exception {4}S1: a counter needs no test\./u);
    });
  });
});
