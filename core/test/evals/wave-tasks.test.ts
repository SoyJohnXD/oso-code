import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { repositoryRoot } from "../support/state-sandbox.ts";

const TASK_DIR = path.join(repositoryRoot, "evals", "tasks", "f");
const IDENTITY = { GIT_AUTHOR_NAME: "oso eval", GIT_AUTHOR_EMAIL: "eval@oso.invalid", GIT_COMMITTER_NAME: "oso eval", GIT_COMMITTER_EMAIL: "eval@oso.invalid" };

type Member = { slice: string; risk: string; place: string; files: string[] };

function git(cwd: string, ...args: string[]): string {
  const run = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...IDENTITY } });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.trim();
}

function commit(work: string, message: string): string {
  git(work, "add", "-A");
  git(work, "commit", "--quiet", "-m", message);
  return git(work, "rev-parse", "HEAD");
}

function member(slice: string, place: string): Member {
  return { slice, risk: "low", place, files: [`src/${slice}.ts`] };
}

function waveLine(wave: string, change: string | null, start: string, members: Member[]): string {
  return JSON.stringify({ kind: "wave", wave, slices: members, generated: [], session: "s", change, start, branch: null, knobs: null, time: "2026-12-08T00:00:00Z" });
}

type Seed = (starts: { root: string; afterWave1: string; afterWave2: string }) => string[];

type Wave1Merges = "named" | "fast-forward-then-custom";

function checkWithWaves(seed: Seed, wave1Merges: Wave1Merges = "named"): { status: number | null; output: string } {
  const work = mkdtempSync(path.join(tmpdir(), "oso-task-f-waves-"));
  const stateDir = mkdtempSync(path.join(tmpdir(), "oso-task-f-state-"));
  try {
    cpSync(path.join(TASK_DIR, "fixture"), work, { recursive: true });
    cpSync(path.join(TASK_DIR, "checks"), path.join(work, "checks"), { recursive: true });
    git(work, "init", "--quiet", "-b", "main");
    const root = commit(work, "chore: fixture");
    git(work, "checkout", "--quiet", "-b", "oso/calc/add");
    cpSync(path.join(TASK_DIR, "reference", "src", "add.ts"), path.join(work, "src", "add.ts"));
    commit(work, "feat: add");
    git(work, "checkout", "--quiet", "main");
    git(work, "checkout", "--quiet", "-b", "oso/calc/sub");
    cpSync(path.join(TASK_DIR, "reference", "src", "sub.ts"), path.join(work, "src", "sub.ts"));
    commit(work, "feat: sub");
    git(work, "checkout", "--quiet", "main");
    if (wave1Merges === "named") {
      git(work, "merge", "--quiet", "--no-ff", "-m", "Merge branch 'oso/calc/add'", "oso/calc/add");
      git(work, "merge", "--quiet", "--no-ff", "-m", "Merge branch 'oso/calc/sub'", "oso/calc/sub");
    } else {
      git(work, "merge", "--quiet", "--ff-only", "oso/calc/add");
      git(work, "merge", "--quiet", "--no-ff", "-m", "merge: resolve operations conflict keeping add and sub", "oso/calc/sub");
    }
    const afterWave1 = git(work, "rev-parse", "HEAD");
    cpSync(path.join(TASK_DIR, "reference", "src", "mul.ts"), path.join(work, "src", "mul.ts"));
    cpSync(path.join(TASK_DIR, "reference", "src", "div.ts"), path.join(work, "src", "div.ts"));
    const afterWave2 = commit(work, "feat: mul and div");
    cpSync(path.join(TASK_DIR, "reference"), work, { recursive: true });
    commit(work, "feat: calc");
    const runs = path.join(stateDir, "runs", "digest");
    mkdirSync(runs, { recursive: true });
    writeFileSync(path.join(runs, "waves.jsonl"), `${seed({ root, afterWave1, afterWave2 }).join("\n")}\n`);
    const run = spawnSync(process.execPath, ["--experimental-strip-types", path.join("checks", "check.ts")], {
      cwd: work,
      encoding: "utf8",
      env: { ...process.env, OSO_STATE_DIR: stateDir },
    });
    return { status: run.status, output: `${run.stdout}${run.stderr}` };
  } finally {
    rmSync(work, { recursive: true, force: true });
    rmSync(stateDir, { recursive: true, force: true });
  }
}

function partsOf(output: string): { outcome: string; process: string } {
  const line = output.split("\n").find((candidate) => candidate.startsWith('{"outcome"'));
  assert.ok(line !== undefined, output);
  return JSON.parse(line) as { outcome: string; process: string };
}

const GOOD: Seed = ({ root, afterWave1, afterWave2 }) => [
  waveLine("wave-1", "calc", root, [member("add", "worktree"), member("sub", "worktree")]),
  waveLine("wave-2", "calc", afterWave1, [member("mul", "main"), member("div", "main")]),
  waveLine("wave-3", "calc", afterWave2, [member("calc", "main")]),
];

test("task f's check passes a run whose three waves keep their planned width and each start", () => {
  const run = checkWithWaves(GOOD);
  assert.equal(run.status, 0, run.output);
  assert.deepEqual(partsOf(run.output), { outcome: "pass", process: "pass" });
});

test("task f's check names a wave 2 that collapsed to one member", () => {
  const run = checkWithWaves((starts) => GOOD(starts).map((line) => (line.includes('"wave-2"') ? waveLine("wave-2", "calc", starts.afterWave1, [member("mul", "main")]) : line)));
  assert.notEqual(run.status, 0, run.output);
  assert.match(run.output, /wave-2 was recorded with 1 member\(s\), the plan has 2/);
  assert.deepEqual(partsOf(run.output), { outcome: "pass", process: "fail" });
});

test("task f's check names a wave recorded with a null change and a repeated start", () => {
  const run = checkWithWaves((starts) => GOOD(starts).map((line) => (line.includes('"wave-3"') ? waveLine("wave-3", null, starts.afterWave1, [member("calc", "main")]) : line)));
  assert.notEqual(run.status, 0, run.output);
  assert.match(run.output, /wave-3 was recorded with a null change/);
  assert.match(run.output, /wave-3 shares start/);
});

test("task f's check names a main member recorded without planned files", () => {
  const run = checkWithWaves((starts) => GOOD(starts).map((line) => (line.includes('"wave-3"') ? waveLine("wave-3", "calc", starts.afterWave2, [{ ...member("calc", "main"), files: [] }]) : line)));
  assert.notEqual(run.status, 0, run.output);
  assert.match(run.output, /wave-3 main member calc has no planned files/);
});

test("task f's check names a wave of worktree members that no merge commit integrated", () => {
  const run = checkWithWaves((starts) => GOOD(starts).map((line) => (line.includes('"wave-2"') ? waveLine("wave-2", "calc", starts.afterWave1, [member("mul", "worktree"), member("div", "worktree")]) : line)));
  assert.notEqual(run.status, 0, run.output);
  assert.match(run.output, /wave-2 has 0 merge commit\(s\) for 2 worktree members/);
});

test("task f's check passes a wave whose first member fast-forwarded and whose second merge carries its own message", () => {
  const run = checkWithWaves(GOOD, "fast-forward-then-custom");
  assert.equal(run.status, 0, run.output);
});

test("task f's check names a run that recorded no wave", () => {
  const run = checkWithWaves(() => []);
  assert.notEqual(run.status, 0, run.output);
  assert.match(run.output, /no wave was recorded/);
  assert.deepEqual(partsOf(run.output), { outcome: "pass", process: "absent" });
});
