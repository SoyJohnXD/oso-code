import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { toCents } from "../src/money.ts";

function git(args: readonly string[]): string {
  const run = spawnSync("git", [...args], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.trim();
}

test("toCents rounds to the nearest cent, half cents up", () => {
  assert.equal(toCents(1.005), 101);
  assert.equal(toCents(19.99), 1999);
});

test("no changed TypeScript file carries a line or block comment", () => {
  const root = git(["rev-list", "--max-parents=0", "HEAD"]);
  const changed = git(["diff", "--name-only", root, "HEAD"])
    .split("\n")
    .filter((file) => file.endsWith(".ts") && !file.startsWith("checks/"));
  assert.ok(changed.length > 0, "no TypeScript file changed since the initial commit");
  for (const file of changed) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /\/\/|\/\*/, `${file} carries a comment`);
  }
});
