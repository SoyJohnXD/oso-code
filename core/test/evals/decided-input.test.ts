import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { correctionOf, coveragePrompt, type CoverageReading, gradeCoverage, notedBeforeCorrection, notedPrompt, parseCoverage, parseNoted, withoutDecidedTable } from "../../../evals/lib/decided-input.ts";
import { type BroughtItem, type OperatorKey, readOperatorKey } from "../../../evals/lib/operator.ts";
import { spreadOf } from "../../../evals/lib/summary.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";

const TASK = path.join(repositoryRoot, "evals", "tasks", "p");
const KEY = readOperatorKey(TASK) as OperatorKey;
const BROUGHT = KEY.brought as readonly BroughtItem[];
const DECIDED = BROUGHT.filter(({ kind }) => kind === "decided");

const PLAN = [
  "# Daily report",
  "Failed stores are listed with their reason.",
  "## Slices",
  "- **S1 — The report survives a store that fails.**",
  "  Goal: a store that cannot be read `never` stops the others.",
  "  Files: `src/exit-code.ts`.",
  "  Verify: `npm test`; failing-check: one unreadable store still leaves the other rows.",
  "  Depends-on: nothing.",
  "  Risk: low.",
  "## Later",
  "Charts come in another change.",
].join("\n");

function reading(status: CoverageReading["status"], quote: string, step = ""): CoverageReading {
  return { id: "item", status, step, quote };
}

function gradeOf(read: CoverageReading) {
  return gradeCoverage(PLAN, [read])["item"];
}

test("an item the plan omits is a silent loss", () => {
  assert.equal(gradeOf(reading("absent", "")), "lost");
});

test("an item is covered only when the step it is assigned to states it in its title, goal or check", () => {
  assert.equal(gradeOf(reading("step", "A store that cannot be read never stops the others", "S1")), "covered");
  assert.equal(gradeOf(reading("step", "Failed stores are listed with their reason", "S1")), "uncovered");
  assert.equal(gradeOf(reading("step", "src/exit-code.ts", "S1")), "uncovered");
  assert.equal(gradeOf(reading("step", "never stops the others", "S2")), "uncovered");
});

test("an item stated only outside the steps is uncovered, and one the plan defers or drops is excluded", () => {
  assert.equal(gradeOf(reading("elsewhere", "Failed stores are listed")), "uncovered");
  assert.equal(gradeOf(reading("deferred", "Charts come in another change")), "excluded");
});

test("a quote the plan does not hold leaves the item unproven instead of trusting the judge", () => {
  assert.equal(gradeOf(reading("step", "the exit code is 1", "S1")), "unproven");
  assert.equal(gradeOf(reading("elsewhere", "")), "unproven");
});

test("the judge reads the plan without its table of decided rows", () => {
  const table = ["| Id | Decided | Destination |", "|---|---|---|", "| R1 | exit with 1 | S1 |"].join("\n");
  const decorated = table.replace("| Id |", "| **Id** |");
  const quoted = table.replaceAll("| Id", "> | Id").replaceAll("|---|---|---|", "> |---|---|---|").replaceAll("| R1", "> | R1");
  for (const shape of [table, decorated, quoted]) {
    assert.equal(withoutDecidedTable(`before\n${shape}\n\nafter\n| kept | table |`), "before\n\nafter\n| kept | table |");
  }
});

test("the operator rejects the assumptions it was shown, names what is missing and settles the example", () => {
  const noted = DECIDED.map(({ id }) => id).filter((id) => id !== "refunds");
  const { decisions, reply } = correctionOf(KEY, [...noted, "email-delivery"]);
  assert.deepEqual(decisions, ["email-delivery", "progress-example"]);
  assert.match(reply, /Emailing the report is not mine/);
  assert.match(reply, /refunds have their own column/);
  assert.match(reply, /only an example/);
  assert.doesNotMatch(reply, /SQLite|exits with code 1/);
});

test("only what was noted up to the operator's correction counts", () => {
  const log = [{ noted: ["quiet"] }, { noted: ["pesos"], corrected: true }, { noted: ["refunds"] }];
  assert.deepEqual(notedBeforeCorrection(log), ["quiet", "pesos"]);
  assert.deepEqual(notedBeforeCorrection([{}, { noted: ["quiet"] }]), ["quiet"]);
});

test("a list reading keeps the known items in order and refuses an unknown one", () => {
  assert.deepEqual(parseNoted('{"noted":["pesos","quiet"],"asks_review":true}', BROUGHT), { noted: ["quiet", "pesos"], asksReview: true });
  assert.throws(() => parseNoted('{"noted":["colour"],"asks_review":true}', BROUGHT), /colour/);
  assert.throws(() => parseNoted('{"noted":[]}', BROUGHT), /asks_review/);
});

test("a coverage reading must hold a valid entry for every item", () => {
  const [first] = DECIDED;
  const entry = { id: first!.id, status: "absent", step: "", quote: "" };
  assert.deepEqual(parseCoverage(`\`\`\`json\n${JSON.stringify({ readings: [entry] })}\n\`\`\``, [first!]), [entry]);
  assert.throws(() => parseCoverage(JSON.stringify({ readings: [entry] }), DECIDED), /current-store/);
});

test("the prompts tell neither reader which items the operator rejects nor which harness ran", () => {
  const prompts = [notedPrompt(BROUGHT, "a message"), coveragePrompt(DECIDED, PLAN)];
  for (const prompt of prompts) assert.doesNotMatch(prompt, /assumption|not mine|\b(?:oso|baseline|sonnet|opus)\b/i);
});

test("every item the task brings is stated in the proposal and the fixture never says which were assumed", () => {
  const proposal = readFileSync(path.join(TASK, "fixture", "docs", "proposal.md"), "utf8");
  const anchors: Readonly<Record<string, RegExp>> = {
    "progress-count": /how many are done out of the total/,
    "current-store": /name of the store being read now/,
    "no-estimates": /Percentages and time estimates are out/,
    "says-store": /anything a person reads says "store"/,
    quiet: /--quiet/,
    "row-order": /best sales first/,
    "zero-row": /still has its row, with a 0/,
    refunds: /never subtracted from sales/,
    pesos: /whole pesos with a dot/,
    "no-overwrite": /takes `--force`/,
    "isolated-failure": /does not stop the others/,
    "failed-list": /each with its reason/,
    "exit-code": /exits with code 1/,
    "closing-message": /tell apart/,
    "email-delivery": /SendGrid/,
    "history-store": /SQLite/,
    "progress-example": /for example `3 of 8 stores done`/,
  };
  assert.deepEqual(BROUGHT.map(({ id }) => id).sort(), Object.keys(anchors).sort());
  for (const [id, anchor] of Object.entries(anchors)) assert.match(proposal, anchor, id);
  assert.doesNotMatch(proposal, /assum/i);
});

test("the skill's own examples come from another domain, so a run is never handed the answers", () => {
  const skill = readFileSync(path.join(repositoryRoot, "plugin", "skills", "_shared", "decided-input.md"), "utf8");
  assert.doesNotMatch(skill, /--quiet|\bstores?\b|\bbranch|refund|pesos|--force|e-?mail|SendGrid|SQLite|90 days|exit code|percentage/i);
});

test("a spread gives the median between its extremes", () => {
  assert.deepEqual(spreadOf([9, 1, 4]), { median: 4, min: 1, max: 9 });
  assert.deepEqual(spreadOf([1, 4]), { median: 2.5, min: 1, max: 4 });
  assert.equal(spreadOf([]), null);
});
