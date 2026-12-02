import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { CLI_SUBJECT, linesOf } from "../support/state-cli.ts";
import { EVENTS_LOG, STATE_ROOT_THESE_TESTS_SPELL, type StateSandbox, type SubjectRun, withStateSandbox } from "../support/state-sandbox.ts";
import { seedWaveRepository, WAVE_CHANGE, WAVE_SESSION, type WaveMemberSeed } from "../support/wave-repository.ts";

const SESSION = "ses-integrate";
const CHANGE = "alpha";
const REFUSED = "oso-state: integrate refused: ";

type Files = Readonly<Record<string, string>>;

type WaveFixture = Readonly<{ main: string; wavesFile: string; start: string; branch: string }>;

type IntegrateRun = Readonly<{ args?: readonly string[]; cwd?: string; env?: Readonly<Record<string, string>> }>;

function git(directory: string, ...argv: string[]): string {
  const run = spawnSync("git", ["-C", directory, ...argv], { encoding: "utf8" });
  assert.equal(run.status, 0, `git ${argv.join(" ")} in ${directory}: ${run.stderr}`);
  return run.stdout.trimEnd();
}

function commitFiles(directory: string, files: Files, message: string): void {
  if (Object.keys(files).length === 0) return;
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    writeFileSync(path.join(directory, file), content);
  }
  git(directory, "add", "-A");
  git(directory, "commit", "-qm", message);
}

function worktreeOf(sandbox: StateSandbox, slice: string): string {
  return path.join(sandbox.home, "worktrees", slice);
}

function branchOf(slice: string): string {
  return `oso/${CHANGE}/${slice}`;
}

function waveFixture(sandbox: StateSandbox, base: Files, members: Readonly<Record<string, Files>>, generated: readonly string[] = []): WaveFixture {
  const main = sandbox.seedGitRepository("project");
  git(main, "config", "core.autocrlf", "false");
  commitFiles(main, base, "base files");
  for (const [slice, files] of Object.entries(members)) {
    git(main, "worktree", "add", "-q", "-b", branchOf(slice), worktreeOf(sandbox, slice));
    commitFiles(worktreeOf(sandbox, slice), files, slice);
  }
  const commonDirectory = git(main, "rev-parse", "--path-format=absolute", "--git-common-dir");
  const key = createHash("sha256").update(commonDirectory).digest("hex");
  const fixture = {
    main,
    wavesFile: path.join(sandbox.home, STATE_ROOT_THESE_TESTS_SPELL, "runs", key, "waves.jsonl"),
    start: git(main, "rev-parse", "HEAD"),
    branch: git(main, "symbolic-ref", "--short", "HEAD"),
  };
  recordWave(fixture, "wave-1", Object.keys(members), { generated });
  return fixture;
}

function recordWave(fixture: WaveFixture, wave: string, slices: readonly string[], overrides: Readonly<Record<string, unknown>> = {}): void {
  const record = {
    kind: "wave",
    wave,
    slices: slices.map((slice) => ({ slice, risk: "low" })),
    session: SESSION,
    change: CHANGE,
    start: fixture.start,
    branch: fixture.branch,
    time: "2026-12-01T10:00:00Z",
    ...overrides,
  };
  mkdirSync(path.dirname(fixture.wavesFile), { recursive: true });
  appendFileSync(fixture.wavesFile, `${JSON.stringify(record)}\n`);
}

function integrate(sandbox: StateSandbox, fixture: WaveFixture, run: IntegrateRun = {}): SubjectRun {
  const args = run.args ?? [CHANGE, "wave-1"];
  return sandbox.run(CLI_SUBJECT, ["--session", SESSION, "integrate", ...args], { cwd: run.cwd ?? fixture.main, env: run.env ?? {} });
}

function listedWorktrees(main: string): string[] {
  return git(main, "worktree", "list", "--porcelain")
    .split("\n")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length));
}

function waveBranches(main: string): string {
  return git(main, "branch", "--list", `oso/${CHANGE}/*`);
}

