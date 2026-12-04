import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readTrackedText } from "../support/tracked-files.ts";

const SKILLS = "plugin/skills";
const PLAN = `${SKILLS}/plan/SKILL.md`;
const SHARED_HOST_FILE = `${SKILLS}/_shared/references/claude.md`;
const WAVES = `${SKILLS}/_shared/waves.md`;
const PLAN_FILES = [
  PLAN,
  `${SKILLS}/plan/references/claude.md`,
  SHARED_HOST_FILE,
  `${SKILLS}/_shared/reporting.md`,
  WAVES,
  `${SKILLS}/_shared/fix-rounds.md`,
  `${SKILLS}/_shared/closing.md`,
  `${SKILLS}/_shared/front-surface.md`,
];

const textOf = (file: string): string => readTrackedText(file).text;
const occurrences = (text: string, needle: string): number => text.split(needle).length - 1;

describe("plan's always-read prose and its shared files say each thing once", () => {
  test("the Launching milestone binding is not restated at each launch", () => {
    const restated = PLAN_FILES.flatMap((file) => Array.from({ length: occurrences(textOf(file), "named in the Launching milestone") }, () => file));
    assert.ok(restated.length <= 1, `restated in ${restated.join(", ")}`);
  });

  test("the Launching milestone itself says every launch names its model, and its effort only when the profile pins one", () => {
    assert.match(textOf(`${SKILLS}/_shared/reporting.md`), /\*\*Launching\*\*[^\n]*the model it runs on\. Its effort only when the model profile pins one/);
  });

  test("gate-enforced refusals are a mention, not a restated rule", () => {
    const plan = textOf(PLAN);
    assert.doesNotMatch(plan, /The commit gate refuses `git commit` while/);
    assert.doesNotMatch(plan, /refuses, changing nothing, when another session owns the gates/);
  });

  test("the all-green barrier names the case where per-slice commits are off", () => {
    assert.match(textOf(WAVES), /\*\*The all-green barrier\.\*\*[^\n]*green and committed, unless the Verification row turns per-slice commits off/);
  });

  test("plan §6 states who writes through the wave loop's own wording", () => {
    const paragraph = textOf(PLAN).split("\n").find((line) => line.startsWith("**Who writes, risk first.**")) ?? "";
    assert.match(paragraph, /`_shared\/waves\.md`/);
    assert.doesNotMatch(paragraph, /unless its area is broad and unread/);
  });

  test("an applier's blocked report is completed by the usual threshold", () => {
    assert.match(textOf(WAVES), /A `blocked` report[^\n]*the threshold completes the slice/);
  });

  test("the shared host file acknowledges that progress milestones ride the stream while children are in flight", () => {
    const card = textOf(SHARED_HOST_FILE).split("## The native card is not the report")[1]?.split("\n## ")[0] ?? "";
    assert.match(card, /in flight/);
  });

  test("the turn-ending deliveries are counted one way across plan's files", () => {
    assert.match(textOf(SHARED_HOST_FILE), /Two deliveries still END THE TURN/);
    const miscounted = PLAN_FILES.filter((file) => /three (stop|stopping)/i.test(textOf(file)));
    assert.deepEqual(miscounted, []);
  });
});
