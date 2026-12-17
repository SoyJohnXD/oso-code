import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { hostFileOf, namedPaths, wrapperOf } from "../support/flow-reads.ts";
import { provedSomething } from "../support/proved.ts";
import { readTrackedText, trackedRepositoryFiles } from "../support/tracked-files.ts";
import { expandSharedAlias } from "./shared-alias.ts";

type Anchor = Readonly<{ file: string; pattern: string }>;
type ExpectedBehavior = Readonly<{ behavior: string; anchors: readonly Anchor[] }>;
type ScenarioEval = Readonly<{ skills: readonly string[]; query: string; expected_behavior: readonly ExpectedBehavior[] }>;
type ReadFile = (file: string) => string;

const FIXTURE_DIRECTORY = "core/test/fixtures/skill-evals/";

function filesLoadedBy(flow: string, readFile: ReadFile): Set<string> {
  return new Set([wrapperOf(flow), hostFileOf(flow), ...namedPaths(flow, expandSharedAlias(readFile(wrapperOf(flow))))]);
}

function unresolvedAnchors(scenario: ScenarioEval, readFile: ReadFile): string[] {
  const flow = scenario.skills[0] ?? "";
  const loaded = filesLoadedBy(flow, readFile);
  return scenario.expected_behavior.flatMap(({ behavior, anchors }) =>
    anchors.flatMap(({ file, pattern }) => {
      if (!loaded.has(file)) return [`${behavior}: ${file} is not loaded by ${flow}`];
      return new RegExp(pattern).test(readFile(file)) ? [] : [`${behavior}: /${pattern}/ absent from ${file}`];
    }),
  );
}

function anchorCount(scenario: ScenarioEval): number {
  return scenario.expected_behavior.reduce((total, { anchors }) => total + anchors.length, 0);
}

const readFromTree: ReadFile = (file) => readTrackedText(file).text;

const scenarios: readonly (readonly [string, ScenarioEval])[] = trackedRepositoryFiles()
  .filter((file) => file.startsWith(FIXTURE_DIRECTORY) && file.endsWith(".json"))
  .map((file) => [file, JSON.parse(readTrackedText(file).text) as ScenarioEval]);

describe("every scenario eval's expected behavior is still instructed by the prose its flow loads", () => {
  for (const [file, scenario] of scenarios) {
    test(`${file} resolves every anchor`, () => {
      assert.equal(scenario.skills.length, 1, `${file} names exactly one flow`);
      assert.ok(scenario.query.length > 0, `${file} carries a query`);
      assert.ok(scenario.expected_behavior.length > 0, `${file} expects at least one behavior`);
      assert.deepEqual(unresolvedAnchors(scenario, readFromTree), []);
    });
  }
});

describe("the checker reports a planted regression", () => {
  const plan: ScenarioEval = {
    skills: ["plan"],
    query: "plan a change",
    expected_behavior: [{ behavior: "iterates the intent", anchors: [{ file: "plugin/skills/plan/SKILL.md", pattern: "## 1\\. Intent" }] }],
  };

  test("an anchor phrase deleted from its file is reported", () => {
    assert.deepEqual(unresolvedAnchors(plan, readFromTree), []);
    const mutated: ReadFile = (file) => readFromTree(file).replace(/## 1\. Intent/g, "");
    assert.deepEqual(unresolvedAnchors(plan, mutated), ["iterates the intent: /## 1\\. Intent/ absent from plugin/skills/plan/SKILL.md"]);
  });

  test("an anchor on a shared file the flow's SKILL.md never names is reported", () => {
    const roadmap: ScenarioEval = {
      skills: ["roadmap"],
      query: "run three changes in a row",
      expected_behavior: [{ behavior: "offers a security review", anchors: [{ file: "plugin/skills/_shared/closing.md", pattern: "Security offer" }] }],
    };
    assert.deepEqual(unresolvedAnchors(roadmap, readFromTree), ["offers a security review: plugin/skills/_shared/closing.md is not loaded by roadmap"]);
  });

  test("a shared file plan names through its SHARED alias counts as loaded, and stops counting when the alias is undefined", () => {
    const viaAlias: ScenarioEval = {
      ...plan,
      expected_behavior: [{ behavior: "reports milestones", anchors: [{ file: "plugin/skills/_shared/reporting.md", pattern: "## Milestones" }] }],
    };
    assert.deepEqual(unresolvedAnchors(viaAlias, readFromTree), []);
    const undefinedAlias: ReadFile = (file) => readFromTree(file).replace("`SHARED` below is", "SHARED below is");
    assert.deepEqual(unresolvedAnchors(viaAlias, undefinedAlias), ["reports milestones: plugin/skills/_shared/reporting.md is not loaded by plan"]);
  });

  test("an anchor pointing at a file the flow never loads is reported", () => {
    const foreign: ScenarioEval = {
      ...plan,
      expected_behavior: [{ behavior: "reads a sibling flow", anchors: [{ file: "plugin/skills/security-pass/SKILL.md", pattern: "Security Pass" }] }],
    };
    assert.deepEqual(unresolvedAnchors(foreign, readFromTree), ["reads a sibling flow: plugin/skills/security-pass/SKILL.md is not loaded by plan"]);
  });
});

provedSomething(
  "a scenario eval and an anchor were checked",
  scenarios.length > 0 && scenarios.reduce((total, [, scenario]) => total + anchorCount(scenario), 0) > 0,
  `${scenarios.length} scenarios under ${FIXTURE_DIRECTORY}`,
);