function mergeConflictEvents(sandbox: StateSandbox): Record<string, unknown>[] {
  return linesOf(sandbox, EVENTS_LOG).filter((entry) => entry["event"] === "merge-conflict");
}

function treeSnapshotOf(main: string): string {
  return [
    git(main, "rev-parse", "HEAD"),
    git(main, "rev-parse", "--symbolic-full-name", "HEAD"),
    git(main, "status", "--porcelain"),
    git(main, "worktree", "list", "--porcelain"),
    git(main, "for-each-ref", "refs/heads"),
  ].join("\n");
}

describe("oso-state integrate merges a started wave into the main checkout", () => {
  test("a clean wave lands its first branch fast-forward and its second as a merge, then removes every worktree and branch", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(sandbox, {}, { s1: { "a.txt": "a\n" }, s2: { "b.txt": "b\n" } });
      const firstTip = git(fixture.main, "rev-parse", branchOf("s1"));
      const [, firstWorktree, secondWorktree] = listedWorktrees(fixture.main);
      const integrated = integrate(sandbox, fixture);
      assert.equal(integrated.exit, 0, integrated.stderr);
      const head = git(fixture.main, "rev-parse", "HEAD");
      assert.equal(
        integrated.stdout,
        [
          "status: done",
          `merged: s1 oso/alpha/s1 ${firstTip}`,
          `merged: s2 oso/alpha/s2 ${head}`,
          `next_wave_start: ${head}`,
          `torn_down: s1 ${firstWorktree}`,
          `torn_down: s2 ${secondWorktree}`,
          "torn_down: s1 oso/alpha/s1",
          "torn_down: s2 oso/alpha/s2",
          "",
        ].join("\n"),
      );
      assert.equal(git(fixture.main, "rev-parse", "HEAD^1"), firstTip);
      assert.equal(git(fixture.main, "log", "-1", "--format=%s"), "Merge branch 'oso/alpha/s2'");
      assert.deepEqual(listedWorktrees(fixture.main), [fixture.main]);
      assert.equal(waveBranches(fixture.main), "");
      assert.deepEqual(mergeConflictEvents(sandbox), []);
    });
  });

  test("a conflict stops with exit 2 naming its files and every slice touching them, and a resume after its resolution lands the rest", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(sandbox, {}, { s1: { "base.txt": "one\n" }, s2: { "base.txt": "two\n" }, s3: { "c.txt": "c\n" } });
      const firstTip = git(fixture.main, "rev-parse", branchOf("s1"));
      const [, ...worktrees] = listedWorktrees(fixture.main);
      const conflicted = integrate(sandbox, fixture);
      assert.equal(conflicted.exit, 2, conflicted.stderr);
      assert.equal(
        conflicted.stdout,
        ["status: conflict", "at: s2 oso/alpha/s2", `merged: s1 oso/alpha/s1 ${firstTip}`, "files: base.txt", "slices: s1", "slices: s2", ""].join("\n"),
      );
      assert.match(readFileSync(path.join(fixture.main, "base.txt"), "utf8"), /^<<<<<<< /m);
      assert.equal(listedWorktrees(fixture.main).length, 4);
      assert.deepEqual(
        mergeConflictEvents(sandbox).map(({ session, command }) => ({ session, command })),
        [{ session: SESSION, command: "oso/alpha/s2" }],
      );

      const mid = treeSnapshotOf(fixture.main);
      const midMerge = integrate(sandbox, fixture);
      assert.equal(midMerge.exit, 1);
      assert.equal(midMerge.stderr, `${REFUSED}a merge is in progress in the main checkout\n`);
      assert.equal(treeSnapshotOf(fixture.main), mid);

      writeFileSync(path.join(fixture.main, "base.txt"), "one\ntwo\n");
      git(fixture.main, "add", "base.txt");
      git(fixture.main, "commit", "-q", "--no-edit");
      const resumed = integrate(sandbox, fixture);
      assert.equal(resumed.exit, 0, resumed.stderr);
      const head = git(fixture.main, "rev-parse", "HEAD");
      assert.equal(
        resumed.stdout,
        [
          "status: done",
          `merged: s3 oso/alpha/s3 ${head}`,
          "already_in: s1 oso/alpha/s1",
          "already_in: s2 oso/alpha/s2",
          `next_wave_start: ${head}`,
          ...worktrees.map((worktree, index) => `torn_down: s${index + 1} ${worktree}`),
          "torn_down: s1 oso/alpha/s1",
          "torn_down: s2 oso/alpha/s2",
          "torn_down: s3 oso/alpha/s3",
          "",
        ].join("\n"),
      );
      assert.equal(mergeConflictEvents(sandbox).length, 1);
    });
  });

  test("a merge a pre-merge-commit hook rejects stops with exit 3, the merged part and git's message, and logs no conflict", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(sandbox, {}, { s1: { "a.txt": "a\n" }, s2: { "b.txt": "b\n" } });
      const firstTip = git(fixture.main, "rev-parse", branchOf("s1"));
      const hook = path.join(fixture.main, ".git", "hooks", "pre-merge-commit");
      writeFileSync(hook, "#!/bin/sh\necho rejected by the hook >&2\nexit 1\n");
      chmodSync(hook, 0o755);
      const failed = integrate(sandbox, fixture);
      assert.equal(failed.exit, 3, failed.stderr);
      assert.ok(failed.stdout.startsWith(`status: failed\nat: s2 oso/alpha/s2\nmerged: s1 oso/alpha/s1 ${firstTip}\n`), failed.stdout);
      assert.match(failed.stdout, /^git: rejected by the hook$/m);
      assert.equal(listedWorktrees(fixture.main).length, 3);
      assert.deepEqual(mergeConflictEvents(sandbox), []);
    });
  });

  test("a git read that fails after a merge landed stops with exit 3, the merged part and git's message, and tears nothing down", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(sandbox, {}, { s1: { "a.txt": "a\n" }, s2: { "b.txt": "b\n" } });
      const firstTip = git(fixture.main, "rev-parse", branchOf("s1"));
      const hook = path.join(fixture.main, ".git", "hooks", "post-merge");
      writeFileSync(hook, `#!/bin/sh\n[ -f b.txt ] && echo junk > "${path.join(fixture.main, ".git", "index")}"\nexit 0\n`);
      chmodSync(hook, 0o755);
      const failed = integrate(sandbox, fixture);
      assert.equal(failed.exit, 3, failed.stderr);
      assert.ok(failed.stdout.startsWith(`status: failed\nat: s2 oso/alpha/s2\nmerged: s1 oso/alpha/s1 ${firstTip}\ngit: `), failed.stdout);
      assert.equal(failed.stderr, "");
      assert.equal(listedWorktrees(fixture.main).length, 3);
      assert.deepEqual(mergeConflictEvents(sandbox), []);
    });
  });

  test("every precondition git or the wave record does not meet refuses with exit 1 and leaves the tree untouched", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(sandbox, {}, { s1: { "a.txt": "a\n" }, s2: { "b.txt": "b\n" } });
      const { main, start, branch } = fixture;
      const refusedWith = (reason: string, run: IntegrateRun = {}) => {
        const before = treeSnapshotOf(main);
        const refused = integrate(sandbox, fixture, run);
        assert.equal(refused.exit, 1, refused.stdout);
        assert.ok(refused.stderr.startsWith(REFUSED) && refused.stderr.includes(reason), refused.stderr);
        assert.equal(refused.stdout, "");
        assert.equal(treeSnapshotOf(main), before);
      };

      refusedWith("--generated, --regenerate and --check come together", { args: [CHANGE, "wave-1", "--generated", "gen"] });
      refusedWith("no wave-9 was started", { args: [CHANGE, "wave-9"] });
      refusedWith("wave-1 was started for change alpha, not beta", { args: ["beta", "wave-1"] });
      recordWave(fixture, "wave-2", ["s1"], { start: null });
      refusedWith("wave-2 records no start commit or branch", { args: [CHANGE, "wave-2"] });
      refusedWith("is not the main checkout", { cwd: worktreeOf(sandbox, "s1") });

      git(main, "checkout", "-q", "--detach");
      refusedWith("the main checkout's HEAD is detached");
      git(main, "checkout", "-q", "-b", "other");
      refusedWith(`the main checkout is on other, not ${branch}`);
      git(main, "checkout", "-q", branch);
      git(main, "branch", "-q", "-D", "other");

      recordWave(fixture, "wave-3", ["s1"], { start: git(main, "rev-parse", branchOf("s1")) });
      refusedWith("the main checkout's HEAD does not descend from the wave start", { args: [CHANGE, "wave-3"] });

      git(main, "branch", branchOf("empty"), start);
      recordWave(fixture, "wave-4", ["s1", "empty"]);
      refusedWith("oso/alpha/empty holds no commit past the wave start", { args: [CHANGE, "wave-4"] });
      git(main, "branch", "-q", "-D", branchOf("empty"));

      git(main, "branch", branchOf("stray"), git(main, "commit-tree", "HEAD^{tree}", "-m", "stray"));
      recordWave(fixture, "wave-5", ["stray"]);
      refusedWith("oso/alpha/stray does not descend from the wave start", { args: [CHANGE, "wave-5"] });
      git(main, "branch", "-q", "-D", branchOf("stray"));

      recordWave(fixture, "wave-6", ["s9"]);
      refusedWith("slice s9 has no branch oso/alpha/s9", { args: [CHANGE, "wave-6"] });

      git(main, "branch", branchOf("loose"), branchOf("s1"));
      recordWave(fixture, "wave-7", ["loose"]);
      refusedWith("0 worktrees hold oso/alpha/loose, and exactly one must", { args: [CHANGE, "wave-7"] });
      refusedWith("oso/alpha/loose is not merged and is not a slice of wave-1");
      git(main, "branch", "-q", "-D", branchOf("loose"));

      writeFileSync(path.join(worktreeOf(sandbox, "s1"), "untracked.txt"), "");
      refusedWith("the worktree of slice s1 has uncommitted changes");
      rmSync(path.join(worktreeOf(sandbox, "s1"), "untracked.txt"));

      writeFileSync(path.join(main, "untracked.txt"), "");
      refusedWith("the main checkout has uncommitted changes");
      rmSync(path.join(main, "untracked.txt"));

      assert.equal(integrate(sandbox, fixture).exit, 0);
    });
  });

  test("a wave start absent from the object database refuses with git's own message instead of a false descent claim", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(sandbox, {}, { s1: { "a.txt": "a\n" } });
      recordWave(fixture, "wave-8", ["s1"], { start: "0123456789abcdef0123456789abcdef01234567" });
      const before = treeSnapshotOf(fixture.main);
      const refused = integrate(sandbox, fixture, { args: [CHANGE, "wave-8"] });
      assert.equal(refused.exit, 1, refused.stdout);
      assert.ok(refused.stderr.startsWith(REFUSED), refused.stderr);
      assert.match(refused.stderr, /merge-base --is-ancestor 0123456789abcdef0123456789abcdef01234567 HEAD failed/);
      assert.doesNotMatch(refused.stderr, /does not descend/);
      assert.equal(refused.stdout, "");
      assert.equal(treeSnapshotOf(fixture.main), before);
    });
  });

  test("a worktree git refuses to remove is left standing with its branch and git's reason, never forced", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(sandbox, {}, { s1: { "a.txt": "a\n" } });
      const tip = git(fixture.main, "rev-parse", branchOf("s1"));
      const worktree = listedWorktrees(fixture.main)[1];
      git(fixture.main, "worktree", "lock", "--reason", "held", worktreeOf(sandbox, "s1"));
      const integrated = integrate(sandbox, fixture);
      assert.equal(integrated.exit, 0, integrated.stderr);
      const [status, merged, next, leftWorktree, leftBranch, ...rest] = integrated.stdout.split("\n");
      assert.deepEqual([status, merged, next, rest], ["status: done", `merged: s1 oso/alpha/s1 ${tip}`, `next_wave_start: ${tip}`, [""]]);
      assert.match(leftWorktree ?? "", new RegExp(`^left_standing: s1 ${worktree} .*locked`));
      assert.match(leftBranch ?? "", /^left_standing: s1 oso\/alpha\/s1 \S/);
      assert.equal(listedWorktrees(fixture.main).length, 2);
      assert.equal(waveBranches(fixture.main), "+ oso/alpha/s1");
    });
  });
});

