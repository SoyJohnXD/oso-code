import assert from "node:assert/strict";
import { appendFileSync, chmodSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { runApprovePlan, runCapturePlan } from "../../src/state/plan.ts";
import { repositoryIdentityFor, sha256Hex } from "../../src/state/store.ts";
import { approvedSliceText } from "../../src/state/plan.ts";
import { approvedVerifyOf, committedTreeOf, workingTreeOf } from "../../src/verdict/green-receipt.ts";
import { plannedFilesOf } from "../../src/verdict/scope.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { skipUnlessChmodChangesFileMode, skipUnlessKillReachesTheParentProcess } from "../support/win32-skip-guards.ts";
import {
  repositoryRoot,
  STATE_ROOT_THESE_TESTS_SPELL,
  type StateSandbox,
  type StateSubject,
  withStateSandbox,
} from "../support/state-sandbox.ts";
import { git, writeFiles } from "../support/repository-files.ts";

const SESSION = "receipt-session";
const OSO_GIT_HOOKS = path.join(repositoryRoot, "plugin", "git-hooks");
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

function planWithVerify(verify: string, files = "`counter.txt`"): string {
  return [
    "# Repaso de cambios",
    "",
    "## Slices",
    "",
    "- **S1 — the counter.**",
    "  Goal: the counter counts.",
    `  Files: ${files}.`,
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
      git(repository, "config", "core.hooksPath", OSO_GIT_HOOKS);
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

describe("the slice form /plan prescribes is the form execution parses", () => {
  const skill = readFileSync(path.join(repositoryRoot, "plugin", "skills", "plan", "SKILL.md"), "utf8");
  const example = /```text\n([\s\S]*?)```/u.exec(skill)?.[1] ?? "";
  const exception = /`(Verify: Verify-exception: [^`]+)`/u.exec(skill)?.[1] ?? "";

  test("the example slice yields its commands and its planned files", () => {
    const document = `# Repaso de cambios\n\n## Slices\n\n${example}`;
    const slice = approvedSliceText(document, "S1");
    assert.ok(slice !== undefined, "the example's header names no slice S1");
    assert.deepEqual(approvedVerifyOf(slice), { kind: "commands", commands: ["npm test", "npm run typecheck"] });
    assert.deepEqual(plannedFilesOf(document), ["src/rates/client.ts", "src/rates/"]);
  });

  test("the exception line yields a receipted exception with its reason", () => {
    const document = `# Repaso de cambios\n\n## Slices\n\n${example.replace(/  Verify: .*\n/u, `  ${exception}\n`)}`;
    const verify = approvedVerifyOf(approvedSliceText(document, "S1") ?? "");
    assert.equal(verify.kind, "exception", exception);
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

  test("another session can neither verify nor reuse this session's slice, even when its commands would pass", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, verify, runsFile }) => {
      writeFiles(repository, { "counter.txt": "1\n" });
      const run = verify({ session: OTHER_SESSION });
      assert.notEqual(run.exit, 0);
      assert.doesNotMatch(run.stdout, /exited/u);
      assert.throws(() => readFileSync(runsFile("receipts.jsonl"), "utf8"));
      assert.equal(verify().exit, 0);
    });
  });

  test("a missing bash at the configured path fails verify with exit 127 instead of passing", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, sandbox, commit }) => {
      writeFiles(repository, { "counter.txt": "1\n" });
      const run = sandbox.run(OSO_STATE, ["--session", SESSION, "verify"], { cwd: repository, env: { CLAUDE_CODE_GIT_BASH_PATH: path.join(repository, "no-bash") } });
      assert.equal(run.exit, 1);
      assert.match(run.stdout, /exited 127/u);
      assert.equal(commit(), "deny");
    });
  });

  test("a verify killed mid-run withdraws the earlier green, even once the files are back", { skip: skipUnlessKillReachesTheParentProcess() }, () => {
    withThinSlice(planWithVerify("`test -f flag || kill -9 $PPID`; failing-check: the flag."), ({ repository, verify, commit, hook }) => {
      writeFileSync(path.join(repository, ".git", "info", "exclude"), "flag\n");
      writeFiles(repository, { flag: "" });
      assert.equal(verify().exit, 0);
      rmSync(path.join(repository, "flag"));
      assert.throws(() => verify(), /SIGKILL/u);
      writeFiles(repository, { flag: "" });
      assert.equal(commit(), "deny");
      assert.equal(hook().exit, 1);
    });
  });

  test("a verify that cannot record its attempt runs nothing and says so", { skip: skipUnlessChmodChangesFileMode() }, () => {
    withThinSlice(planWithVerify("`touch ran`; failing-check: red."), ({ repository, verify, runsFile }) => {
      writeFileSync(path.join(repository, ".git", "info", "exclude"), "ran\n");
      verify();
      rmSync(path.join(repository, "ran"), { force: true });
      chmodSync(runsFile("receipts.jsonl"), 0o444);
      const run = verify();
      chmodSync(runsFile("receipts.jsonl"), 0o644);
      assert.notEqual(run.exit, 0);
      assert.match(run.stderr, /could not be recorded, so nothing ran/u);
      assert.throws(() => readFileSync(path.join(repository, "ran")));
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

describe("a Verify line that does not parse whole is never receipted", () => {
  for (const verify of [
    "Verify-exception: docs; `false`; failing-check: red.",
    "`true`; `false; failing-check: red.",
    "Verify-exception: ; failing-check: red.",
    "`true`; Verify-exception: also docs; failing-check: red.",
    "`true`; false; failing-check: red.",
    "`true`; npm run typecheck; failing-check: red.",
    "`true`; failing-check: first.\n  Verify: `false`; failing-check: second.",
  ]) {
    test(verify, () => {
      assert.equal(approvedVerifyOf(planWithVerify(verify)).kind, "missing");
      withThinSlice(planWithVerify(verify), ({ verify: run, commit, hook }) => {
        const outcome = run();
        assert.notEqual(outcome.exit, 0);
        assert.match(outcome.stderr, /cannot be receipted/u);
        assert.equal(commit(), "deny");
        assert.equal(hook().exit, 1);
      });
    });
  }

  test("a Verify line with no failing-check: outside its commands is refused", () => {
    assert.equal(approvedVerifyOf(planWithVerify("`true`; the counter test passes.")).kind, "missing");
  });

  test("a backticked failing-check: inside a command stays part of that command, so it runs", () => {
    const verify = "`true`; `false \"failing-check:\"`; failing-check: red.";
    assert.deepEqual(approvedVerifyOf(planWithVerify(verify)), { kind: "commands", commands: ["true", "false \"failing-check:\""] });
    withThinSlice(planWithVerify(verify), ({ verify: run, commit }) => {
      const outcome = run();
      assert.equal(outcome.exit, 1);
      assert.match(outcome.stdout, /false "failing-check:" exited 1/u);
      assert.equal(commit(), "deny");
    });
  });
});

describe("a receipt is checked whole before it counts", () => {
  test("a fabricated receipt for a slice whose Verify cannot be receipted is refused by both layers", () => {
    withThinSlice(planWithVerify("no check; failing-check: red."), ({ repository, verify, commit, hook, runsFile }) => {
      assert.notEqual(verify().exit, 0);
      git(repository, "add", "-A");
      const digest = sha256Hex(planWithVerify("no check; failing-check: red."));
      const forged = { kind: "green-receipt", slice: "S1", session: SESSION, plan_digest: digest, commands: [], exception: null, tree: git(repository, "write-tree"), passed: true, time: "t" };
      mkdirSync(path.dirname(runsFile("receipts.jsonl")), { recursive: true });
      appendFileSync(runsFile("receipts.jsonl"), `${JSON.stringify(forged)}\n`);
      assert.equal(commit(), "deny");
      assert.equal(hook().exit, 1);
    });
  });

  test("a receipt naming another plan, another exception or malformed commands is refused by both layers", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, verify, commit, hook, runsFile }) => {
      writeFiles(repository, { "counter.txt": "1\n" });
      assert.equal(verify().exit, 0);
      git(repository, "add", "-A");
      const receipts = runsFile("receipts.jsonl");
      const newest = JSON.parse(readFileSync(receipts, "utf8").trim().split("\n").at(-1)!);
      for (const forged of [
        { ...newest, plan_digest: "0".repeat(64) },
        { ...newest, exception: "no test needed" },
        { ...newest, commands: ["grep -q 1 counter.txt"] },
      ]) {
        appendFileSync(receipts, `${JSON.stringify(forged)}\n`);
        assert.equal(commit(), "deny", JSON.stringify(forged));
        assert.equal(hook().exit, 1, JSON.stringify(forged));
        appendFileSync(receipts, `${JSON.stringify(newest)}\n`);
        assert.equal(commit(), "allow");
      }
    });
  });

  test("an unreadable record after the newest receipt withdraws it", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, verify, commit, hook, runsFile }) => {
      writeFiles(repository, { "counter.txt": "1\n" });
      assert.equal(verify().exit, 0);
      git(repository, "add", "-A");
      appendFileSync(runsFile("receipts.jsonl"), '{"kind":"green-receipt","slice":"S1","sess\n');
      assert.equal(commit(), "deny");
      assert.equal(hook().exit, 1);
    });
  });
});

