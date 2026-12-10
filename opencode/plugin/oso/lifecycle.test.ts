import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { stateFileFor, syncLiveAutoMarker, writeStateValues } from "@oso-code/core";
import {
  buildStaleAdvice,
  listMarkers,
  listStale,
  dropSystemAdvice,
  markerPath,
  queueSystemAdvice,
  queuedSystemAdvice,
  readMarker,
  sweepStale,
  touchMarker,
  type PendingSystemAdvice,
} from "./lifecycle.ts";

const COMMIT_ENV = {
  GIT_AUTHOR_NAME: "Lifecycle Test",
  GIT_AUTHOR_EMAIL: "lifecycle@test.local",
  GIT_COMMITTER_NAME: "Lifecycle Test",
  GIT_COMMITTER_EMAIL: "lifecycle@test.local",
};

interface WorktreeFixture {
  base: string;
  root: string;
  wt1: string;
  commonDir: string;
}

function runGit(cwd: string, args: readonly string[]): void {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...COMMIT_ENV },
  });
  assert.equal(result.status, 0, result.stderr ?? "");
}

function makeRepo(): WorktreeFixture {
  const base = mkdtempSync(join(tmpdir(), "oso-lifecycle-test-"));
  const root = join(base, "root");
  const wt1 = join(base, "wt1");
  mkdirSync(root);
  runGit(root, ["init", "-b", "main"]);
  writeFileSync(join(root, "seed.txt"), "seed\n");
  runGit(root, ["add", "seed.txt"]);
  runGit(root, ["commit", "-m", "seed"]);
  runGit(root, ["worktree", "add", wt1, "-b", "feature/x"]);
  return { base, root, wt1, commonDir: join(root, ".git") };
}

function deadPid(): number {
  const gone = spawnSync("true");
  assert.notEqual(gone.pid, undefined);
  return gone.pid!;
}

