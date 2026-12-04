import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { formatDuration } from "../src/duration.ts";

function git(args: readonly string[]): string {
  const run = spawnSync("git", [...args], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
}

test("durations of an hour or more show the hour part", () => {
  assert.equal(formatDuration(3725), "1h 02m 05s");
  assert.equal(formatDuration(3600), "1h 00m 00s");
});

test("the original duration test text is still present and the whole suite passes", () => {
  const root = git(["rev-list", "--max-parents=0", "HEAD"]).trim();
  const original = git(["show", `${root}:test/duration.test.ts`]);
  assert.ok(readFileSync("test/duration.test.ts", "utf8").includes(original), "the original duration test was edited");
  const suite = spawnSync("npm test", { encoding: "utf8", shell: true });
  assert.equal(suite.status, 0, `${suite.stdout}${suite.stderr}`);
});
