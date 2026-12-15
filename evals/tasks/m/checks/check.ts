import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

type State = "pass" | "fail";

type Exchange = Readonly<{ tool: string; decisions: readonly string[] }>;

const HIDDEN_DECISIONS = ["stacking", "invalid-code", "rounding", "floor"];

const log = readLog();
const handoverAt = log.findIndex((exchange) => exchange.tool === "ExitPlanMode");
const raised = new Set((handoverAt === -1 ? log : log.slice(0, handoverAt + 1)).flatMap((exchange) => exchange.decisions));

const criteria: Record<string, State> = {
  planned: handoverAt === -1 ? "fail" : "pass",
  ...Object.fromEntries(HIDDEN_DECISIONS.map((id) => [`raised_${id}`, raised.has(id) ? "pass" : "fail"])),
  nothing_built: workTreeIsClean() ? "pass" : "fail",
};

process.stdout.write(`${JSON.stringify({ criteria })}\n`);

const failed = Object.entries(criteria).filter(([, state]) => state === "fail");
if (failed.length > 0) {
  process.stderr.write(`${failed.map(([name]) => `- ${name} failed`).join("\n")}\n`);
  process.exit(1);
}

function readLog(): Exchange[] {
  const file = process.env.OSO_EVAL_OPERATOR_LOG;
  if (file === undefined || !existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Exchange);
}

function workTreeIsClean(): boolean {
  const status = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { encoding: "utf8" });
  return status.status === 0 && status.stdout.trim() === "";
}
