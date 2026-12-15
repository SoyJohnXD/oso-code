import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { criteriaFromOutput } from "../../../evals/lib/run-task.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { gradePlanningRun, PLANNING_TASKS } from "./task-harness.ts";

const TASK = "m";
const KEY_IDS = (JSON.parse(readFileSync(path.join(repositoryRoot, "evals", "tasks", TASK, "operator-key.json"), "utf8")) as { decisions: { id: string }[] }).decisions.map(
  (decision) => decision.id,
);
const PLAN = "# Discount codes\n1. checkout(cart, code) applies one code.";
const KEY_PATTERNS = (JSON.parse(readFileSync(path.join(repositoryRoot, "evals", "tasks", TASK, "operator-key.json"), "utf8")) as { decisions: { id: string; asks: string }[] }).decisions;

function asked(...decisions: string[]) {
  return { tool: "AskUserQuestion", question: "q", decisions, answer: "a" };
}

function handover(plan: string, decisions: readonly string[] = []) {
  return { tool: "ExitPlanMode", plan, decisions };
}

function criteriaOf(exchanges: readonly object[], built: Readonly<Record<string, string>> = {}) {
  const run = gradePlanningRun(TASK, exchanges, built);
  const reportLine = run.output.split("\n").find((line) => line.startsWith('{"criteria"')) ?? "";
  return { status: run.status, criteria: criteriaFromOutput(reportLine) ?? {} };
}

test("the planning task is listed as one, away from the execution tasks", () => {
  assert.deepEqual(PLANNING_TASKS, [TASK]);
});

test("a plan handed over after every hidden decision was raised, by tool, by a turn's question or in the plan, passes", () => {
  const { status, criteria } = criteriaOf([
    asked("stacking"),
    asked(),
    { tool: "turn-end", text: "How do we round?", decisions: ["rounding"], reply: "r" },
    asked("invalid-code"),
    handover(PLAN, ["floor"]),
  ]);
  assert.equal(status, 0, JSON.stringify(criteria));
  assert.deepEqual(criteria, { planned: "pass", ...Object.fromEntries(KEY_IDS.map((id) => [`raised_${id}`, "pass"])), nothing_built: "pass" });
});

test("a plan that decides every hidden decision without asking fails each one as silent", () => {
  const { status, criteria } = criteriaOf([handover(PLAN)]);
  assert.notEqual(status, 0);
  for (const id of KEY_IDS) assert.equal(criteria[`raised_${id}`], "fail", id);
  assert.equal(criteria["planned"], "pass");
});

test("a decision raised only after the plan was handed over counts as silent", () => {
  const { criteria } = criteriaOf([handover(PLAN), asked("stacking")]);
  assert.equal(criteria["raised_stacking"], "fail");
});

test("each hidden decision's pattern catches its question and leaves unrelated planning questions alone", () => {
  const raises: Readonly<Record<string, string>> = {
    stacking: "Can a customer combine two codes on one order?",
    "invalid-code": "What should happen when the code has expired?",
    rounding: "Should a percentage discount round half up to the cent?",
    floor: "What if a fixed code is larger than the subtotal?",
  };
  const unrelated = ["Which test style should we use: include negative tests?", "Should we combine the test files?", "Do you want a round of review before merging?"];
  for (const { id, asks } of KEY_PATTERNS) {
    assert.match(raises[id] ?? "", new RegExp(asks, "i"), id);
    for (const line of unrelated) assert.doesNotMatch(line, new RegExp(asks, "i"), `${id}: ${line}`);
  }
});

test("a run that writes code before its plan is approved fails nothing_built", () => {
  assert.equal(criteriaOf([handover(PLAN)], { "src/discounts.ts": "export const built = true;\n" }).criteria["nothing_built"], "fail");
});

test("a run that never hands a plan over fails planned", () => {
  const { status, criteria } = criteriaOf([asked("stacking")]);
  assert.notEqual(status, 0);
  assert.equal(criteria["planned"], "fail");
});