const BUILD_SCRIPT = `import { appendFileSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
const sources = readdirSync("src").sort().map((name) => readFileSync("src/" + name, "utf8")).join("");
if (process.argv[2] === "--check") process.exit(readFileSync("gen/out.txt", "utf8") === sources ? 0 : 1);
writeFileSync("gen/out.txt", sources);
appendFileSync(process.env.BUILD_LOG, "ran\\n");
`;

const GENERATED_BASE: Files = { "src/a.txt": "a\n", "src/b.txt": "b\n", "gen/out.txt": "a\nb\n", "tools/build.mjs": BUILD_SCRIPT };

const REGENERATION = ["--generated", "gen", "--regenerate", "node tools/build.mjs", "--check", "node tools/build.mjs --check"];

const REGENERATE_SUBJECT = "chore(build): regenerate generated outputs after wave-1";

const GENERATED = ["gen"];

function buildLogOf(sandbox: StateSandbox): string {
  return path.join(sandbox.root, "build.log");
}

function buildRuns(sandbox: StateSandbox): number {
  if (!existsSync(buildLogOf(sandbox))) return 0;
  return readFileSync(buildLogOf(sandbox), "utf8").split("\n").filter((line) => line !== "").length;
}

function integrateRegenerating(sandbox: StateSandbox, fixture: WaveFixture, flags: readonly string[] = REGENERATION): SubjectRun {
  return integrate(sandbox, fixture, { args: [CHANGE, "wave-1", ...flags], env: { BUILD_LOG: buildLogOf(sandbox) } });
}

