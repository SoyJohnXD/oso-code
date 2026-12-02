import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { provedSomething } from "../support/proved.ts";
import {
  REPOSITORY_RUNS_DIR,
  repositoryRoot,
  skipUnlessSpawnable,
  STATE_FILE,
  withStateSandbox,
  type StateSubject,
} from "../support/state-sandbox.ts";
import {
  git,
  INTEGRATION_STATE,
  seedWaveRepository,
  type WaveMemberSeed,
  type WaveRepository,
  windowStateOf,
  writeFiles,
} from "../support/wave-repository.ts";

const PRE_COMMIT_HOOK: StateSubject = {
  name: "node core/src/bin/precommit.ts",
  command: [
    process.execPath,
    "--experimental-strip-types",
    path.join(repositoryRoot, "core", "src", "bin", "precommit.ts"),
  ],
};

const SESSION = "test-session";
const HOST_SESSION = { CLAUDE_CODE_SESSION_ID: SESSION };

provedSomething(
  `${PRE_COMMIT_HOOK.name} is spawnable here`,
  skipUnlessSpawnable(PRE_COMMIT_HOOK) === false,
  `${PRE_COMMIT_HOOK.name} cannot be spawned here, so the git layer's own boundary was never measured`,
);

describe("the git pre-commit hook's own boundary", { skip: skipUnlessSpawnable(PRE_COMMIT_HOOK) }, () => {
  test("a repository with no state file commits untouched", () => {
    const run = withStateSandbox("workspace", (sandbox) =>
      sandbox.run(PRE_COMMIT_HOOK, [], { env: HOST_SESSION }),
    );
    assert.deepEqual(run, { exit: 0, stdout: "", stderr: "" });
  });

  test("a terminal naming no session commits untouched", () => {
    const run = withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: `mode=plan\nverify_green=false\nsession=${SESSION}\n` });
      return sandbox.run(PRE_COMMIT_HOOK, []);
    });
    assert.deepEqual(run, { exit: 0, stdout: "", stderr: "" });
  });

  test("the marker a host with no session id sets arms the same gate when it names the owner", () => {
    const run = withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: "mode=plan\nverify_green=false\nsession=opencode-probe\n" });
      return sandbox.run(PRE_COMMIT_HOOK, [], { env: { OSO_AGENT: "opencode-probe" } });
    });
    assert.equal(run.exit, 1);
    assert.equal(run.stdout, "");
    assert.match(run.stderr, /^oso-code: the session verify is not green\./);
  });

  test("a marker naming a session other than the state's owner commits untouched", () => {
    const run = withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: "mode=plan\nverify_green=false\nsession=owner-session\n" });
      return sandbox.run(PRE_COMMIT_HOOK, [], { env: HOST_SESSION });
    });
    assert.deepEqual(run, { exit: 0, stdout: "", stderr: "" });
  });

  test("a state file carrying no mode arms no flow, so the owner's commit goes through", () => {
    const run = withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: `roadmap=harness-friction\nauto=running\nverify_green=false\nsession=${SESSION}\n` });
      return sandbox.run(PRE_COMMIT_HOOK, [], { env: HOST_SESSION });
    });
    assert.deepEqual(run, { exit: 0, stdout: "", stderr: "" });
  });

  test("the git layer denies a commit while verify is red", () => {
    const run = withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: `mode=plan\nverify_green=false\nsession=${SESSION}\n` });
      return sandbox.run(PRE_COMMIT_HOOK, [], { env: HOST_SESSION });
    });
    assert.equal(run.exit, 1);
    assert.equal(run.stdout, "");
    assert.equal(
      run.stderr,
      "oso-code: the session verify is not green. Resume plan mode's apply → verify loop until the verifier returns pass, then retry the commit.\n",
    );
  });

  test("the git layer lets a commit through once verify is green", () => {
    const run = withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: `mode=plan\nverify_green=true\nsession=${SESSION}\n` });
      return sandbox.run(PRE_COMMIT_HOOK, [], { env: HOST_SESSION });
    });
    assert.deepEqual(run, { exit: 0, stdout: "", stderr: "" });
  });

  test("the git layer denies a state path it cannot read", () => {
    const { run, home } = withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: { kind: "directory" } });
      return { run: sandbox.run(PRE_COMMIT_HOOK, [], { env: HOST_SESSION }), home: sandbox.home };
    });
    assert.equal(run.exit, 1);
    assert.match(run.stderr, /cannot be read/);
    assert.match(run.stderr, new RegExp(`oso-state --session ${SESSION} clear`));
    assert.ok(run.stderr.includes(home));
  });

  test("the git layer records its deny as the matcher's event", () => {
    const events = withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: `mode=plan\nverify_green=false\nsession=${SESSION}\n` });
      sandbox.run(PRE_COMMIT_HOOK, [], { env: HOST_SESSION });
      return sandbox.eventLogLines();
    });
    assert.equal(events.length, 1);
    const record = JSON.parse(events[0] as string) as Record<string, unknown>;
    assert.equal(record["event"], "commit-denied");
    assert.equal(record["session"], SESSION);
    assert.equal(record["command"], "");
    assert.equal(Object.hasOwn(record, "gate"), false);
    assert.equal(Object.hasOwn(record, "hook_event"), false);
  });

  describe("a named green window binds the commit to the tree of its wave member", () => {
    const MEMBERS: readonly WaveMemberSeed[] = [
      { slice: "s1", place: "main", files: ["base.txt"] },
      { slice: "s2", place: "worktree" },
      { slice: "s4", place: "worktree" },
    ];

    function commitIn(window: string, place: (repository: WaveRepository) => string): { exit: number; stderr: string } {
      return withStateSandbox("workspace", (sandbox) => {
        const repository = seedWaveRepository(sandbox, { members: MEMBERS });
        repository.setState(windowStateOf(window));
        return sandbox.run(PRE_COMMIT_HOOK, [], { env: HOST_SESSION, cwd: place(repository) });
      });
    }

    test("a main member's commit from the main checkout goes through", () => {
      const run = commitIn("s1", ({ main }) => main);
      assert.equal(run.exit, 0, run.stderr);
    });

    test("a main member's commit from a worktree is refused", () => {
      const run = commitIn("s1", ({ worktreeOf }) => worktreeOf("s2"));
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /slice s1 is placed in the main checkout/);
    });

    test("a worktree member's commit from its own worktree on its branch goes through", () => {
      const run = commitIn("s2", ({ worktreeOf }) => worktreeOf("s2"));
      assert.equal(run.exit, 0, run.stderr);
    });

    test("a worktree member's commit from the main checkout is refused", () => {
      const run = commitIn("s2", ({ main }) => main);
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /slice s2 is placed in a worktree on oso\/alpha\/s2/);
    });

    test("a worktree member's commit from another member's worktree is refused", () => {
      const run = commitIn("s2", ({ worktreeOf }) => worktreeOf("s4"));
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /oso\/alpha\/s4/);
    });

    test("a window naming a slice the started wave does not hold is refused", () => {
      const run = commitIn("s9", ({ main }) => main);
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /slice s9 is not a member of the started wave-1/);
    });

    test("a git failure while the window is named refuses the commit with its cause", () => {
      const run = withStateSandbox("workspace", (sandbox) => {
        const wave = { kind: "wave", wave: "wave-1", slices: [{ slice: "s1", risk: "low", place: "main", files: [] }], session: SESSION, change: "alpha", time: "2026-12-01T10:00:00Z" };
        sandbox.seed({ [STATE_FILE]: windowStateOf("s1"), [`${REPOSITORY_RUNS_DIR}/waves.jsonl`]: `${JSON.stringify(wave)}\n` });
        return sandbox.run(PRE_COMMIT_HOOK, [], { env: HOST_SESSION });
      });
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /could not be read \(.*\), so the commit is refused/);
    });

    test("an unnamed wave window and a sequential green leave every tree free", () => {
      const named = windowStateOf("s1");
      assert.equal(commitIn("s1", ({ worktreeOf }) => worktreeOf("s2")).exit, 1);
      const unnamed = (state: string) =>
        withStateSandbox("workspace", (sandbox) => {
          const repository = seedWaveRepository(sandbox, { members: MEMBERS });
          repository.setState(state);
          return sandbox.run(PRE_COMMIT_HOOK, [], { env: HOST_SESSION, cwd: repository.worktreeOf("s2") }).exit;
        });
      assert.equal(unnamed(named.replace("green_slice=s1\n", "")), 0);
      assert.equal(unnamed(named.replace("wave-1", "3")), 0);
    });
  });

  describe("a main member's commit stages only its planned files", () => {
    const COMMITTED = { "src/a.txt": "a\n", "src/b.txt": "b\n", "src/c.txt": "c\n", "gen/out.txt": "o\n" };
    const MEMBERS: readonly WaveMemberSeed[] = [
      { slice: "s1", place: "main", files: ["src/a.txt"] },
      { slice: "s3", place: "main", files: ["src/c.txt"] },
      { slice: "s2", place: "worktree" },
    ];

    function commitS1(staged: Readonly<Record<string, string>>, pending: Readonly<Record<string, string>>): { exit: number; stderr: string } {
      return withStateSandbox("workspace", (sandbox) => {
        const repository = seedWaveRepository(sandbox, { members: MEMBERS, generated: ["gen"], committed: COMMITTED });
        repository.setState(windowStateOf("s1"));
        writeFiles(repository.main, staged);
        git(repository.main, "add", "--", ...Object.keys(staged));
        writeFiles(repository.main, pending);
        return sandbox.run(PRE_COMMIT_HOOK, [], { env: HOST_SESSION, cwd: repository.main });
      });
    }

    test("its planned file commits while a sibling main member's edit and a generated output stay pending", () => {
      const run = commitS1({ "src/a.txt": "a1\n" }, { "src/c.txt": "c3\n", "gen/out.txt": "o2\n" });
      assert.equal(run.exit, 0, run.stderr);
    });

    test("a staged path outside its planned files is refused as contamination, naming the path", () => {
      const run = commitS1({ "src/a.txt": "a1\n", "src/b.txt": "b1\n" }, {});
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /contamination/);
      assert.match(run.stderr, /src\/b\.txt/);
      assert.doesNotMatch(run.stderr, /src\/a\.txt/);
    });

    test("a pending path no other main member plans is refused as contamination, naming the path", () => {
      const run = commitS1({ "src/a.txt": "a1\n" }, { "stray.txt": "x\n", "src/c.txt": "c3\n" });
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /contamination/);
      assert.match(run.stderr, /stray\.txt/);
      assert.doesNotMatch(run.stderr, /src\/c\.txt/);
    });
  });

  describe("the main checkout's integration commits go through without a green window", () => {
    const COMMITTED = { "src/a.txt": "a\n", "gen/out.txt": "o\n" };

    function conflictedMerge(repository: WaveRepository, branch: string): void {
      writeFiles(repository.main, { "src/a.txt": "main\n" });
      git(repository.main, "commit", "-qam", "main side");
      spawnSync("git", ["-C", repository.main, "merge", "--no-edit", branch], { encoding: "utf8" });
      writeFiles(repository.main, { "src/a.txt": "resolved\n" });
      git(repository.main, "add", "src/a.txt");
    }

    function mergeResolution(prepare: (repository: WaveRepository) => void): { exit: number; stderr: string } {
      return withStateSandbox("workspace", (sandbox) => {
        const repository = seedWaveRepository(sandbox, {
          members: [{ slice: "s2", place: "worktree" }, { slice: "s4", place: "worktree" }],
          generated: ["gen"],
          passed: ["s2"],
          committed: COMMITTED,
        });
        repository.setState(INTEGRATION_STATE);
        for (const slice of ["s2", "s4"]) {
          writeFiles(repository.worktreeOf(slice), { "src/a.txt": `${slice}\n` });
          git(repository.worktreeOf(slice), "commit", "-qam", slice);
        }
        prepare(repository);
        return sandbox.run(PRE_COMMIT_HOOK, [], { env: HOST_SESSION, cwd: repository.main });
      });
    }

    test("a merge-resolution commit while MERGE_HEAD is a receipted member's branch goes through", () => {
      const run = mergeResolution((repository) => conflictedMerge(repository, "oso/alpha/s2"));
      assert.equal(run.exit, 0, run.stderr);
    });

    test("a merge-resolution commit while MERGE_HEAD is a foreign branch is refused", () => {
      const run = mergeResolution((repository) => {
        git(repository.main, "branch", "feature", "HEAD");
        git(repository.main, "checkout", "-q", "feature");
        writeFiles(repository.main, { "src/a.txt": "feature\n" });
        git(repository.main, "commit", "-qam", "feature");
        git(repository.main, "checkout", "-q", "-");
        conflictedMerge(repository, "feature");
      });
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /^oso-code: the session verify is not green\./);
      assert.match(run.stderr, /MERGE_HEAD/);
    });

    test("a merge-resolution commit for a member with no pass is refused", () => {
      const run = mergeResolution((repository) => conflictedMerge(repository, "oso/alpha/s4"));
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /slice s4 has no verifier record/);
    });

    test("a merge-resolution commit staging a path the member never changed is refused, naming it", () => {
      const run = mergeResolution((repository) => {
        conflictedMerge(repository, "oso/alpha/s2");
        writeFiles(repository.main, { "src/smuggled.txt": "x\n" });
        git(repository.main, "add", "src/smuggled.txt");
      });
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /src\/smuggled\.txt/);
    });

    function regenerateCommit(landAll: boolean, staged: Readonly<Record<string, string>>): { exit: number; stderr: string } {
      return withStateSandbox("workspace", (sandbox) => {
        const repository = seedWaveRepository(sandbox, { members: [{ slice: "s2", place: "worktree" }], generated: ["gen"], passed: ["s2"], committed: COMMITTED });
        repository.setState(INTEGRATION_STATE);
        writeFiles(repository.worktreeOf("s2"), { "src/a.txt": "s2\n" });
        git(repository.worktreeOf("s2"), "commit", "-qam", "s2");
        if (landAll) git(repository.main, "merge", "-q", "--no-edit", "oso/alpha/s2");
        writeFiles(repository.main, staged);
        git(repository.main, "add", "--", ...Object.keys(staged));
        return sandbox.run(PRE_COMMIT_HOOK, [], { env: HOST_SESSION, cwd: repository.main });
      });
    }

    test("the regenerate commit staging only declared generated outputs goes through once every member is in HEAD", () => {
      const run = regenerateCommit(true, { "gen/out.txt": "s2\n" });
      assert.equal(run.exit, 0, run.stderr);
    });

    test("a regenerate-shaped commit staging a source path is refused", () => {
      const run = regenerateCommit(true, { "gen/out.txt": "s2\n", "src/a.txt": "sneaked\n" });
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /src\/a\.txt/);
    });

    test("a regenerate-shaped commit before every member is in HEAD is refused", () => {
      const run = regenerateCommit(false, { "gen/out.txt": "s2\n" });
      assert.equal(run.exit, 1);
      assert.match(run.stderr, /oso\/alpha\/s2 is not in HEAD/);
    });
  });
});
