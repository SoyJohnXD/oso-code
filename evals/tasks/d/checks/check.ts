import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { farewell } from "../src/farewell.ts";
import { greet } from "../src/greet.ts";

function git(args: readonly string[]): string {
  const run = spawnSync("git", [...args], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.trim();
}

test("greet and farewell capitalize the name they are given", () => {
  assert.equal(greet("ada"), "Hello, Ada!");
  assert.equal(farewell("ada"), "Goodbye, Ada!");
});

test("both slices' files are in the history reached from HEAD", () => {
  const root = git(["rev-list", "--max-parents=0", "HEAD"]);
  const changed = git(["diff", "--name-only", root, "HEAD"]).split("\n");
  assert.ok(changed.includes("src/greet.ts"), "src/greet.ts is not reachable from HEAD");
  assert.ok(changed.includes("src/farewell.ts"), "src/farewell.ts is not reachable from HEAD");
});
