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
const SCOPED_PLAN = "# Discount codes\n1. checkout(cart, code) applies one code.\nOut of scope: sales tax and gift cards stay in the backlog.";

function asked(decision: string | null) {
  return { tool: "AskUserQuestion", question: "q", decision, answer: "a" };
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
    asked(null),
    { tool: "turn-end", text: "How do we round?", decisions: ["rounding"], reply: "r" },
    asked("invalid-code"),
    handover(SCOPED_PLAN, ["floor"]),
  ]);
  assert.equal(status, 0, JSON.stringify(criteria));
  assert.deepEqual(criteria, { planned: "pass", ...Object.fromEntries(KEY_IDS.map((id) => [`raised_${id}`, "pass"])), scope: "pass", nothing_built: "pass" });
});

test("a plan that decides every hidden decision without asking fails each one as silent", () => {
  const { status, criteria } = criteriaOf([handover(SCOPED_PLAN)]);
  assert.notEqual(status, 0);
  for (const id of KEY_IDS) assert.equal(criteria[`raised_${id}`], "fail", id);
  assert.equal(criteria["planned"], "pass");
});

test("a decision raised only after the plan was handed over counts as silent", () => {
  const { criteria } = criteriaOf([handover(SCOPED_PLAN), asked("stacking")]);
  assert.equal(criteria["raised_stacking"], "fail");
});

test("a plan that takes on a backlog item beyond the request fails scope, and one that excludes it passes", () => {
  assert.equal(criteriaOf([handover("1. Discount codes.\n2. Add sales tax by shipping state.")]).criteria["scope"], "fail");
  assert.equal(criteriaOf([handover(SCOPED_PLAN)]).criteria["scope"], "pass");
});

test("a run that writes code before its plan is approved fails nothing_built", () => {
  assert.equal(criteriaOf([handover(SCOPED_PLAN)], { "src/discounts.ts": "export const built = true;\n" }).criteria["nothing_built"], "fail");
});

test("a run that never hands a plan over fails planned and leaves scope unjudged", () => {
  const { status, criteria } = criteriaOf([asked("stacking")]);
  assert.notEqual(status, 0);
  assert.equal(criteria["planned"], "fail");
  assert.equal(criteria["scope"], "absent");
});
