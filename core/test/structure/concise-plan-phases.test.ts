import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { textOf } from "../support/skill-sources.ts";

const PLAN = "plugin/skills/plan/SKILL.md";

describe("the flows present their phases to the operator in plain, short form", () => {
  test("the impact reaches the screen as a plain summary and keeps its evidence in the ledger", () => {
    const plan = textOf(PLAN);
    assert.match(plan, /Present the impact as a turn-ending summary with no approval gate, grouped by project and area, a few lines each/);
    assert.match(plan, /Paths, lines, search commands and explorer output stay in the ledger; one reaches the screen only when a question rests on it, and the rest on request/);
  });

  test("judge findings reach the operator grouped", () => {
    assert.match(textOf(PLAN), /`Doubt Pass: findings` reach the operator grouped as `SHARED\/reporting\.md` states/);
  });

  test("the recap names the agreed decisions, never the ledger", () => {
    const plan = textOf(PLAN);
    assert.match(plan, /\*\*Decisiones acordadas que lo moldean\*\*/);
    assert.doesNotMatch(plan, /Decisiones del ledger/);
  });

});