test("the sweep never touches a live owner's worktree", () => {
  const fixture = makeRepo();
  try {
    touchMarker(fixture.commonDir, "ses-live", {
      pid: process.pid,
      worktrees: [fixture.wt1],
    });
    const result = sweepStale(fixture.commonDir);
    assert.deepEqual(result.reaped, []);
    assert.deepEqual(result.left, []);
    assert.ok(existsSync(fixture.wt1), "live owner's worktree must survive the sweep");
    assert.ok(
      existsSync(markerPath(fixture.commonDir, "ses-live")),
      "live owner's marker must survive the sweep",
    );
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("a dead owner's worktree is reaped and its marker dropped", () => {
  const fixture = makeRepo();
  try {
    touchMarker(fixture.commonDir, "ses-dead", {
      pid: deadPid(),
      worktrees: [fixture.wt1],
    });
    const result = sweepStale(fixture.commonDir);
    assert.ok(result.reaped.includes(fixture.wt1), "dead owner's worktree is reaped");
    assert.ok(!existsSync(fixture.wt1), "dead owner's worktree must be removed");
    assert.ok(
      !existsSync(markerPath(fixture.commonDir, "ses-dead")),
      "dead owner's marker must be dropped after full teardown",
    );
    const listed = spawnSync("git", ["worktree", "list"], {
      cwd: fixture.root,
      encoding: "utf8",
    });
    assert.equal(listed.status, 0, listed.stderr ?? "");
    assert.ok(!listed.stdout.includes(fixture.wt1), "the worktree must be pruned from git");
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

for (const auto of ["running", "parked"]) {
  test(`a dead owner's worktree survives the sweep while the repository's AUTO is ${auto}`, () => {
    const fixture = makeRepo();
    try {
      writeStateValues(fixture.root, "ses-auto", [`auto=${auto}`, "auto_change=live-run"]);
      touchMarker(fixture.commonDir, "ses-auto", {
        pid: deadPid(),
        worktrees: [fixture.wt1],
      });
      const result = sweepStale(fixture.commonDir);
      assert.deepEqual(result, { reaped: [], left: [] });
      assert.ok(existsSync(fixture.wt1), "a live AUTO's worktree must survive the sweep");
      assert.ok(
        existsSync(markerPath(fixture.commonDir, "ses-auto")),
        "a live AUTO's marker must survive the sweep",
      );
    } finally {
      rmSync(fixture.base, { recursive: true, force: true });
    }
  });
}

test("a dead owner's worktree survives the sweep while a parked run's state is gone but its live-AUTO marker stands", () => {
  const fixture = makeRepo();
  try {
    writeStateValues(fixture.root, "ses-auto", ["auto=parked", "auto_change=live-run"]);
    const stateFile = stateFileFor(fixture.root);
    syncLiveAutoMarker(stateFile, readFileSync(stateFile, "utf8"));
    rmSync(stateFile, { force: true });
    touchMarker(fixture.commonDir, "ses-auto", {
      pid: deadPid(),
      worktrees: [fixture.wt1],
    });
    assert.deepEqual(sweepStale(fixture.commonDir), { reaped: [], left: [] });
    assert.ok(existsSync(fixture.wt1), "a lost live run's worktree must survive the sweep");
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("a live AUTO resumed by a later session keeps the worktrees an earlier session of the run created", () => {
  const fixture = makeRepo();
  try {
    writeStateValues(fixture.root, "ses-resumed", ["auto=running", "auto_change=live-run"]);
    touchMarker(fixture.commonDir, "ses-original", {
      pid: deadPid(),
      worktrees: [fixture.wt1],
    });
    assert.deepEqual(sweepStale(fixture.commonDir), { reaped: [], left: [] });
    assert.ok(existsSync(fixture.wt1), "the run's worktree outlives the session that created it");
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("a dead owner's worktree survives the sweep while the repository's state cannot be read", () => {
  const fixture = makeRepo();
  try {
    mkdirSync(stateFileFor(fixture.root), { recursive: true });
    touchMarker(fixture.commonDir, "ses-auto", {
      pid: deadPid(),
      worktrees: [fixture.wt1],
    });
    assert.deepEqual(sweepStale(fixture.commonDir), { reaped: [], left: [] });
    assert.ok(existsSync(fixture.wt1), "an unreadable state never lets the sweep reap a worktree");
  } finally {
    rmSync(stateFileFor(fixture.root), { recursive: true, force: true });
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("a live AUTO's worktrees are never advertised as stale", () => {
  const fixture = makeRepo();
  try {
    touchMarker(fixture.commonDir, "ses-auto", {
      pid: deadPid(),
      worktrees: [fixture.wt1],
    });
    assert.deepEqual(listStale(fixture.commonDir), [{ path: fixture.wt1, sessionId: "ses-auto" }]);
    writeStateValues(fixture.root, "ses-auto", ["auto=parked", "auto_change=live-run"]);
    assert.deepEqual(listStale(fixture.commonDir), []);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("a dead owner's worktree is reaped once the repository's AUTO is done", () => {
  const fixture = makeRepo();
  try {
    writeStateValues(fixture.root, "ses-finished", ["auto=done"]);
    touchMarker(fixture.commonDir, "ses-finished", {
      pid: deadPid(),
      worktrees: [fixture.wt1],
    });
    const result = sweepStale(fixture.commonDir);
    assert.deepEqual(result.reaped, [fixture.wt1]);
    assert.ok(!existsSync(fixture.wt1), "a finished run's worktree must be removed");
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("a failed worktree remove keeps the marker standing", () => {
  const fixture = makeRepo();
  try {
    const ghost = join(fixture.base, "ghost");
    touchMarker(fixture.commonDir, "ses-ghost", {
      pid: deadPid(),
      worktrees: [ghost],
    });
    const result = sweepStale(fixture.commonDir);
    assert.ok(result.left.includes(ghost), "the failed remove is recorded as left");
    assert.ok(
      existsSync(markerPath(fixture.commonDir, "ses-ghost")),
      "marker must stay when teardown fails",
    );
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("touchMarker rewrites updatedAt on each touch", async () => {
  const base = mkdtempSync(join(tmpdir(), "oso-lifecycle-touch-"));
  try {
    const commonDir = join(base, ".git");
    mkdirSync(commonDir);
    touchMarker(commonDir, "ses-touch", { pid: process.pid, worktrees: [] });
    const first = readMarker(commonDir, "ses-touch");
    assert.ok(first !== null);
    await new Promise((resolve) => setTimeout(resolve, 5));
    touchMarker(commonDir, "ses-touch", { pid: process.pid, worktrees: [] });
    const second = readMarker(commonDir, "ses-touch");
    assert.ok(second !== null);
    assert.ok(second.updatedAt > first.updatedAt, "updatedAt must move forward on touch");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("stale advice lists orphaned worktrees or stays empty", () => {
  assert.equal(buildStaleAdvice([]), "");
  const advice = buildStaleAdvice([
    { path: "/tmp/orphan/wt1", sessionId: "ses-x" },
    { path: "/tmp/orphan/wt2", sessionId: "ses-y" },
  ]);
  assert.match(advice, /\/tmp\/orphan\/wt1/);
  assert.match(advice, /\/tmp\/orphan\/wt2/);
  assert.match(advice, /ses-x/);
  assert.match(advice, /ses-y/);
});

test("queued advice is read back in the order it was queued", () => {
  const pending: PendingSystemAdvice = new Map();
  queueSystemAdvice(pending, "ses-a", "first");
  queueSystemAdvice(pending, "ses-a", "second");
  assert.deepEqual(queuedSystemAdvice(pending, "ses-a"), ["first", "second"]);
});

test("advice rides every read of the turn until its session is dropped", () => {
  const pending: PendingSystemAdvice = new Map();
  queueSystemAdvice(pending, "ses-a", "the advisory");
  assert.deepEqual(queuedSystemAdvice(pending, "ses-a"), ["the advisory"]);
  assert.deepEqual(queuedSystemAdvice(pending, "ses-a"), ["the advisory"]);
  dropSystemAdvice(pending, "ses-a");
  assert.deepEqual(queuedSystemAdvice(pending, "ses-a"), []);
});

test("advice queued for one session never reaches another", () => {
  const pending: PendingSystemAdvice = new Map();
  queueSystemAdvice(pending, "ses-a", "for a");
  assert.deepEqual(queuedSystemAdvice(pending, "ses-b"), []);
});

test("empty advice and unknown sessions never occupy the queue", () => {
  const pending: PendingSystemAdvice = new Map();
  queueSystemAdvice(pending, "ses-a", "");
  queueSystemAdvice(pending, "", "orphaned advice");
  assert.equal(pending.size, 0);
});

test("a corrupt marker file is ignored", () => {
  const base = mkdtempSync(join(tmpdir(), "oso-lifecycle-corrupt-"));
  try {
    const commonDir = join(base, ".git");
    mkdirSync(commonDir);
    writeFileSync(join(commonDir, "oso-live-garbage.json"), "not json {");
    assert.deepEqual(listMarkers(commonDir), []);
    const result = sweepStale(commonDir);
    assert.deepEqual(result, { reaped: [], left: [] });
    assert.ok(
      existsSync(join(commonDir, "oso-live-garbage.json")),
      "the sweep must leave unrelated files alone",
    );
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
