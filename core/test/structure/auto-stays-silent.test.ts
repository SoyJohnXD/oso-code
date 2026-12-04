import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readTrackedText } from "../support/tracked-files.ts";

const REPORTING = "plugin/skills/_shared/reporting.md";
const UNATTENDED = "plugin/skills/_shared/unattended.md";
const CLAUDE_BINDING = "plugin/skills/_shared/references/claude.md";
const OPENCODE_BINDING = "core/src/prose/shared/opencode.md";
const ROADMAP = "plugin/skills/roadmap/SKILL.md";
const ROADMAP_CLAUDE_REFERENCE = "plugin/skills/roadmap/references/claude.md";
const ROADMAP_OPENCODE_REFERENCE = "core/src/prose/skills/roadmap/references/opencode.md";
const UNATTENDED_CONTRACTS = [REPORTING, UNATTENDED, CLAUDE_BINDING, OPENCODE_BINDING, ROADMAP];

const textOf = (file: string): string => readTrackedText(file).text;

function unattendedParagraphsOf(file: string): string[] {
  return textOf(file)
    .split(/\n\s*\n/)
    .filter((paragraph) => /UNATTENDED RUN|auto=running|AUTO disposition|that marker|Nobody is in the exchange/.test(paragraph));
}

describe("an unattended run writes nothing to the screen mid-run", () => {
  test("the milestone contract sends every unattended milestone to the journal alone", () => {
    assert.match(textOf(REPORTING), /writes NOTHING to the screen mid-run: each milestone goes only to the run's journal/);
    assert.match(textOf(UNATTENDED), /goes ONLY to the per-change journal[^\n]*never to the screen/);
  });

  test("each host binding keeps unattended milestones off the screen", () => {
    assert.match(textOf(CLAUDE_BINDING), /While it stands, no milestone reaches the screen/);
    assert.match(textOf(OPENCODE_BINDING), /Under that marker nothing reaches the screen mid-run/);
  });

  test("no unattended paragraph still streams its milestones", () => {
    const streaming = UNATTENDED_CONTRACTS.flatMap((file) =>
      unattendedParagraphsOf(file)
        .filter((paragraph) => /milestones? (?:text )?rides? the stream|reaching the session stream|into the session stream/i.test(paragraph))
        .map((paragraph) => `${file}: ${paragraph.slice(0, 120)}`),
    );
    assert.deepEqual(streaming, []);
  });

  test("a roadmap child's plan document and close report go to the journal on every host", () => {
    const journaledPlanDocument = /plan document[\s\S]{0,200}?to the run's journal[\s\S]{0,40}?never to the screen|delivered to the run's journal, never to the screen|delivers to the run's journal, never to the screen/;
    for (const file of [ROADMAP, ROADMAP_CLAUDE_REFERENCE, ROADMAP_OPENCODE_REFERENCE]) {
      assert.match(textOf(file), journaledPlanDocument, file);
    }
    assert.match(textOf(ROADMAP), /"In the same breath" holds on every host/);
    assert.doesNotMatch(textOf(ROADMAP), /the report ends the turn and the arming follows in the next one/);
    assert.match(textOf(CLAUDE_BINDING), /a roadmap child's plan document goes to the journal/);
    assert.match(textOf(OPENCODE_BINDING), /Under the unattended marker below, only the PARK and the FINAL REPORT do/);
  });

  test("the final report has the three parts every unattended run delivers", () => {
    assert.match(textOf(REPORTING), /what got done; what was decided for them, and why; what needs their hand/);
    assert.match(textOf(ROADMAP), /\*\*What got done\*\*[\s\S]*\*\*What was decided for them, and why\*\*[\s\S]*\*\*What needs their hand\*\*/);
  });
});
