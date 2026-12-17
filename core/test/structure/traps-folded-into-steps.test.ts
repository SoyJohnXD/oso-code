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
});
