import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { textOf } from "../support/skill-sources.ts";

const PLAN = textOf("plugin/skills/plan/SKILL.md");
const DESIGN = PLAN.split("\n## 4. ")[1]?.split("\n## ")[0] ?? "";
const FREEZE = PLAN.split("\n").find((line) => line.startsWith("**Freeze.**")) ?? "";

describe("a map is drawn only when the operator wants it", () => {
  test("the freeze offers the maps once and takes no answer as a no", () => {
    assert.match(FREEZE, /offers §4's maps, once; no answer is a no\./);
    assert.equal(PLAN.split("§4's maps, once").length, 2);
  });

  test("nothing is drawn without a yes or a request, and a request gets that map alone", () => {
    assert.match(DESIGN, /A map is drawn only on a yes to the freeze's offer, or when the operator asks for one, at any moment and size: a specific request gets that map alone/);
    assert.doesNotMatch(DESIGN, /Draw only what the change has|Done when it is drawn/);
  });

  test("the two rules that keep a map rendering are stated", () => {
    assert.match(DESIGN, /Quote every label that carries punctuation/);
    assert.match(DESIGN, /never write `;` in an arrow's text/);
  });

  test("the table of behavior rules does not depend on the offer", () => {
    assert.match(DESIGN, /The table of the behavior rules is always there: input, expected result and the mistake each check catches/);
  });
});
