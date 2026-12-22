import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PLAN_ALWAYS_READS } from "../../scripts/plan-always-reads.mjs";
import { SKILLS_DIRECTORY, hostFileOf, markedAlwaysIn, namedPaths, wrapperOf } from "../support/flow-reads.ts";
import { provedSomething } from "../support/proved.ts";
import { readTrackedText } from "../support/tracked-files.ts";
import { SHARED_ALIAS_DEFINITION, expandSharedAlias } from "./shared-alias.ts";

type ReadFile = (file: string) => string;

const WRAPPER = wrapperOf("plan");
const HOST_FILE = hostFileOf("plan");
const SHARED_HOST_FILE = `${SKILLS_DIRECTORY}/_shared/references/claude.md`;
const REQUIRED_READS = PLAN_ALWAYS_READS["Claude Code"].filter((file) => file !== WRAPPER);

const ALWAYS_MARKER = /read ALWAYS by this flow|` — ALWAYS\b|` beside this file — ALWAYS\b/;

const markedAlways = (text: string) => markedAlwaysIn("plan", expandSharedAlias(text), (line) => ALWAYS_MARKER.test(line));

function alwaysReadFiles(read: ReadFile): string[] {
  const marked = [...markedAlways(read(WRAPPER)), ...markedAlways(read(HOST_FILE))];
  return [...new Set([...REQUIRED_READS, ...marked])].filter((file) => file !== WRAPPER).sort();
}

function filesTheWrapperNeverNames(read: ReadFile): string[] {
  const named = new Set(namedPaths("plan", expandSharedAlias(read(WRAPPER))));
  return alwaysReadFiles(read).filter((file) => !named.has(file));
}

const readFromTree: ReadFile = (file) => readTrackedText(file).text;

const alwaysRead = [WRAPPER, ...alwaysReadFiles(readFromTree)];

provedSomething(
  `the plan flow's always-read set holds its wrapper and at least the ${REQUIRED_READS.length} files it must read`,
  alwaysRead.length > REQUIRED_READS.length && alwaysRead.every((file) => readFromTree(file).trim() !== ""),
  `read only: ${alwaysRead.join(", ")}`,
);

describe("the plan flow names every file it always reads directly from its SKILL.md, one level deep", () => {
  test("every file marked ALWAYS is in the list the size report counts", () => {
    assert.deepEqual(alwaysReadFiles(readFromTree), [...REQUIRED_READS].sort());
  });

  test("no always-read file is reached only through another reference", () => {
    assert.deepEqual(filesTheWrapperNeverNames(readFromTree), []);
  });
});

const CONDITIONAL_READS = [
  { file: "`SHARED/decided-input.md`", condition: /at §1, when the operator points at a document, states requirements as decided or asks for the list/ },
  { file: "`SHARED/expand-contract.md`", condition: /at §5, when a contract, signature or schema with many consumers changes/ },
];

describe("the plan flow reaches its conditional files only by their condition", () => {
  for (const { file, condition } of CONDITIONAL_READS) {
    test(`${file} is named once, with the condition that opens it`, () => {
      const naming = readFromTree(WRAPPER).split("\n").filter((line) => line.includes(file));
      assert.equal(naming.length, 1);
      assert.match(naming[0]!, condition);
    });
  }

  test("neither one is among the files the flow always reads", () => {
    const always = alwaysReadFiles(readFromTree);
    assert.deepEqual(always.filter((file) => /decided-input|expand-contract/.test(file)), []);
  });
});

describe("the checker reports a planted regression", () => {
  test("a wrapper that stops naming the shared host file is reported", () => {
    const mutated: ReadFile = (file) =>
      file === WRAPPER ? readFromTree(file).replaceAll("`SHARED/references/<host>.md`", "the shared host file") : readFromTree(file);
    assert.ok(filesTheWrapperNeverNames(mutated).includes(SHARED_HOST_FILE));
  });

  test("a wrapper that drops its SHARED alias definition names no shared file", () => {
    const mutated: ReadFile = (file) => (file === WRAPPER ? readFromTree(file).replace(SHARED_ALIAS_DEFINITION, "") : readFromTree(file));
    assert.ok(filesTheWrapperNeverNames(mutated).includes(`${SKILLS_DIRECTORY}/_shared/rubric.md`));
  });

  test("a file the host file alone marks read always is reported", () => {
    const planted = "plugin/skills/_shared/planted.md";
    const mutated: ReadFile = (file) =>
      file === HOST_FILE ? `${readFromTree(file)}\nRead \`_shared/planted.md\`, read ALWAYS by this flow.\n` : readFromTree(file);
    assert.deepEqual(filesTheWrapperNeverNames(mutated), [...filesTheWrapperNeverNames(readFromTree), planted].sort());
  });
});
