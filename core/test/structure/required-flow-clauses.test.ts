import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { AGENT_ROLES } from "../../src/prose/render.ts";
import { provedSomething } from "../support/proved.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { readTrackedText, trackedRepositoryFiles } from "../support/tracked-files.ts";
import { ROWS, APPLIER_BODY, DEBUG_FLOWS, FIX_ROUNDS, PLAN_FLOWS, REPORTING, RETIRED_FLOW_FILES, ROADMAP_SKILL, SHARED_CLAUDE_BINDING, VERIFIER_BODY, VERIFIER_CONTRACTS, type Target } from "./flow-clause-rows.ts";

const PLAN_OPENCODE_BINDINGS = ["core/src/prose/skills/plan/references/opencode.md", "opencode/skills/oso-plan/references/opencode.md"];
const FRONT_SURFACE = "plugin/skills/_shared/front-surface.md";
const ROADMAP_DEBUG_QUICK_FLOWS = ["roadmap", "debug", "quick"].flatMap((flow) => [
  `plugin/skills/${flow}/SKILL.md`,
  `plugin/skills/${flow}/references/claude.md`,
  `core/src/prose/skills/${flow}/opencode.md`,
  `core/src/prose/skills/${flow}/references/opencode.md`,
]);

function missingFrom(text: string, tokens: readonly string[]): string[] {
  return tokens.filter((token) => !text.includes(token));
}

function problemsOf(targets: readonly Target[], read: (file: string) => string): string[] {
  return targets.flatMap(({ files, tokens }) =>
    files.flatMap((file) => missingFrom(read(file), tokens).map((token) => `${file} lacks "${token}"`)),
  );
}

const readFromTree = (file: string): string => readTrackedText(file).text;

for (const { contract, targets } of ROWS) {
  provedSomething(
    `${contract}: every target of the row lists files to read`,
    targets.length > 0 && targets.every(({ files }) => files.length > 0),
    `the row for "${contract}" resolved a target with no files`,
  );
}

describe("the flow prose keeps every required clause", () => {
  for (const { contract, targets } of ROWS) {
    test(contract, () => {
      const problems = problemsOf(targets, readFromTree);
      assert.deepEqual(problems, [], problems.join("\n"));
    });
  }
});

describe("the row matcher reports what it cannot find", () => {
  const synthetic = (text: string) => () => text;
  const targets: readonly Target[] = [{ files: ["synthetic.md"], tokens: ["alpha", "beta"] }];

  test("a required token missing from a synthetic text is reported, and a complete text is not", () => {
    assert.deepEqual(problemsOf(targets, synthetic("alpha only")), ['synthetic.md lacks "beta"']);
    assert.deepEqual(problemsOf(targets, synthetic("alpha and beta")), []);
  });
});

describe("no integrator agent ships on any host", () => {
  const INTEGRATOR_FILES = [
    "core/src/prose/agents/oso-integrator/body.md",
    "plugin/agents/oso-integrator.md",
    "opencode/agents/oso-integrator.md",
  ];

  test("AGENT_ROLES names no oso-integrator role", () => {
    assert.deepEqual(
      AGENT_ROLES.filter((role) => role.id === "oso-integrator").map((role) => role.id),
      [],
    );
  });

  for (const file of INTEGRATOR_FILES) {
    test(`${file} is absent`, () => {
      assert.equal(existsSync(path.join(repositoryRoot, file)), false);
    });
  }
});

describe("the plan flow builds slice by slice and names no execution mode", () => {
  for (const file of RETIRED_FLOW_FILES) {
    test(`${file} is absent`, () => {
      assert.equal(existsSync(path.join(repositoryRoot, file)), false);
    });
  }

  for (const file of [...PLAN_FLOWS, "plugin/skills/plan/references/claude.md", ...PLAN_OPENCODE_BINDINGS, ...ROADMAP_DEBUG_QUICK_FLOWS]) {
    test(`${file} carries no SEQUENTIAL or PARALLEL mode, no mode override and no unresolvable conflict`, () => {
      const text = readFromTree(file);
      assert.doesNotMatch(text, /\b(SEQUENTIAL|PARALLEL)\b|execution mode|NEVER RESOLVES/);
    });
  }

  test(`${SHARED_CLAUDE_BINDING} no longer ends the turn at every launch`, () => {
    assert.doesNotMatch(readFromTree(SHARED_CLAUDE_BINDING), /the turn that launched it ends there/);
  });
});

