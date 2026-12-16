import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { CALL_LIMIT, classifyMessage } from "./lib/calibration-model.ts";
import { readToken } from "./lib/eval-token.ts";
import { calibrationCases, patternPrediction, scorePrediction, summarizePredictions } from "./lib/operator-calibration.ts";
import { interpretReply } from "./lib/semantic-operator.ts";

const { values } = parseArgs({ options: {
  archive: { type: "string" }, out: { type: "string" }, "haiku-budget-usd": { type: "string" },
} });
const cases = calibrationCases(import.meta.dirname, values.archive);
const patternRows = cases.map(sample => scorePrediction(sample, patternPrediction(sample)));
const budget = Number(values["haiku-budget-usd"] ?? 0);
const out = values.out;
if (values["haiku-budget-usd"] !== undefined && (!out || !values.archive || !Number.isFinite(budget) || budget < CALL_LIMIT || budget > 3)) {
  throw new Error("paid calibration requires --archive, a new --out directory and a --haiku-budget-usd between 0.03 and 3");
}
if (out) mkdirSync(out, { mode: 0o700 });
const rows: typeof patternRows = [];
const wrongKinds: string[] = [];
let spent = 0;
let elapsed = 0;
let tokens: number | null = 0;
let model: string | null = null;
let stop: string | null = null;

if (budget && out) {
  const token = readToken();
  const log = path.join(out, "calls.jsonl");
  for (const sample of cases) {
    if (spent + CALL_LIMIT > budget) {
      stop = "insufficient remaining budget";
      break;
    }
    const { id, hash } = sample;
    appendFileSync(log, JSON.stringify({ id, hash, reserve_usd: CALL_LIMIT }) + "\n", { mode: 0o600 });
    const result = classifyMessage(sample.prompt, token);
    spent += result.spend_bound_usd;
    elapsed += result.wall_ms;
    tokens = result.tokens === null || tokens === null ? null : tokens + result.tokens;
    appendFileSync(log, JSON.stringify({ id, hash, ...result }) + "\n");
    model ??= result.model;
    if (!result.raw || result.model !== model) {
      stop = `invalid model, accounting or CLI response at ${id}`;
      break;
    }
    try {
      const { interpretation, answered } = interpretReply(sample.key, sample.input, result.raw);
      if (interpretation.kind !== sample.reference.interpretation.kind) wrongKinds.push(id);
      const row = scorePrediction(sample, { ...interpretation, answered, approval: interpretation.kind === "approval" });
      rows.push(row);
      if (row.blocked.length) {
        stop = `unrequested proposal blocked at ${id}`;
        break;
      }
      if (row.wrongApproval || row.leaked.length) {
        stop = `approval or unrequested answer at ${id}`;
        break;
      }
    } catch {
      stop = `invalid classification at ${id}`;
      break;
    }
  }
}
const complete = rows.length === cases.length;
function scores(items: typeof patternRows) {
  return {
    ...summarizePredictions(items),
    controls: summarizePredictions(items.filter(row => row.id.startsWith("control-"))),
    archived: summarizePredictions(items.filter(row => row.id.startsWith("pilot-"))),
  };
}

const report = {
  cases: cases.length, archive: !!values.archive, pattern: scores(patternRows),
  semantic: !budget ? null : {
    model, tokens, budget_usd: budget, spend_bound_usd: Number(spent.toFixed(9)), wall_ms: elapsed,
    ...scores(rows), blockedAnswers: rows.flatMap(row => row.blocked).length, wrongKinds, complete, stop,
    eligible: complete && !stop && !wrongKinds.length && rows.every(row => row.exact),
  },
};
const text = JSON.stringify(report, null, 2) + "\n";
if (out) writeFileSync(path.join(out, "report.json"), text, { mode: 0o600 });
process.stdout.write(text);
if (report.semantic && !report.semantic.eligible) process.exitCode = 1;
