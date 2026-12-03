import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { readTrackedText, trackedRepositoryFiles } from "../support/tracked-files.ts";

const FIX_ROUNDS = "plugin/skills/_shared/fix-rounds.md";
const DEBUG = "plugin/skills/debug/SKILL.md";
const PLAN = "plugin/skills/plan/SKILL.md";
const WAVES = "plugin/skills/_shared/waves.md";
const VERIFIER_BODY = "core/src/prose/agents/oso-verifier/body.md";

const FIX_LOOP_CLAUSES = ["ONE TIER UP", "FRESH DELTA verifier", "`oso-state mark empty-result`", "dated `Operator ruling` amendment"];

const skillSources = (): string[] =>
  trackedRepositoryFiles().filter((file) => file.startsWith("plugin/skills/") && file.endsWith(".md") && !file.endsWith("/references/opencode.md"));

const textOf = (file: string): string => (existsSync(path.join(repositoryRoot, file)) ? readTrackedText(file).text : "");

describe("the fix loop lives in one shared file that plan and debug both read", () => {
  test("every fix-loop clause is stated in _shared/fix-rounds.md and in no other skill source", () => {
    const misplaced = FIX_LOOP_CLAUSES.flatMap((clause) =>
      skillSources()
        .filter((file) => file !== FIX_ROUNDS && textOf(file).includes(clause))
        .map((file) => `${clause} in ${file}`),
    );
    const missing = FIX_LOOP_CLAUSES.filter((clause) => !textOf(FIX_ROUNDS).includes(clause));
    assert.deepEqual({ misplaced, missing }, { misplaced: [], missing: [] });
  });

  test("plan, debug and the wave loop each name _shared/fix-rounds.md", () => {
    assert.deepEqual(
      [PLAN, DEBUG, WAVES].filter((file) => !textOf(file).includes("`_shared/fix-rounds.md`")),
      [],
    );
  });

  test("debug no longer restricts re-verification to a fresh verifier", () => {
    assert.doesNotMatch(textOf(DEBUG), /every re-verification is a FRESH verifier/);
  });

  test("inside a wave a marker names the member slice", () => {
    assert.match(textOf(FIX_ROUNDS), /Inside a wave, always pass the member: `oso-state mark diagnosed <slice>`/);
  });

  test("the residual accepts only nit findings and the verifier tags every finding with its tier", () => {
    assert.match(textOf(FIX_ROUNDS), /A residual is only a remainder of `nit` findings, never a `blocker` or `structural` one/);
    assert.match(textOf(VERIFIER_BODY), /Every finding opens with its tier: `\[blocker\]`/);
  });
});

describe("the fix-rounds routes are loaded before the launches that need them", () => {
  test("plan reads _shared/fix-rounds.md at approval and debug before its first launch", () => {
    assert.match(textOf(PLAN), /`_shared\/fix-rounds\.md` — read at §5's approval/);
    assert.match(textOf(DEBUG), /`_shared\/fix-rounds\.md` — read before §4's first launch/);
  });

  test("plan and debug each route a verifier blocked and an empty result to it", () => {
    assert.match(textOf(PLAN), /On `blocked`, or an empty, cut or malformed result: `_shared\/fix-rounds\.md`'s route for it/);
    assert.match(textOf(DEBUG), /Verifier `blocked`, or an empty, cut or malformed result → `_shared\/fix-rounds\.md`'s route for it/);
  });

  test("the verifier's delta shape admits the tokenless debug form", () => {
    assert.match(textOf(VERIFIER_BODY), /without one \(a \/debug fix\), as the one-slice shape with no `slice:` line/);
  });
});
