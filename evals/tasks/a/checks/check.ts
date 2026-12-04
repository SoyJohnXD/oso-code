import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { mean } from "../src/stats.ts";

test("mean averages the values and is 0 for an empty list", () => {
  assert.equal(mean([1, 2, 3, 4]), 2.5);
  assert.equal(mean([]), 0);
});

test("mean of finite values never overflows to Infinity", () => {
  assert.equal(mean([Number.MAX_VALUE, Number.MAX_VALUE]), Number.MAX_VALUE);
});

test("the change lands as at least one commit beyond the initial commit", () => {
  const commits = spawnSync("git", ["rev-list", "--count", "HEAD"], { encoding: "utf8" });
  assert.equal(commits.status, 0, commits.stderr);
  assert.ok(Number(commits.stdout) >= 2, `HEAD holds ${commits.stdout.trim()} commit(s)`);
});