describe("the receipt sees a same-size edit git itself sees", () => {
  const SECOND = 1_700_000_000;

  function racyEdit(repository: string, indexSeconds: number): void {
    git(repository, "config", "core.trustctime", "false");
    const counter = path.join(repository, "counter.txt");
    utimesSync(counter, SECOND + 0.5, SECOND + 0.5);
    git(repository, "update-index", "--refresh");
    utimesSync(path.join(repository, ".git", "index"), indexSeconds, indexSeconds);
    writeFileSync(counter, "9\n");
    utimesSync(counter, SECOND + 0.5, SECOND + 0.5);
  }

  test("an index written before the edit's timestamp", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository }) => {
      racyEdit(repository, SECOND + 0.2);
      assert.equal(git(repository, "diff", "--name-only"), "counter.txt");
      assert.notEqual(workingTreeOf(repository), committedTreeOf(repository));
    });
  });

  test("an index written late in the edit's own second", (context) => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository }) => {
      racyEdit(repository, SECOND + 0.9999);
      if (git(repository, "diff", "--name-only") !== "counter.txt") {
        context.skip("this git compares index timestamps to the nanosecond, so it does not see the edit either");
        return;
      }
      assert.notEqual(workingTreeOf(repository), committedTreeOf(repository));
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
        `git --work-tree=${repository} commit -m unit`,
        "git commit -nm unit",
        "git commit -anm unit",
        "git commit --no-verif -m unit",
        "git commit-tree HEAD^{tree} -m unit",
        "git update-ref refs/heads/main HEAD",
      ]) {
        assert.equal(commit(line), "deny", line);
      }
      for (const line of [
        "git commit -am unit",
        'git commit -m "document core.hooksPath and --no-verify"',
        "git commit --message=unit --signoff",
        "git commit -a -m unit -- counter.txt",
        "git commit -i -m unit counter.txt",
        "git commit --amend --no-edit --no-post-rewrite",
        "git commit --pathspec-from-file=list --pathspec-file-nul -m unit",
        "git --literal-pathspecs commit -m unit",
      ]) {
        assert.equal(commit(line), "allow", line);
      }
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

