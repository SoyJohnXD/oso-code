import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { assembleVariant, overlayFiles } from "../../../evals/lib/variant.ts";
import { ROWS, type Target } from "../structure/flow-clause-rows.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";

const PLUGIN_DIR = path.join(repositoryRoot, "plugin");
const VARIANTS_DIR = path.join(repositoryRoot, "evals", "variants");
const PLUGIN_PREFIX = "plugin/";
const TRIMMED_RATIO_CEILING = 0.6;
const TRIMMED_RATIO_CEILING_OVERRIDES: Readonly<Record<string, number>> = { "fix-rounds.md": 0.65, "reporting.md": 0.63, "waves.md": 0.65 };
const SELF_CHECK_WORD_TOLERANCE = 0.05;
const SELF_CHECK_LINE = /self[_-]check/;
const PLAN_SKILL = "skills/plan/SKILL.md";
const PLAN_PLANNING_PHASES = { from: "## 0. Resume check", to: "## 5. Repaso" };
const VERDICT_TOKENS = /\b(?:Debt Sweep|Conformance|Triage|Doubt Pass|Security Pass|Design Audit):|^verdict:/gm;
const SKIPPED_WAVE_MEMBER_EXCEPTION = 'plugin/agents/oso-applier.md lacks "`skipped: wave-member`"';

const read = (root: string, file: string): string => readFileSync(path.join(root, file), "utf8");
const wordCount = (text: string): number => text.split(/\s+/).filter(Boolean).length;
const distinct = (values: Iterable<string>): string[] => [...new Set(values)].sort();

