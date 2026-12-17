import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { skillSources, textOf } from "../support/skill-sources.ts";

const REPORTING = "plugin/skills/_shared/reporting.md";
const UNATTENDED = "plugin/skills/_shared/unattended.md";
const CLAUDE_BINDING = "plugin/skills/_shared/references/claude.md";
const OPENCODE_BINDING = "core/src/prose/shared/opencode.md";
const ROADMAP = "plugin/skills/roadmap/SKILL.md";
const ROADMAP_CLAUDE_REFERENCE = "plugin/skills/roadmap/references/claude.md";
const ROADMAP_OPENCODE_REFERENCE = "core/src/prose/skills/roadmap/references/opencode.md";
const UNATTENDED_CONTRACTS = [REPORTING, UNATTENDED, CLAUDE_BINDING, OPENCODE_BINDING, ROADMAP];

function unattendedParagraphsOf(file: string): string[] {
  return textOf(file)
    .split(/\n\s*\n/)
    .filter((paragraph) => /UNATTENDED RUN|auto=running|AUTO disposition|that marker|Nobody is in the exchange/.test(paragraph));
}

describe("an unattended run writes nothing to the screen mid-run", () => {
  test("the silence rule has one home, in the unattended contract", () => {
    const home = textOf(UNATTENDED);
    assert.match(home, /goes only to the per-change journal[^\n]*never to the screen/);
    assert.match(home, /no text before a tool call/i);
    assert.match(home, /`auto-text-turn` event/);
  });

  test("each host binding points at that home instead of restating the rule", () => {
    for (const binding of [CLAUDE_BINDING, OPENCODE_BINDING]) {
      const text = textOf(binding);
      assert.match(text, /`\.\.\/unattended\.md`/, binding);
      assert.doesNotMatch(text, /no milestone reaches the screen|nothing reaches the screen mid-run/, binding);
    }
  });

  test("the host-injected status reminder is named in the Claude reference alone", () => {
    const reminder = /hasn't heard from you in a while/;
    assert.match(textOf(CLAUDE_BINDING), reminder);
    const elsewhere = skillSources().filter((file) => file !== CLAUDE_BINDING && reminder.test(textOf(file)));
    assert.deepEqual(elsewhere, []);
    assert.doesNotMatch(textOf(OPENCODE_BINDING), reminder);
  });

  test("an unresolved environment problem parks the run through env-report", () => {
    assert.match(textOf(UNATTENDED), /oso-state env-report --park "[^"]+"/);
    assert.match(textOf(UNATTENDED), /after one repair attempt/i);
    assert.match(textOf(UNATTENDED), /run start, session start, now/);
    assert.match(textOf(OPENCODE_BINDING), /env-report/);
  });

  test("a new session takes a live run over or ends it, and a lost state denies commits", () => {
    const home = textOf(UNATTENDED);
    assert.match(home, /oso-state resume/);
    assert.match(home, /oso-state close/);
    assert.match(home, /commits and the production rail are denied/);
    assert.match(home, /edits stay free/);
    assert.match(textOf(CLAUDE_BINDING), /unattended\.md/);
    assert.match(textOf(OPENCODE_BINDING), /session\.created/);
  });

  test("the unattended contract points at no waves file and parks a run on a severe finding left open", () => {
    assert.doesNotMatch(textOf(UNATTENDED), /waves\.md|narrow/i);
    assert.match(textOf(UNATTENDED), /a severe finding left open in any of them parks the whole run and nothing is pushed/);
  });

  test("the verifier tier follows the risk of the slice, with no applier floor", () => {
    for (const binding of [CLAUDE_BINDING, OPENCODE_BINDING]) {
      assert.doesNotMatch(textOf(binding), /never below its applier's/, binding);
    }
    assert.match(textOf(CLAUDE_BINDING), /The verifier runs on the verifier tier/);
    assert.match(textOf(OPENCODE_BINDING), /The verifier runs on the verifier tier/);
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
    assert.match(textOf(OPENCODE_BINDING), /Under the unattended marker below, only the park and the final report do/);
  });

  test("the final report has the three parts every unattended run delivers", () => {
    assert.match(textOf(REPORTING), /what got done; what was decided for them, and why; what needs their hand/);
    assert.match(textOf(ROADMAP), /\*\*What got done\*\*[\s\S]*\*\*What was decided for them, and why\*\*[\s\S]*\*\*What needs their hand\*\*/);
  });
});