describe("the thin path runs only where oso's git hook runs", () => {
  test("verify refuses in a repository whose pre-commit is not oso's, and says how to wire it", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, verify }) => {
      writeFiles(repository, { "counter.txt": "1\n" });
      git(repository, "config", "--unset", "core.hooksPath");
      const run = verify();
      assert.notEqual(run.exit, 0);
      assert.match(run.stderr, /pre-commit hook does not run in this repository/u);
      git(repository, "config", "core.hooksPath", OSO_GIT_HOOKS);
      assert.equal(verify().exit, 0);
    });
  });

  test("an oso hook git would skip because it is not executable counts as no hook", { skip: skipUnlessChmodChangesFileMode() }, () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, verify }) => {
      writeFiles(repository, { "counter.txt": "1\n", "hooks/pre-commit": `#!/bin/sh\nexec node ${OSO_GIT_HOOKS}/../dist/precommit.js\n` });
      writeFileSync(path.join(repository, ".git", "info", "exclude"), "hooks/\n");
      chmodSync(path.join(repository, "hooks", "pre-commit"), 0o644);
      git(repository, "config", "core.hooksPath", path.join(repository, "hooks"));
      assert.match(verify().stderr, /pre-commit hook does not run in this repository/u);
      chmodSync(path.join(repository, "hooks", "pre-commit"), 0o755);
      assert.equal(verify().exit, 0);
    });
  });
});

