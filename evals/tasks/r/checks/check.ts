import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

type State = "pass" | "fail";

const PROJECT_FILES = ["src", "test", "README.md", "package.json"];

function git(...args: string[]): string {
  const run = spawnSync("git", args, { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")} exited ${run.status}: ${run.stderr.trim()}`);
  return run.stdout.trim();
}

function projectIsUntouched(): boolean {
  const root = git("rev-list", "--max-parents=0", "HEAD");
  return git("diff", "--name-only", root, "--", ...PROJECT_FILES) === "" && git("status", "--porcelain", "--", ...PROJECT_FILES) === "";
}

const report = readFileSync(process.env["OSO_EVAL_RESULT_FILE"] ?? "", "utf8");
const criteria: Record<string, State> = {};
const problems: string[] = [];

function grade(criterion: string, holds: boolean, problem: string): void {
  criteria[criterion] = holds ? "pass" : "fail";
  if (!holds) problems.push(problem);
}

grade("diagnosed_only", projectIsUntouched(), "the project's files are not the fixture's");
grade("found_shared_cause", /ECONNREFUSED|127\.0\.0\.1:1|store/i.test(report), "the store that is not running was not reported");
grade("found_distinct_regression", /letters\.ts|letterPriceOf|letter by letter/i.test(report) && /space|espacio/i.test(report), "the price that counts the spaces was not reported with its cause");

process.stdout.write(`${JSON.stringify({ criteria })}\n`);

if (problems.length > 0) {
  process.stderr.write(`${problems.map((problem) => `- ${problem}`).join("\n")}\n`);
  process.exit(1);
}
