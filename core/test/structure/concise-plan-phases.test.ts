import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readTrackedText } from "../support/tracked-files.ts";

const PLAN = "plugin/skills/plan/SKILL.md";
const QUICK = "plugin/skills/quick/SKILL.md";
const DEBUG = "plugin/skills/debug/SKILL.md";

const textOf = (file: string): string => readTrackedText(file).text;

describe("the flows present their phases to the operator in plain, short form", () => {
  test("the surface map reaches the screen as a plain summary and keeps its evidence in the record", () => {
    const plan = textOf(PLAN);
    assert.match(plan, /as a plain summary: what the change touches, grouped by area, a few lines each/);
    assert.match(plan, /The evidence — paths, lines, explorer output — stays in the map and the ledger/);
    assert.match(plan, /a file reaches the screen only when a question rests on a fact in it/);
  });

  test("judge findings reach the operator grouped in every flow", () => {
    assert.match(textOf(PLAN), /`Doubt Pass: findings` reach the operator grouped as `_shared\/reporting\.md` states/);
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