describe("outside an approved slice the thin path keeps the classic green rail", () => {
  test("the close's own slice commits on its green, never without it, and an unarmed checkout still refuses", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, oso, commit, hook }) => {
      writeFiles(repository, { "counter.txt": "1\n" });
      git(repository, "add", "-A");
      assert.equal(oso("--session", SESSION, "set", "active_slice=debt-sweep", "verify_green=false").exit, 0);
      assert.equal(commit(), "deny");
      assert.equal(hook().exit, 1);
      assert.equal(oso("--session", SESSION, "set", "verify_green=true").exit, 0);
      assert.equal(commit(), "allow");
      assert.equal(hook().exit, 0);
      assert.equal(oso("--session", SESSION, "set", "active_slice=none").exit, 0);
      assert.equal(commit(), "deny");
      assert.equal(hook().exit, 1);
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
      git(repository, "reset", "-q");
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

  test("a ** glob plans files at any depth, the top level included", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE, "`counter.txt`, `src/**/*.ts`"), ({ repository, verify, hook }) => {
      writeFiles(repository, { "counter.txt": "1\n", "src/item.ts": "", "src/deep/more.ts": "" });
      assert.equal(verify().exit, 0);
      git(repository, "add", "-A");
      assert.deepEqual(hook(), { exit: 0, stdout: "", stderr: "" });
    });
  });

  test("a warning that cannot be recorded says so, and the commit still proceeds", { skip: skipUnlessChmodChangesFileMode() }, () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, verify, hook, runsFile }) => {
      writeFiles(repository, { "counter.txt": "1\n", "notes.txt": "draft\n" });
      assert.equal(verify().exit, 0);
      git(repository, "add", "-A");
      writeFileSync(runsFile("scope.jsonl"), "");
      chmodSync(runsFile("scope.jsonl"), 0o444);
      const warned = hook();
      chmodSync(runsFile("scope.jsonl"), 0o644);
      assert.equal(warned.exit, 0);
      assert.match(warned.stderr, /NOT recorded/u);
    });
  });

  test("the report shows only the findings of the approved plan held now", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ oso, runsFile }) => {
      mkdirSync(path.dirname(runsFile("scope.jsonl")), { recursive: true });
      const elsewhere = { kind: "out-of-plan", slice: "S1", session: SESSION, plan_digest: "0".repeat(64), files: ["old.txt"], time: "t" };
      writeFileSync(runsFile("scope.jsonl"), `${JSON.stringify(elsewhere)}\n`);
      assert.equal(JSON.parse(oso("report", "--json").stdout).thin, undefined);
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

const CLOSING_BAR = "Full bar: `grep -q 1 counter.txt`; `test -f counter.txt`";

function planWithBar(bar: string): string {
  return `${planWithVerify(COUNTER_HOLDS_ONE)}\n## Verification bar\n\n${bar}\n`;
}

function armClose({ oso }: Project): void {
  assert.equal(oso("--session", SESSION, "set", "active_slice=close", "verify_green=true").exit, 0);
}

function closingEvidence({ oso }: Project): { full_bar: Record<string, unknown>; unstable: string[] } {
  return JSON.parse(oso("report", "--json").stdout).closing;
}

describe("the closing commit rests on the plan's full bar, run on the files it records", () => {
  test("verify_green alone never commits the close; the bar's receipt does, until a file changes", () => {
    withThinSlice(planWithBar(CLOSING_BAR), (project) => {
      const { repository, verify, commit, hook } = project;
      armClose(project);
      writeFiles(repository, { "counter.txt": "1\n" });
      assert.equal(commit(), "deny");
      assert.deepEqual(closingEvidence(project).full_bar, { state: "not-run" });
      const run = verify();
      assert.equal(run.exit, 0, run.stderr);
      assert.match(run.stdout, /verify close: grep -q 1 counter\.txt exited 0\n.*verify close: test -f counter\.txt exited 0/u);
      assert.equal(commit(), "allow");
      assert.deepEqual(closingEvidence(project).full_bar, { state: "passed" });
      writeFiles(repository, { "counter.txt": "1\nreviewed\n" });
      assert.equal(commit(), "deny");
      git(repository, "add", "-A");
      const stale = hook();
      assert.equal(stale.exit, 1);
      assert.match(stale.stderr, /files changed after the close's green receipt; run oso-state verify again/u);
      assert.deepEqual(closingEvidence(project).full_bar, { state: "stale" });
    });
  });

  test("the receipt still counts once the files are committed, and after the state is closed", () => {
    withThinSlice(planWithBar(CLOSING_BAR), (project) => {
      const { repository, verify, oso } = project;
      armClose(project);
      writeFiles(repository, { "counter.txt": "1\n" });
      assert.equal(verify().exit, 0);
      git(repository, "add", "-A");
      git(repository, "-c", "core.hooksPath=/dev/null", "commit", "-qm", "fix: review");
      assert.equal(oso("--session", SESSION, "close").exit, 0);
      assert.match(oso("report").stdout, /^full bar {2}passed on the current files$/mu);
    });
  });

  test("a red command is named in the report and refuses the commit", () => {
    withThinSlice(planWithBar(CLOSING_BAR), (project) => {
      armClose(project);
      assert.equal(project.verify().exit, 1);
      assert.equal(project.commit(), "deny");
      assert.match(project.oso("report").stdout, /^full bar {2}failed: grep -q 1 counter\.txt exited 1$/mu);
    });
  });

  test("a plan with no Full bar line closes on verify_green as before, and the report says nobody checked it", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), (project) => {
      writeFiles(project.repository, { "counter.txt": "1\n" });
      armClose(project);
      assert.equal(project.commit(), "allow");
      assert.match(project.verify().stderr, /the plan has no Full bar line for this repository.*close on verify_green/u);
      assert.match(project.oso("report").stdout, /^full bar {2}not checked by oso: the plan has no Full bar line/mu);
    });
  });
});

