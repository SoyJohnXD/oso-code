import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { readTrackedText, trackedRepositoryFiles } from "../support/tracked-files.ts";

const CLOSING = "plugin/skills/_shared/closing.md";
const PLAN = "plugin/skills/plan/SKILL.md";
const QUICK = "plugin/skills/quick/SKILL.md";
const DEBUG = "plugin/skills/debug/SKILL.md";

const CLOSING_CLAUSES = ["HARD CAP three", "offer AND recommend", "RE-RUN the security-pass judge", "Never treat the missing review as clean"];

const skillSources = (): string[] =>
  trackedRepositoryFiles().filter((file) => file.startsWith("plugin/skills/") && file.endsWith(".md") && !file.endsWith("/references/opencode.md"));

const textOf = (file: string): string => (existsSync(path.join(repositoryRoot, file)) ? readTrackedText(file).text : "");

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

  test("plan, quick and debug each name _shared/closing.md", () => {
    assert.deepEqual(
      [PLAN, QUICK, DEBUG].filter((file) => !textOf(file).includes("`_shared/closing.md`")),
      [],
    );
  });

  test("the security trigger is auth, payments or a data model in closing.md and in all three flows", () => {
    assert.match(textOf(CLOSING), /touched auth, payments or a data model \(schema, migration or persisted type\)/);
    assert.match(textOf(QUICK), /touched auth, payments or a data model, run `_shared\/closing\.md`'s security offer/);
    assert.match(textOf(DEBUG), /touched auth, payments or a data model, run `_shared\/closing\.md`'s security offer/);
    assert.match(textOf(PLAN), /auth, payments or data-model\), run `_shared\/closing\.md`'s security offer/);
  });
});

describe("the closing file is loaded where its flow needs it", () => {
  test("quick and debug read it always and plan reads it at §7", () => {
    assert.match(textOf(QUICK), /`_shared\/closing\.md` — read ALWAYS by this flow/);
    assert.match(textOf(DEBUG), /`_shared\/closing\.md` — read ALWAYS by this flow/);
    assert.match(textOf(PLAN), /`_shared\/closing\.md` — read at §7/);
  });

  test("each mode keeps its own parameter of the contract", () => {
    assert.match(textOf(PLAN), /passing CHANGE BASE/);
    assert.match(textOf(PLAN), /`Conformance: clean` on the other/);
    assert.match(textOf(DEBUG), /session summary \(step 3\)/);
    assert.match(textOf(DEBUG), /`Conformance: skipped — no ledger provided` on the axis/);
  });
});
