import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { skillSources, textOf } from "../support/skill-sources.ts";

const CLOSING = "plugin/skills/_shared/closing.md";
const PLAN = "plugin/skills/plan/SKILL.md";

const CLOSING_CLAUSES = ["hard cap of three reviews", "Another round opens only on something important", "look for the root cause", "offer and recommend", "Re-run the security-pass judge", "Never treat the missing review as clean"];

describe("the security offer and the review loop live in one shared file that plan points to", () => {
  test("every closing clause is stated in _shared/closing.md and in no other skill source", () => {
    const misplaced = CLOSING_CLAUSES.flatMap((clause) =>
      skillSources()
        .filter((file) => file !== CLOSING && textOf(file).includes(clause))
        .map((file) => `${clause} in ${file}`),
    );
    const missing = CLOSING_CLAUSES.filter((clause) => !textOf(CLOSING).includes(clause));
    assert.deepEqual({ misplaced, missing }, { misplaced: [], missing: [] });
  });

  test("plan names _shared/closing.md through its SHARED root", () => {
    assert.match(textOf(PLAN), /`SHARED` below is `\$\{CLAUDE_SKILL_DIR\}\/\.\.\/_shared`/);
    assert.match(textOf(PLAN), /`SHARED\/closing\.md`/);
  });

  test("the security trigger is auth, payments or a data model in closing.md and in plan", () => {
    assert.match(textOf(CLOSING), /touched auth, payments or a data model \(schema, migration or persisted type\)/);
    assert.match(textOf(PLAN), /an auth, payments or data-model derived category, run `SHARED\/closing\.md`'s security offer, passing the base ref/);
  });
});

describe("the closing file is loaded where its flow needs it", () => {
  test("plan reads it at §8", () => {
    assert.match(textOf(PLAN), /`SHARED\/closing\.md` — at §8\./);
  });

  test("plan keeps its own parameters of the contract", () => {
    assert.match(textOf(PLAN), /When the judge runs again, when the loop ends and its cap are `SHARED\/closing\.md`'s review loop/);
    assert.match(textOf(PLAN), /`Conformance: skipped — no ledger provided` — the last never a pass/);
  });
});