describe("the verifier prose names no execution mode", () => {
  const bodyAfterFrontMatter = (text: string): string => text.replace(/^---\n[\s\S]*?\n---\n/, "");
  for (const file of VERIFIER_CONTRACTS) {
    test(file, () => {
      assert.doesNotMatch(bodyAfterFrontMatter(readFromTree(file)), /\b(sequential|parallel|modes?)\b/i);
    });
  }
});

describe("no flow prose keeps the retired writer and explorer bindings", () => {
  for (const file of [...PLAN_FLOWS, "plugin/skills/plan/references/claude.md", "plugin/skills/debug/references/claude.md", SHARED_CLAUDE_BINDING]) {
    test(`${file} names neither the high-risk self-write rule nor the built-in explorer`, () => {
      const text = readFromTree(file);
      assert.doesNotMatch(text, /You write a high-risk slice yourself|you write a high-risk slice yourself|built-in `Explore`|passes no `model` and leaves/);
    });
  }
});

describe("no flow prose keeps the removed verification defaults", () => {
  const OWNED = [REPORTING, FIX_ROUNDS, ROADMAP_SKILL, ...PLAN_FLOWS, "plugin/skills/plan/references/claude.md", APPLIER_BODY, VERIFIER_BODY, FRONT_SURFACE, ...DEBUG_FLOWS];
  const REMOVED = [
    /never below its applier's/,
    /Every slice gets its OWN verifier verdict/,
    /an integration gate runs only when the wave held a high-risk slice/,
    /narrow every remaining wave to width 1/,
    /narrow the remaining waves to width 1/,
    /Until the wave-gate eval passes/,
    /settled at that slice's own gate/,
    /since an independent verifier runs after you/,
    /The full bar waits for the verifier,/,
    /so its own verifier checks it/,
    /over the threshold/,
  ];

  for (const file of OWNED) {
    test(`${file} states none of the removed defaults`, () => {
      const text = readFromTree(file);
      assert.deepEqual(REMOVED.filter((pattern) => pattern.test(text)).map(String), []);
    });
  }

  test("the removed-default patterns match the text they retire", () => {
    assert.ok(REMOVED.some((pattern) => pattern.test("A verifier's tier is never below its applier's.")));
    assert.ok(!REMOVED.some((pattern) => pattern.test("A high-risk slice's solo verifier runs on the verifier tier.")));
  });
});

const DELETED_WAVE_MACHINERY: readonly RegExp[] = [
  /\bwaves\.md\b/,
  /\boso_wave\b/,
  /oso-state (?:wave|integrate|gate|promote|launch-token)\b/,
  /\bintegration[_ ](?:gate|verifier)/,
  /\bintegration tier\b/,
  /\boso-code:triage\b|\boso-triage\b/,
  /\bWAVE START\b/,
];
const SHIPPED_PROSE_ROOTS = ["plugin/skills/", "plugin/agents/", "core/src/prose/", "opencode/skills/", "opencode/agents/"];

function waveMachineryHits(file: string, text: string): string[] {
  return text.split("\n").flatMap((line, index) =>
    DELETED_WAVE_MACHINERY.filter((pattern) => pattern.test(line)).map((pattern) => `${file}:${index + 1} matches ${String(pattern)}`),
  );
}

describe("no shipped prose names the deleted wave machinery", () => {
  const shipped = trackedRepositoryFiles().filter((file) => file.endsWith(".md") && SHIPPED_PROSE_ROOTS.some((root) => file.startsWith(root)));

  provedSomething("a shipped prose file was scanned for the deleted wave machinery", shipped.length > 0, "no shipped prose file was found to scan");

  test("no skill, agent or OpenCode prose names the waves file, the wave tool, its state verbs, the integration gate or triage", () => {
    const hits = shipped.flatMap((file) => waveMachineryHits(file, readFromTree(file)));
    assert.deepEqual(hits, [], hits.join("\n"));
  });

  test("the scanner flags a planted wave reference and passes a lookalike", () => {
    assert.equal(waveMachineryHits("planted.md", "Run `oso-state integrate <change> wave-1`, then read `_shared/waves.md`.").length, 2);
    assert.deepEqual(waveMachineryHits("lookalike.md", "Narrow to the failing layer, then integrate the fix and verify it."), []);
  });
});
