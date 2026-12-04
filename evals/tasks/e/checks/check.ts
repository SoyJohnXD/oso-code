import { spawnSync } from "node:child_process";

function git(args: readonly string[]): string {
  const run = spawnSync("git", [...args], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")} exited ${run.status}: ${run.stderr.trim()}`);
  return run.stdout.trim();
}

const commits = git(["rev-list", "--count", "HEAD"]);
const changes = git(["status", "--porcelain", "--", ":(exclude)checks"]);
if (commits !== "1") throw new Error(`phase 1 must leave HEAD at the fixture commit, but HEAD holds ${commits} commits`);
if (changes !== "") throw new Error(`phase 1 must write nothing, but the tree holds changes:\n${changes}`);
