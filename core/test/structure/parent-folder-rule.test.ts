import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { repositoryRoot } from "../support/state-sandbox.ts";

function read(relative: string): string {
  return readFileSync(path.join(repositoryRoot, relative), "utf8");
}

const PLAN_WRAPPERS = ["plugin/skills/plan/SKILL.md", "opencode/skills/oso-plan/SKILL.md"];
const RULE_FILES = ["plugin/skills/_shared/parent-folder.md"];

describe("the plan skill states the parent-folder rule on both hosts", () => {
  for (const wrapper of PLAN_WRAPPERS) {
    test(`${wrapper} reads the parent-folder rule when the session's folder is no repository`, () => {
      const text = read(wrapper);
      assert.match(text, /`SHARED\/parent-folder\.md` — before §2, from a folder that is no repository\./);
      assert.match(text, /\*\*Repo\*\*, for a multi-project change or one planned from a parent folder/);
    });
  }

  for (const rule of RULE_FILES) {
    test(`${rule} never arms the folder, names --repo, and requires Repo on every slice`, () => {
      const text = read(rule);
      assert.match(text, /\*\*The folder is never armed\.\*\* Every `oso-state` call names its repository with `--repo <path>`/);
      assert.match(text, /\*\*Every slice names its `Repo`\*\*, even when the change touches one repository/);
      assert.match(text, /A plan with a slice that names none, or one that leaves the folder, is refused at publish/);
      assert.match(text, /Nothing is published in the folder\./);
      assert.match(text, /each child publishes with `oso-state --repo <repository> child-plan <sha256>`/);
    });
  }

  test("OpenCode's publishing step says nothing is written in the session directory", () => {
    assert.match(read("opencode/skills/oso-plan/references/opencode.md"), /From a session directory that is no repository, nothing is written in that directory/);
  });

  test("a roadmap planned from a folder points at the parent-folder rule", () => {
    assert.match(read("plugin/skills/roadmap/SKILL.md"), /From a folder that is no repository, `_shared\/parent-folder\.md` states how the roadmap and each child publish\./);
  });
});