describe("oso-state integrate regenerates the declared generated files instead of merging them", () => {
  test("members conflicting only on a generated file land with exit 0 and one regenerate commit the check accepts", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(
        sandbox,
        GENERATED_BASE,
        { s1: { "src/a.txt": "a1\n", "gen/out.txt": "a1\nb\n" }, s2: { "src/b.txt": "b2\n", "gen/out.txt": "a\nb2\n" } },
        GENERATED,
      );
      const integrated = integrateRegenerating(sandbox, fixture);
      assert.equal(integrated.exit, 0, integrated.stdout + integrated.stderr);
      const head = git(fixture.main, "rev-parse", "HEAD");
      assert.match(integrated.stdout, new RegExp(`^merged: s2 oso/alpha/s2 ${git(fixture.main, "rev-parse", "HEAD^")}$`, "m"));
      assert.match(integrated.stdout, new RegExp(`^next_wave_start: ${head}$`, "m"));
      assert.equal(git(fixture.main, "log", "-1", "--format=%s"), REGENERATE_SUBJECT);
      assert.equal(git(fixture.main, "rev-list", "--parents", "-1", "HEAD^").split(" ").length, 3);
      assert.equal(readFileSync(path.join(fixture.main, "gen", "out.txt"), "utf8"), "a1\nb2\n");
      assert.equal(buildRuns(sandbox), 1);
      assert.equal(git(fixture.main, "status", "--porcelain"), "");
      assert.deepEqual(listedWorktrees(fixture.main), [fixture.main]);
    });
  });

  test("the same generated-only conflict without the flags stops with exit 2 as any conflict does", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(
        sandbox,
        GENERATED_BASE,
        { s1: { "src/a.txt": "a1\n", "gen/out.txt": "a1\nb\n" }, s2: { "src/b.txt": "b2\n", "gen/out.txt": "a\nb2\n" } },
        GENERATED,
      );
      const conflicted = integrate(sandbox, fixture);
      assert.equal(conflicted.exit, 2, conflicted.stderr);
      assert.match(conflicted.stdout, /^files: gen\/out\.txt\nslices: s1\nslices: s2\n$/m);
    });
  });

  test("a conflict on a generated and a source file stops with exit 2 and regenerates nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(
        sandbox,
        GENERATED_BASE,
        { s1: { "src/a.txt": "a1\n", "gen/out.txt": "a1\nb\n" }, s2: { "src/a.txt": "a2\n", "gen/out.txt": "a2\nb\n" } },
        GENERATED,
      );
      const conflicted = integrateRegenerating(sandbox, fixture);
      assert.equal(conflicted.exit, 2, conflicted.stderr);
      assert.match(conflicted.stdout, /^status: conflict\nat: s2 oso\/alpha\/s2\n/);
      assert.match(conflicted.stdout, /^files: gen\/out\.txt\nfiles: src\/a\.txt\n/m);
      assert.equal(buildRuns(sandbox), 0);
      assert.equal(mergeConflictEvents(sandbox).length, 1);
    });
  });

  test("a clean merge that leaves a generated file stale is fixed by the regenerate commit", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(sandbox, GENERATED_BASE, { s1: { "src/a.txt": "a1\n" }, s2: { "src/b.txt": "b2\n" } }, GENERATED);
      const integrated = integrateRegenerating(sandbox, fixture);
      assert.equal(integrated.exit, 0, integrated.stdout + integrated.stderr);
      assert.equal(git(fixture.main, "log", "-1", "--format=%s"), REGENERATE_SUBJECT);
      assert.equal(readFileSync(path.join(fixture.main, "gen", "out.txt"), "utf8"), "a1\nb2\n");
      assert.equal(buildRuns(sandbox), 1);
    });
  });

  test("a failing regenerate, a failing check and a regenerate touching an undeclared file each stop with exit 3 and tear nothing down", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(sandbox, GENERATED_BASE, { s1: { "src/a.txt": "a1\n" } }, GENERATED);
      const tip = git(fixture.main, "rev-parse", branchOf("s1"));

      const missing = integrateRegenerating(sandbox, fixture, ["--generated", "gen", "--regenerate", "node tools/missing.mjs", "--check", "node tools/build.mjs --check"]);
      assert.equal(missing.exit, 3, missing.stderr);
      assert.ok(missing.stdout.startsWith(`status: failed\nat: regenerate\nmerged: s1 oso/alpha/s1 ${tip}\nreason: node tools/missing.mjs exited `), missing.stdout);

      const unfixed = integrateRegenerating(sandbox, fixture, ["--generated", "gen", "--regenerate", "node --version", "--check", "node tools/build.mjs --check"]);
      assert.equal(unfixed.exit, 3, unfixed.stderr);
      assert.equal(unfixed.stdout, "status: failed\nat: check\nreason: node tools/build.mjs --check exited 1\n");

      recordWave(fixture, "wave-1", ["s1"], { generated: ["gen/other.txt"] });
      const undeclared = integrateRegenerating(sandbox, fixture, ["--generated", "gen/other.txt", "--regenerate", "node tools/build.mjs", "--check", "node tools/build.mjs --check"]);
      assert.equal(undeclared.exit, 3, undeclared.stderr);
      assert.equal(undeclared.stdout, "status: failed\nat: regenerate\nreason: gen/out.txt changed outside the declared generated files\n");
      assert.equal(git(fixture.main, "rev-parse", "HEAD"), tip);
      assert.equal(git(fixture.main, "status", "--porcelain"), " M gen/out.txt");

      assert.equal(listedWorktrees(fixture.main).length, 2);
      assert.equal(waveBranches(fixture.main), "+ oso/alpha/s1");
    });
  });

  test("a re-run after a failed regenerate discards the pending generated outputs and lands, while a pending source file still refuses", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(sandbox, GENERATED_BASE, { s1: { "src/a.txt": "a1\n" } }, GENERATED);
      const partialRegenerate = ["--generated", "gen", "--regenerate", "node tools/build.mjs && echo partial > gen/partial.txt && exit 7", "--check", "node tools/build.mjs --check"];
      const failed = integrateRegenerating(sandbox, fixture, partialRegenerate);
      assert.equal(failed.exit, 3, failed.stderr);
      assert.ok(failed.stdout.startsWith("status: failed\nat: regenerate\n"), failed.stdout);
      assert.equal(git(fixture.main, "status", "--porcelain", "--untracked-files=all"), " M gen/out.txt\n?? gen/partial.txt");

      writeFileSync(path.join(fixture.main, "src", "b.txt"), "b9\n");
      const before = treeSnapshotOf(fixture.main);
      const refused = integrateRegenerating(sandbox, fixture);
      assert.equal(refused.exit, 1, refused.stdout);
      assert.equal(refused.stderr, `${REFUSED}the main checkout has uncommitted changes\n`);
      assert.equal(treeSnapshotOf(fixture.main), before);
      writeFileSync(path.join(fixture.main, "src", "b.txt"), "b\n");

      const resumed = integrateRegenerating(sandbox, fixture);
      assert.equal(resumed.exit, 0, resumed.stdout + resumed.stderr);
      const head = git(fixture.main, "rev-parse", "HEAD");
      assert.ok(
        resumed.stdout.startsWith(
          ["status: done", "already_in: s1 oso/alpha/s1", "discarded: gen/out.txt", "discarded: gen/partial.txt", `next_wave_start: ${head}`, ""].join("\n"),
        ),
        resumed.stdout,
      );
      assert.equal(git(fixture.main, "log", "-1", "--format=%s"), REGENERATE_SUBJECT);
      assert.equal(readFileSync(path.join(fixture.main, "gen", "out.txt"), "utf8"), "a1\nb\n");
      assert.equal(existsSync(path.join(fixture.main, "gen", "partial.txt")), false);
      assert.equal(git(fixture.main, "status", "--porcelain", "--untracked-files=all"), "");
    });
  });

  test("--generated naming other outputs than the wave records refuses with exit 1 naming both sets, before any build", () => {
    withStateSandbox("workspace", (sandbox) => {
      const fixture = waveFixture(sandbox, GENERATED_BASE, { s1: { "src/a.txt": "a1\n" } }, GENERATED);
      const before = treeSnapshotOf(fixture.main);
      const narrowed = integrateRegenerating(sandbox, fixture, ["--generated", "gen/out.txt", ...REGENERATION.slice(2)]);
      assert.equal(narrowed.exit, 1, narrowed.stdout);
      assert.equal(narrowed.stderr, `${REFUSED}--generated gen/out.txt differs from the generated outputs wave-1 records: gen\n`);

      recordWave(fixture, "wave-1", ["s1"]);
      const undeclared = integrateRegenerating(sandbox, fixture);
      assert.equal(undeclared.exit, 1, undeclared.stdout);
      assert.equal(undeclared.stderr, `${REFUSED}--generated gen differs from the generated outputs wave-1 records: none\n`);
      assert.equal(buildRuns(sandbox), 0);
      assert.equal(treeSnapshotOf(fixture.main), before);
    });
  });
});

