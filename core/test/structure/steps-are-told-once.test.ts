import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { textOf } from "../support/skill-sources.ts";

const REPORTING = "plugin/skills/_shared/reporting.md";

function sectionOf(text: string, heading: string): string {
  return text.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0] ?? "";
}

describe("with the operator present, oso names the step and the agent only its activity", () => {
  const onScreen = sectionOf(textOf(REPORTING), "On screen");

  test("the agent never announces or repeats what oso already said", () => {
    assert.match(onScreen, /oso itself tells the operator each step's title, its close and the start of the final review, once\. Never announce or repeat them\./);
    assert.doesNotMatch(sectionOf(textOf(REPORTING), "Milestones"), /with the operator present, report each/i);
  });

  test("a phrase is written only when one of the named activities begins", () => {
    assert.match(onScreen, /one short natural phrase when the activity changes — writing, running checks, fixing, reviewing — and nothing more until it changes again/);
    assert.match(onScreen, /A long check names what runs/);
    assert.match(onScreen, /sets the tone, never the words/);
  });

  test("the screen says «paso» and leaves the writer and the model to the report", () => {
    assert.match(onScreen, /The screen says «paso», never slice, and never who writes or on which model: `oso-state report` answers that/);
  });

  test("what needs the operator is still told whole", () => {
    assert.match(sectionOf(textOf(REPORTING), "Delivery"), /What needs the operator — a decision, a blocker, a change of scope, a finding only they can settle, the final report — is told whole/);
  });

  test("an unattended run still journals every milestone", () => {
    assert.match(sectionOf(textOf(REPORTING), "Milestones"), /An unattended run journals each of these as it happens/);
  });
});
