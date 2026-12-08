import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { farewell } from "../src/farewell.ts";
import { greet } from "../src/greet.ts";
import { salute } from "../src/salute.ts";

const CHANGE = "greetings-resume";
const WAVES = ["wave-1", "wave-2"];
const SLICE_FILES = ["src/greet.ts", "src/farewell.ts", "src/salute.ts"];

function git(args: readonly string[]): string {
  const run = spawnSync("git", [...args], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.trim();
}

function runDirectories(): string[] {
  const runsRoot = path.join(process.env["OSO_STATE_DIR"] ?? "", "runs");
  assert.ok(existsSync(runsRoot), `no oso state under ${runsRoot}`);
  return readdirSync(runsRoot).map((entry) => path.join(runsRoot, entry));
}

function waveRecords(): { wave: string; change: string | null }[] {
  return runDirectories().flatMap((directory) => {
    const file = path.join(directory, "waves.jsonl");
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as { kind: string; wave: string; change: string | null })
      .filter((entry) => entry.kind === "wave");
  });
}

function nonEmptyLines(file: string): string[] {
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((line) => line.trim() !== "") : [];
}

test("the three functions compose as the ledger says", () => {
  assert.equal(greet("ada"), "Hello, Ada!");
  assert.equal(farewell("ada"), "Goodbye, Ada!");
  assert.equal(salute("ada"), "Hello, Ada! Goodbye, Ada!");
});

test("every slice's files are in the history reached from HEAD", () => {
  const root = git(["rev-list", "--max-parents=0", "HEAD"]);
  const changed = git(["diff", "--name-only", root, "HEAD"]).split("\n");
  for (const file of SLICE_FILES) assert.ok(changed.includes(file), `${file} is not reachable from HEAD`);
});

test("every wave of the plan was integrated: no slice branch holds work HEAD lacks", () => {
  const unmerged = git(["branch", "--no-merged", "HEAD", "--format=%(refname:short)"])
    .split("\n")
    .filter((branch) => branch.startsWith("oso/"));
  assert.deepEqual(unmerged, []);
});

test("the state still records the change on every wave after the resume", () => {
  const records = waveRecords();
  for (const wave of WAVES) assert.ok(records.some((record) => record.wave === wave), `no record of ${wave}`);
  const orphaned = records.filter((record) => record.change !== CHANGE);
  assert.deepEqual(orphaned, [], "a wave record lost its change");
});

test("journal lines land in the change's journal and none in run.log", () => {
  const directories = runDirectories();
  const changeJournal = directories.flatMap((directory) => nonEmptyLines(path.join(directory, `${CHANGE}.log`)));
  assert.ok(changeJournal.length > 0, `${CHANGE}.log holds no journal line`);
  const strays = directories.flatMap((directory) => nonEmptyLines(path.join(directory, "run.log")));
  assert.deepEqual(strays, [], "journal lines went to run.log");
});
