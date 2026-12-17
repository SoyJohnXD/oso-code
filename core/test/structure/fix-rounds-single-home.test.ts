import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { skillSources, textOf } from "../support/skill-sources.ts";

const FIX_ROUNDS = "plugin/skills/_shared/fix-rounds.md";
const DEBUG = "plugin/skills/debug/SKILL.md";
const PLAN = "plugin/skills/plan/SKILL.md";
const VERIFIER_BODY = "core/src/prose/agents/oso-verifier/body.md";

const FIX_LOOP_CLAUSES = ["one tier up", "fresh delta verifier", "`oso-state mark empty-result`", "dated `Operator ruling` amendment", "fifth fix launch", "Two consecutive `blocked` reports"];

describe("the fix loop lives in one shared file that debug reads", () => {
  test("every fix-loop clause is stated in _shared/fix-rounds.md and in no other skill source", () => {
    const misplaced = FIX_LOOP_CLAUSES.flatMap((clause) =>
      skillSources()
        .filter((file) => file !== FIX_ROUNDS && textOf(file).includes(clause))
        .map((file) => `${clause} in ${file}`),
    );
    const missing = FIX_LOOP_CLAUSES.filter((clause) => !textOf(FIX_ROUNDS).includes(clause));
    assert.deepEqual({ misplaced, missing }, { misplaced: [], missing: [] });
  });

  test("debug names _shared/fix-rounds.md and plan, which fixes its own slices, does not", () => {
    assert.match(textOf(DEBUG), /`_shared\/fix-rounds\.md`/);
    assert.doesNotMatch(textOf(PLAN), /fix-rounds\.md/);
    assert.match(textOf(FIX_ROUNDS), /The loop DEBUG runs when a verifier fails its `fix` slice/);
  });

  test("debug no longer restricts re-verification to a fresh verifier", () => {
    assert.doesNotMatch(textOf(DEBUG), /every re-verification is a FRESH verifier/);
  });

  test("a marker writes against the armed slice", () => {
    assert.match(textOf(FIX_ROUNDS), /`oso-state mark <diagnosed\|escalated\|empty-result>` writes against the armed slice/);
    assert.doesNotMatch(textOf(FIX_ROUNDS), /wave/i);
  });

  test("the residual accepts only nit findings and the verifier tags every finding with its tier", () => {
    assert.match(textOf(FIX_ROUNDS), /A residual is only a remainder of `nit` findings, never a `blocker` or `structural` one/);
    assert.match(textOf(VERIFIER_BODY), /Every finding opens with its tier: `\[blocker\]`/);
  });
});

describe("the fix-rounds routes are loaded before the launches that need them", () => {
  test("debug reads _shared/fix-rounds.md before its first launch", () => {
    assert.match(textOf(DEBUG), /`_shared\/fix-rounds\.md` — read before §4's first launch/);
  });

  test("debug routes a verifier blocked and an empty result to it", () => {
    assert.match(textOf(DEBUG), /Verifier `blocked`, or an empty, cut or malformed result → `_shared\/fix-rounds\.md`'s route for it/);
  });

  test("the verifier takes a debug fix with no ledger against HEAD and re-verifies it in the delta shape", () => {
    assert.match(textOf(VERIFIER_BODY), /A debug fix carries no ledger, and its ref is `HEAD`/);
    assert.match(textOf(VERIFIER_BODY), /a re-verification carrying `previous_findings` takes the DELTA shape/);
  });
});
