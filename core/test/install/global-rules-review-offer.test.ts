import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { mergeGlobalClaudeMd } from "../../src/install/claude.ts";
import { mergeGlobalAgents } from "../../src/install/opencode.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";

const sandbox = mkdtempSync(path.join(tmpdir(), "oso-global-rules-"));
after(() => rmSync(sandbox, { recursive: true, force: true }));

function sourceOf(name: string): string {
  return readFileSync(path.join(repositoryRoot, "bootstrap", name), "utf8");
}

const INSTALLED_BLOCKS = [
  {
    host: "Claude Code",
    fixSkill: "`/oso-code:fix`",
    installed: () => {
      const file = path.join(sandbox, "CLAUDE.md");
      mergeGlobalClaudeMd(file, sourceOf("claude-global.md"), { replace: false });
      return readFileSync(file, "utf8");
    },
  },
  {
    host: "OpenCode",
    fixSkill: "`/oso-fix`",
    installed: () => {
      const file = path.join(sandbox, "AGENTS.md");
      mergeGlobalAgents(file, sourceOf("opencode-global.md"));
      return readFileSync(file, "utf8");
    },
  },
];

describe("the installed global rules send small work to the fix skill and offer the review without blocking", () => {
  for (const block of INSTALLED_BLOCKS) {
    test(`the ${block.host} block names the fix skill, keeps the zero-warnings bar and offers the review, never requiring it`, () => {
      const text = block.installed();
      assert.ok(text.includes(block.fixSkill), `the block names no ${block.fixSkill}`);
      assert.match(text, /Every change closes at zero warnings\./);
      assert.match(text, /offer the review the fix skill closes with — the debt-sweep judge in its own fresh context\. Offer it, never require it/);
    });

    test(`the ${block.host} block names no retired quick or debug mode`, () => {
      assert.doesNotMatch(block.installed(), /oso-(code:)?quick|oso-(code:)?debug/);
    });
  }
});
