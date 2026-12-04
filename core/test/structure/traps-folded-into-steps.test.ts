import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readTrackedText, trackedRepositoryFiles } from "../support/tracked-files.ts";

const skillFlows = (): string[] =>
  trackedRepositoryFiles().filter((file) => /^plugin\/skills\/[^/]+\/SKILL\.md$/.test(file));

describe("the rationalization tables are folded into the steps they guard", () => {
  test("no skill flow holds a Trap and Reality table", () => {
    const holders = skillFlows().filter((file) => /\|\s*Trap\s*\|\s*Reality\s*\|/.test(readTrackedText(file).text));
    assert.deepEqual(holders, []);
  });

  test("debug has no Traps heading and no unsourced failure rate", () => {
    const { text } = readTrackedText("plugin/skills/debug/SKILL.md");
    assert.doesNotMatch(text, /^## Traps/m);
    assert.doesNotMatch(text, /a third of the time/);
  });

  test("quick's no-inline-comments bullet names both rubric exceptions", () => {
    const { text } = readTrackedText("plugin/skills/quick/SKILL.md");
    const bullet = text.split("\n").find((line) => line.includes("**No inline comments**")) ?? "";
    assert.match(bullet, /standard public-API doc form/);
    assert.match(bullet, /builder-inserted annotation in a registered generated output/);
  });
});