function oneVerbPerSpan(text: string): string[] {
  return distinct([...text.matchAll(/`oso-state ([a-z][a-z-]*)/g)].map((match) => match[1] ?? ""));
}

function stateKeysOfSetExamples(text: string): string[] {
  const examples = [...text.matchAll(/`oso-state set ([^`]*)`/g)].map((match) => match[1] ?? "");
  return distinct(examples.flatMap((example) => [...example.matchAll(/([a-z_]+)=/g)].map((match) => match[1] ?? "")));
}

function verdictTokens(text: string): string[] {
  return distinct([...text.matchAll(VERDICT_TOKENS)].map((match) => match[0]));
}

function planningPhases(text: string): string {
  return text.slice(text.indexOf(PLAN_PLANNING_PHASES.from), text.indexOf(PLAN_PLANNING_PHASES.to));
}

function overlaidClauseProblems(overlaid: readonly string[], assembled: string): string[] {
  const overlaidPaths = new Set(overlaid.map((file) => `${PLUGIN_PREFIX}${file}`));
  return ROWS.flatMap(({ targets }) =>
    targets.flatMap(({ files, tokens }: Target) =>
      files
        .filter((file) => overlaidPaths.has(file))
        .flatMap((file) => {
          const text = read(assembled, file.slice(PLUGIN_PREFIX.length));
          return tokens.filter((token) => !text.includes(token)).map((token) => `${file} lacks "${token}"`);
        }),
    ),
  );
}

type VariantCase = Readonly<{ name: string; files: readonly string[]; expectedClauseProblems: readonly string[] }>;

const VARIANTS: readonly VariantCase[] = [
  { name: "no-self-check", files: ["agents/oso-applier.md"], expectedClauseProblems: [SKIPPED_WAVE_MEMBER_EXCEPTION] },
  {
    name: "exec-trim",
    files: ["skills/_shared/closing.md", "skills/_shared/fix-rounds.md", "skills/_shared/reporting.md", "skills/_shared/waves.md", PLAN_SKILL],
    expectedClauseProblems: [],
  },
];

for (const variant of VARIANTS) {
  describe(`variant ${variant.name}`, () => {
    const overlayDir = path.join(VARIANTS_DIR, variant.name);
    let assembled = "";

    before(() => {
      assembled = assembleVariant(PLUGIN_DIR, overlayDir);
    });

    after(() => {
      rmSync(assembled, { recursive: true, force: true });
    });

    test("the overlay holds exactly the files it declares", () => {
      assert.deepEqual(overlayFiles(overlayDir), [...variant.files].sort());
    });

    test("every flow clause pinned on an overlaid file holds against the assembled plugin", () => {
      assert.deepEqual(overlaidClauseProblems(variant.files, assembled), variant.expectedClauseProblems);
    });

    for (const file of variant.files) {
      test(`${file} keeps every oso-state verb, set key and verdict token of the original`, () => {
        const original = read(PLUGIN_DIR, file);
        const trimmed = read(assembled, file);
        const lost = (pick: (text: string) => string[]) => pick(original).filter((item) => !pick(trimmed).includes(item));
        assert.deepEqual(lost(oneVerbPerSpan), [], "oso-state verbs lost");
        assert.deepEqual(lost(stateKeysOfSetExamples), [], "oso-state set keys lost");
        assert.deepEqual(lost(verdictTokens), [], "verdict tokens lost");
      });
    }
  });
}

describe("exec-trim keeps the planning phases and trims the execution prose", () => {
  const overlayDir = path.join(VARIANTS_DIR, "exec-trim");
  let assembled = "";

  before(() => {
    assembled = assembleVariant(PLUGIN_DIR, overlayDir);
  });

  after(() => {
    rmSync(assembled, { recursive: true, force: true });
  });

  test("plan/SKILL.md phases 0 to 4 are byte-identical to the original", () => {
    const original = planningPhases(read(PLUGIN_DIR, PLAN_SKILL));
    assert.ok(original.length > 0);
    assert.equal(planningPhases(read(assembled, PLAN_SKILL)), original);
  });

  test("plan/SKILL.md is shorter than the original", () => {
    assert.ok(wordCount(read(assembled, PLAN_SKILL)) < wordCount(read(PLUGIN_DIR, PLAN_SKILL)));
  });

  for (const file of ["closing.md", "fix-rounds.md", "reporting.md", "waves.md"]) {
    const ceiling = TRIMMED_RATIO_CEILING_OVERRIDES[file] ?? TRIMMED_RATIO_CEILING;
    test(`_shared/${file} holds at most ${ceiling} of the original words`, () => {
      const relative = `skills/_shared/${file}`;
      const ratio = wordCount(read(assembled, relative)) / wordCount(read(PLUGIN_DIR, relative));
      assert.ok(ratio <= ceiling, `${file} holds ${ratio.toFixed(3)} of the original words`);
    });
  }
});

const PINNED_EXEC_RULES: Readonly<Record<string, readonly string[]>> = {
  "skills/_shared/fix-rounds.md": [
    "becomes yours when it sits in the main checkout",
    "A slice you wrote, you fix",
    "Never overrule, filter, soften or reinterpret",
    "the bare dispositions a close hands its judges stand outside it",
    "granting extra rounds is the operator's alone",
    "counted from the row's rounds at the grant, journaled",
    "its rounds count from zero",
    "Two consecutive `blocked` reports on the same slice escalate it, and under AUTO that parks the run",
  ],
  "skills/_shared/waves.md": [
    "main members verified and committed first",
    "No worktree is torn down while any slice of the wave is still working",
    "**Compaction.**",
    "a file read before a compaction counts as unread",
    "never an automatic upgrade",
    "you keep writing the joins while it runs",
    "a piece launched after its first verdict is a fix round",
    "`oso-state` refuses a wave or a launch that breaks one",
    "The Arming milestone records who writes each slice",
    "strong only when the wave has a high-risk member, promotions included",
    "written by you or a fresh applier on the merged main checkout",
    "each red slice counts its own rounds",
    "never a reason to narrow every remaining wave",
    "never from CHANGE BASE past the first wave",
    "any other path is one the teardown never finds",
    "An orphan `index.lock` or a prunable worktree is diagnosed and cleaned",
    "The edit gate is armed with the wave",
    "the plan topic and the decision IDs",
  ],
  "skills/_shared/closing.md": ["because after the commit nothing is left to review"],
  "skills/_shared/reporting.md": [
    "follows the Clarity rules",
    "a batch reviewer names its slices",
    "carve out every run where text before a same-turn tool call stays on screen",
  ],
  "skills/plan/SKILL.md": ["never auto-upgraded"],
};

describe("exec-trim keeps the rules an orchestrator acts on", () => {
  const overlayDir = path.join(VARIANTS_DIR, "exec-trim");
  let assembled = "";

  before(() => {
    assembled = assembleVariant(PLUGIN_DIR, overlayDir);
  });

  after(() => {
    rmSync(assembled, { recursive: true, force: true });
  });

  for (const [file, phrases] of Object.entries(PINNED_EXEC_RULES)) {
    test(`${file} still carries every pinned rule`, () => {
      const text = read(assembled, file).replace(/\s+/g, " ");
      assert.deepEqual(phrases.filter((phrase) => !text.includes(phrase)), []);
    });
  }
});

describe("no-self-check removes only what is tied to the self-check", () => {
  const overlayDir = path.join(VARIANTS_DIR, "no-self-check");
  const APPLIER = "agents/oso-applier.md";
  let assembled = "";

  before(() => {
    assembled = assembleVariant(PLUGIN_DIR, overlayDir);
  });

  after(() => {
    rmSync(assembled, { recursive: true, force: true });
  });

  test("the variant agent never names self_check and the original does", () => {
    assert.match(read(PLUGIN_DIR, APPLIER), SELF_CHECK_LINE);
    assert.doesNotMatch(read(assembled, APPLIER), /self[_-]check/);
  });

  test("every removed line is a self-check line and at most one line is rewritten", () => {
    const original = read(PLUGIN_DIR, APPLIER).split("\n");
    const variant = read(assembled, APPLIER).split("\n");
    const removed = original.filter((line) => !variant.includes(line));
    const added = variant.filter((line) => !original.includes(line));
    assert.ok(removed.length > 0);
    assert.deepEqual(removed.filter((line) => !SELF_CHECK_LINE.test(line)), []);
    assert.ok(added.length <= 1, `rewritten lines: ${added.join(" | ")}`);
  });

  test("the variant word count stays within the tolerance of the original", () => {
    const original = wordCount(read(PLUGIN_DIR, APPLIER));
    const variant = wordCount(read(assembled, APPLIER));
    assert.ok(Math.abs(original - variant) / original <= SELF_CHECK_WORD_TOLERANCE, `${variant} words against ${original}`);
  });
});
