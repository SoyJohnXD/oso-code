import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { provedSomething } from "../support/proved.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { readTrackedText, trackedRepositoryFiles } from "../support/tracked-files.ts";

const RENDERED_SKILL_FILE = /^opencode\/skills\/([^/]+)\/.+\.md$/;
const CROSS_SKILL_LINK = /(?:\.\.\/)+oso-[a-z-]+\/[^\s`)'"]+/g;

type CrossSkillLink = Readonly<{ file: string; line: number; link: string; resolvedAs: string }>;

function linksIn(file: string, skillDirectory: string, text: string): CrossSkillLink[] {
  return text.split("\n").flatMap((lineText, index) =>
    (lineText.match(CROSS_SKILL_LINK) ?? []).map((link) => ({
      file,
      line: index + 1,
      link,
      resolvedAs: path.posix.normalize(path.posix.join(skillDirectory, link)),
    })),
  );
}

const links = trackedRepositoryFiles().flatMap((file) => {
  const skill = RENDERED_SKILL_FILE.exec(file)?.[1];
  return skill ? linksIn(file, `opencode/skills/${skill}`, readTrackedText(file).text) : [];
});

provedSomething("the rendered OpenCode skills carry cross-skill links to resolve", links.length > 0, `measured only: ${links.length} links`);

describe("every cross-skill link in a rendered OpenCode skill resolves against the directory holding its SKILL.md", () => {
  for (const { file, line, link, resolvedAs } of links) {
    test(`${file}:${line} ${link}`, () => {
      assert.equal(existsSync(path.join(repositoryRoot, resolvedAs)), true, `${link} resolves to ${resolvedAs}, which does not exist`);
    });
  }
});