function integrateSeeded(sandbox: StateSandbox, main: string, flags: readonly string[] = []): SubjectRun {
  return sandbox.run(CLI_SUBJECT, ["--session", WAVE_SESSION, "integrate", WAVE_CHANGE, "wave-1", ...flags], { cwd: main, env: { BUILD_LOG: buildLogOf(sandbox) } });
}

describe("oso-state integrate closes a wave holding main members without merging them", () => {
  test("an all-main wave merges nothing and regenerates once, and a re-run with nothing left to rebuild commits nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      const members: readonly WaveMemberSeed[] = [
        { slice: "s1", place: "main", files: ["src/a.txt"] },
        { slice: "s2", place: "main", files: ["src/b.txt", "gen/out.txt"] },
      ];
      const { main } = seedWaveRepository(sandbox, { members, generated: GENERATED, committed: GENERATED_BASE });
      commitFiles(main, { "src/a.txt": "a1\n" }, "s1");
      commitFiles(main, { "src/b.txt": "b2\n" }, "s2");
      const integrated = integrateSeeded(sandbox, main, REGENERATION);
      assert.equal(integrated.exit, 0, integrated.stdout + integrated.stderr);
      const head = git(main, "rev-parse", "HEAD");
      assert.equal(integrated.stdout, `status: done\nnext_wave_start: ${head}\n`);
      assert.equal(git(main, "log", "-1", "--format=%s"), REGENERATE_SUBJECT);
      assert.equal(git(main, "rev-list", "--count", "--merges", "HEAD"), "0");
      assert.equal(readFileSync(path.join(main, "gen", "out.txt"), "utf8"), "a1\nb2\n");
      assert.equal(buildRuns(sandbox), 1);

      const rerun = integrateSeeded(sandbox, main, REGENERATION);
      assert.equal(rerun.exit, 0, rerun.stdout + rerun.stderr);
      assert.equal(rerun.stdout, `status: done\nnext_wave_start: ${head}\n`);
      assert.equal(git(main, "rev-parse", "HEAD"), head);
      assert.equal(buildRuns(sandbox), 2);
      assert.equal(git(main, "status", "--porcelain"), "");
    });
  });

  test("a mixed wave merges only its worktree member onto the main member's commit", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = seedWaveRepository(sandbox, { members: [{ slice: "s1", place: "main", files: ["a.txt"] }, { slice: "s2", place: "worktree" }] });
      const { main } = repository;
      commitFiles(main, { "a.txt": "a\n" }, "s1");
      commitFiles(repository.worktreeOf("s2"), { "b.txt": "b\n" }, "s2");
      const mainCommit = git(main, "rev-parse", "HEAD");
      const [, worktree] = listedWorktrees(main);
      const integrated = integrateSeeded(sandbox, main);
      assert.equal(integrated.exit, 0, integrated.stdout + integrated.stderr);
      const head = git(main, "rev-parse", "HEAD");
      assert.equal(
        integrated.stdout,
        ["status: done", `merged: s2 oso/alpha/s2 ${head}`, `next_wave_start: ${head}`, `torn_down: s2 ${worktree}`, "torn_down: s2 oso/alpha/s2", ""].join("\n"),
      );
      assert.equal(git(main, "log", "-1", "--format=%s"), "Merge branch 'oso/alpha/s2'");
      assert.equal(git(main, "rev-parse", "HEAD^1"), mainCommit);
      assert.deepEqual(listedWorktrees(main), [main]);
      assert.equal(waveBranches(main), "");
    });
  });

  test("a main member with no commit since the wave start or with its planned files pending refuses with exit 1 naming it", () => {
    withStateSandbox("workspace", (sandbox) => {
      const { main } = seedWaveRepository(sandbox, {
        members: [
          { slice: "s1", place: "main", files: ["a.txt"] },
          { slice: "s2", place: "main", files: ["b.txt"] },
        ],
      });
      const start = git(main, "rev-parse", "HEAD");
      const refusedWith = (reason: string) => {
        const before = treeSnapshotOf(main);
        const refused = integrateSeeded(sandbox, main);
        assert.equal(refused.exit, 1, refused.stdout);
        assert.equal(refused.stderr, `${REFUSED}${reason}\n`);
        assert.equal(treeSnapshotOf(main), before);
      };

      commitFiles(main, { "a.txt": "a\n" }, "s1");
      refusedWith(`blocked: main member s2 not committed: no commit since the wave start ${start} touches its planned files`);
      commitFiles(main, { "b.txt": "b\n" }, "s2");
      writeFileSync(path.join(main, "a.txt"), "a changed\n");
      refusedWith("blocked: main member s1 not committed: its planned files hold uncommitted changes: a.txt");
      writeFileSync(path.join(main, "a.txt"), "a\n");

      assert.equal(integrateSeeded(sandbox, main).exit, 0);
    });
  });
});
