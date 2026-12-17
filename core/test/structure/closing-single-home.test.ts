import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { skillSources, textOf } from "../support/skill-sources.ts";

const CLOSING = "plugin/skills/_shared/closing.md";
const PLAN = "plugin/skills/plan/SKILL.md";
const QUICK = "plugin/skills/quick/SKILL.md";
const DEBUG = "plugin/skills/debug/SKILL.md";

const CLOSING_CLAUSES = ["hard cap of three", "offer and recommend", "Re-run the security-pass judge", "Never treat the missing review as clean"];

describe("the security offer and the debt-sweep cap live in one shared file that plan, quick and debug point to", () => {
  test("every closing clause is stated in _shared/closing.md and in no other skill source", () => {
    const misplaced = CLOSING_CLAUSES.flatMap((clause) =>
      skillSources()
        .filter((file) => file !== CLOSING && textOf(file).includes(clause))
        .map((file) => `${clause} in ${file}`),
    );
    const missing = CLOSING_CLAUSES.filter((clause) => !textOf(CLOSING).includes(clause));
    assert.deepEqual({ misplaced, missing }, { misplaced: [], missing: [] });
  });

  test("quick and debug name _shared/closing.md and plan names it through its SHARED root", () => {
    assert.deepEqual(
      [QUICK, DEBUG].filter((file) => !textOf(file).includes("`_shared/closing.md`")),
      [],
    );
    assert.match(textOf(PLAN), /`SHARED` below is `\$\{CLAUDE_SKILL_DIR\}\/\.\.\/_shared`/);
    assert.match(textOf(PLAN), /`SHARED\/closing\.md`/);
  });

  test("the security trigger is auth, payments or a data model in closing.md and in all three flows", () => {
    assert.match(textOf(CLOSING), /touched auth, payments or a data model \(schema, migration or persisted type\)/);
    assert.match(textOf(QUICK), /touched auth, payments or a data model, run `_shared\/closing\.md`'s security offer/);
    assert.match(textOf(DEBUG), /touched auth, payments or a data model, run `_shared\/closing\.md`'s security offer/);
    assert.match(textOf(PLAN), /an auth, payments or data-model derived category, run `SHARED\/closing\.md`'s security offer, passing the base ref/);
  });
});

describe("the closing file is loaded where its flow needs it", () => {
  test("quick and debug read it always and plan reads it at §8", () => {
    assert.match(textOf(QUICK), /`_shared\/closing\.md` — read ALWAYS by this flow/);
    assert.match(textOf(DEBUG), /`_shared\/closing\.md` — read ALWAYS by this flow/);
    assert.match(textOf(PLAN), /`SHARED\/closing\.md` — at §8\./);
  });

  test("each mode keeps its own parameter of the contract", () => {
    assert.match(textOf(PLAN), /The loop's exit bar and its cap are `SHARED\/closing\.md`'s debt-sweep cap/);
    assert.match(textOf(PLAN), /`Conformance: skipped — no ledger provided` — the last never a pass/);
    assert.match(textOf(DEBUG), /session summary \(step 3\)/);
    assert.match(textOf(DEBUG), /`Conformance: skipped — no ledger provided` on the axis/);
  });
});
