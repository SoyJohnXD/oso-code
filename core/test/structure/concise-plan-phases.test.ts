import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { textOf } from "../support/skill-sources.ts";

const PLAN = "plugin/skills/plan/SKILL.md";
const QUICK = "plugin/skills/quick/SKILL.md";
const DEBUG = "plugin/skills/debug/SKILL.md";

describe("the flows present their phases to the operator in plain, short form", () => {
  test("the impact reaches the screen as a plain summary and keeps its evidence in the ledger", () => {
    const plan = textOf(PLAN);
    assert.match(plan, /Present the impact as a turn-ending summary with no approval gate, grouped by project and area, a few lines each/);
    assert.match(plan, /Paths, lines, search commands and explorer output stay in the ledger; one reaches the screen only when a question rests on it, and the rest on request/);
  });

  test("judge findings reach the operator grouped in every flow", () => {
    assert.match(textOf(PLAN), /`Doubt Pass: findings` reach the operator grouped as `SHARED\/reporting\.md` states/);
    for (const file of [QUICK, DEBUG]) {
      assert.match(textOf(file), /present the findings it could not resolve to the operator grouped as `_shared\/reporting\.md` states/, file);
    }
  });

  test("the recap names the agreed decisions, never the ledger", () => {
    const plan = textOf(PLAN);
    assert.match(plan, /\*\*Decisiones acordadas que lo moldean\*\*/);
    assert.doesNotMatch(plan, /Decisiones del ledger/);
  });

  test("the debug diagnosis reaches the operator as a short summary", () => {
    assert.match(textOf(DEBUG), /The diagnosis reaches the operator as a short summary: the cause and the fix in plain words, and the test that will prove it/);
  });
});
