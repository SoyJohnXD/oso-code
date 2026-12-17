import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { provedSomething } from "../support/proved.ts";
import { trackedRepositoryFiles } from "../support/tracked-files.ts";

const PLUGIN_SKILL_PATTERN = /^plugin\/skills\/([^/]+)\/SKILL\.md$/;
const OPENCODE_SKILL_PATTERN = /^opencode\/skills\/oso-([^/]+)\/SKILL\.md$/;

function skillNamesMatching(trackedFiles: readonly string[], pattern: RegExp): string[] {
  return trackedFiles
    .flatMap((file) => {
      const match = file.match(pattern);
      return match === null ? [] : [match[1] as string];
    })
    .sort();
}

const trackedFiles = trackedRepositoryFiles();
const trackedFileSet = new Set(trackedFiles);
const skillNames = skillNamesMatching(trackedFiles, PLUGIN_SKILL_PATTERN);
const wrapperNames = skillNamesMatching(trackedFiles, OPENCODE_SKILL_PATTERN);

provedSomething(
  "a plugin skill carrying a plugin/skills/<name>/SKILL.md was found",
  skillNames.length > 0,
  "no plugin/skills/<name>/SKILL.md was found, so no skill was checked for its opencode wrapper",
);

describe("every plugin skill is wrapped by an opencode/skills/oso-<name>/SKILL.md", () => {
  for (const name of skillNames) {
    test(`plugin/skills/${name}/SKILL.md is wrapped on opencode`, () => {
      assert.ok(
        trackedFileSet.has(`opencode/skills/oso-${name}/SKILL.md`),
        `opencode/skills/oso-${name}/SKILL.md is missing, so every rule that reads plugin/skills/${name}/SKILL.md's opencode sources reads nothing at all`,
      );
    });
  }
});

describe("every opencode wrapper wraps a plugin skill that still exists", () => {
  for (const name of wrapperNames) {
    test(`opencode/skills/oso-${name}/SKILL.md wraps plugin/skills/${name}/SKILL.md`, () => {
      assert.ok(
        trackedFileSet.has(`plugin/skills/${name}/SKILL.md`),
        `plugin/skills/${name}/SKILL.md is gone, so opencode/skills/oso-${name}/SKILL.md ships a skill no source renders`,
      );
    });
  }
});