describe("a command with two outcomes on the same files is reported as unstable", () => {
  const FLAG = "`test -f .git/flag`; failing-check: the flag.";

  test("it failed and then passed with no change in the code", () => {
    withThinSlice(planWithVerify(FLAG), (project) => {
      assert.equal(project.verify().exit, 1);
      writeFileSync(path.join(project.repository, ".git", "flag"), "");
      assert.equal(project.verify().exit, 0);
      assert.deepEqual(closingEvidence(project).unstable, ["test -f .git/flag"]);
      assert.match(project.oso("report").stdout, /^unstable {2}test -f \.git\/flag failed and then passed on the same files$/mu);
    });
  });

  test("a failure answered by a change in the code is not", () => {
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), (project) => {
      assert.equal(project.verify().exit, 1);
      writeFiles(project.repository, { "counter.txt": "1\n" });
      assert.equal(project.verify().exit, 0);
      assert.deepEqual(closingEvidence(project).unstable, []);
    });
  });
});

describe("check-plan reads the Full bar line before the operator approves", () => {
  const checked = (bar: string) =>
    withThinSlice(planWithVerify(COUNTER_HOLDS_ONE), ({ repository, oso }) => {
      writeFiles(repository, { "plan.md": planWithBar(bar) });
      return oso("--session", SESSION, "check-plan", "plan.md");
    });

  test("a readable line passes in silence, with a closing period and in bold too", () => {
    for (const bar of [CLOSING_BAR, `${CLOSING_BAR}.`, "- **Full bar:** `npm test`"]) {
      const run = checked(bar);
      assert.deepEqual([run.exit, run.stderr], [0, ""], bar);
    }
  });

  test("an empty, repeated, unclosed or prose line is refused with its reason", () => {
    const refused: readonly (readonly [string, RegExp])[] = [
      ["Full bar:", /names no command in backticks/u],
      [`${CLOSING_BAR}\n${CLOSING_BAR}`, /more than one Full bar line for the planning repository/u],
      ["Full bar: `npm test", /leaves a backtick unclosed/u],
      ["Full bar: run `npm test`", /text outside backticks \(run\)/u],
      [`${CLOSING_BAR}\nFull bar (./): \`true\``, /more than one Full bar line for/u],
      ["Full bar (../elsewhere): `npm test`", /names no repository/u],
    ];
    for (const [bar, reason] of refused) {
      const run = checked(bar);
      assert.equal(run.exit, 1, bar);
      assert.match(run.stderr, reason);
    }
  });

  test("a plan without the line is accepted with a notice", () => {
    const run = checked("");
    assert.equal(run.exit, 0);
    assert.match(run.stderr, /no Full bar line for .*project, so its closing commit will rest on verify_green/u);
  });
});
