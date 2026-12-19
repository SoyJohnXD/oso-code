import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { textOf } from "../support/skill-sources.ts";

const PLAN = "plugin/skills/plan/SKILL.md";
const REPORTING = "plugin/skills/_shared/reporting.md";
const UNATTENDED = "plugin/skills/_shared/unattended.md";

describe("an approved plan executes without pauses and stops only for what is the operator's", () => {
  test("a closed slice in an execution run never ends the turn", () => {
    assert.match(textOf(REPORTING), /except a closed slice in execution: one line beside the next tool call, never a turn end/);
    assert.match(textOf(PLAN), /`oso-state close-slice S<n>`, one line\. Local state carries progress; no `mem_update` per slice/);
  });

  test("the last slice runs straight into the close with no go", () => {
    assert.match(textOf(PLAN), /The last slice's close runs straight into §8, with no «go»/);
  });

  test("progress lives in local state and the plan is saved to Engram at the close", () => {
    const plan = textOf(PLAN);
    assert.match(plan, /Local state carries progress; no `mem_update` per slice/);
    assert.match(plan, /an Engram failure with a valid local copy never stops the close; say so in the final report/);
  });

  test("the changed-file list is read before a commit that is its own call", () => {
    assert.match(textOf(PLAN), /read the changed-file list verify printed: a change you did not make stops the slice[\s\S]*Then, in its own call, `git add -A && git commit/);
  });

  test("an unattended run parks on a held checkpoint and never takes a live run over by itself", () => {
    const unattended = textOf(UNATTENDED);
    assert.match(unattended, /`resume_hold` on the run's own state is a park reason/);
    assert.match(unattended, /AUTO parks on it/);
    assert.match(unattended, /`oso-state resume --owner-gone`, and an unattended run never says it/);
  });
});
