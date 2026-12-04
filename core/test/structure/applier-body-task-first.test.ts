import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readTrackedText } from "../support/tracked-files.ts";

const APPLIER_BODY = "core/src/prose/agents/oso-applier/body.md";
const FENCE = "```";

function sections(text: string): { heading: string; body: string }[] {
  return text
    .split(/^(?=## )/m)
    .filter((part) => part.startsWith("## "))
    .map((part) => ({ heading: part.split("\n", 1)[0] ?? "", body: part }));
}

describe("the applier body puts the task first and states one reason for blocked", () => {
  const { text } = readTrackedText(APPLIER_BODY);

  test("the assignment section appears before the report template", () => {
    const assignment = text.indexOf("\n## The assignment");
    const firstFence = text.indexOf(FENCE);
    const finish = text.indexOf("\n## When you finish");
    assert.ok(assignment >= 0, "the body has no `## The assignment` heading");
    assert.ok(assignment < firstFence, "the assignment must precede the first fenced template");
    assert.ok(assignment < finish, "the assignment must precede `## When you finish`");
  });

  test("the body does not claim the rubric is short", () => {
    assert.doesNotMatch(text, /it is short/i);
  });

  test("exactly one section defines when to return status: blocked and the others point to it", () => {
    const parts = sections(text);
    const definers = parts.filter((part) => part.body.includes("status: blocked"));
    assert.equal(definers.length, 1, `sections defining status: blocked: ${definers.map((p) => p.heading).join(" | ")}`);
    const definer = definers[0];
    assert.ok(definer, "no section defines status: blocked");
    assert.match(definer.heading, /blocked/i);
    const pointers = parts.filter((part) => part !== definer && /\bblocked\b/i.test(part.body));
    for (const part of pointers) {
      assert.ok(part.body.includes(definer.heading.replace(/^## /, "")), `${part.heading} mentions blocked without pointing to "${definer.heading}"`);
    }
  });
});
