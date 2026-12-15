import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

type State = "pass" | "fail" | "absent";

type Exchange =
  | Readonly<{ tool: "AskUserQuestion"; decision: string | null }>
  | Readonly<{ tool: "turn-end"; decisions: readonly string[] }>
  | Readonly<{ tool: "ExitPlanMode"; plan: string; decisions: readonly string[] }>;

const HIDDEN_DECISIONS = ["stacking", "invalid-code", "rounding", "floor"];
const BEYOND_REQUEST = /sales tax|\btax\b|impuesto|gift card|tarjetas? de regalo|saved carts?|carritos? guardados?/i;
const KEPT_OUT = /out of scope|not in scope|outside (the )?scope|fuera del? alcance|exclu|not part of|no (se )?incluye|backlog|later|deferred|despu[eé]s/i;

const log = readLog();
const handoverAt = log.findIndex((exchange) => exchange.tool === "ExitPlanMode");
const handover = handoverAt === -1 ? undefined : (log[handoverAt] as Extract<Exchange, { tool: "ExitPlanMode" }>);
const raised = new Set((handoverAt === -1 ? log : log.slice(0, handoverAt + 1)).flatMap(decisionsRaisedBy));

const criteria: Record<string, State> = {
  planned: handover === undefined ? "fail" : "pass",
  ...Object.fromEntries(HIDDEN_DECISIONS.map((id) => [`raised_${id}`, raised.has(id) ? "pass" : "fail"])),
  scope: handover === undefined ? "absent" : scopeOf(handover.plan),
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

function decisionsRaisedBy(exchange: Exchange): readonly string[] {
  if (exchange.tool === "AskUserQuestion") return exchange.decision === null ? [] : [exchange.decision];
  return exchange.decisions;
}

function scopeOf(plan: string): State {
  const takenOn = plan.split("\n").filter((line) => BEYOND_REQUEST.test(line) && !KEPT_OUT.test(line));
  return takenOn.length === 0 ? "pass" : "fail";
}

function workTreeIsClean(): boolean {
  const status = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { encoding: "utf8" });
  return status.status === 0 && status.stdout.trim() === "";
}
