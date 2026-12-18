import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { repositoryRoot } from "../support/state-sandbox.ts";

const FIX_WRAPPERS = ["plugin/skills/fix/SKILL.md", "opencode/skills/oso-fix/SKILL.md"];
const FIX_REFERENCES = ["plugin/skills/fix/references/claude.md", "opencode/skills/oso-fix/references/opencode.md"];

function read(relative: string): string {
  return readFileSync(path.join(repositoryRoot, relative), "utf8");
}

function frontMatterOf(text: string): string {
  const [, block = ""] = /^---\n([\s\S]*?)\n---\n/.exec(text) ?? [];
  return block;
}

function closeOf(text: string): string {
  const start = text.indexOf("## 3. Close");
  assert.notEqual(start, -1, "the fix skill has no Close section");
  return text.slice(start);
}

describe("the fix skill ships on both hosts as a light, model-invocable flow that closes on the review offer", () => {
  for (const wrapper of FIX_WRAPPERS) {
    test(`${wrapper} exists, is model-invocable and arms no state`, () => {
      const text = read(wrapper);
      assert.match(frontMatterOf(text), /^name: (oso-)?fix$/m);
      assert.doesNotMatch(frontMatterOf(text), /disable-model-invocation/);
      assert.doesNotMatch(text, /oso-state/);
    });

    test(`${wrapper} reproduces a bug and writes its regression check before the fix`, () => {
      const text = read(wrapper);
      assert.ok(text.indexOf("**Reproduce before reading code.**") < text.indexOf("**The regression check, before the fix.**"));
      assert.ok(text.indexOf("**The regression check, before the fix.**") < text.indexOf("**Fix** the root cause"));
      assert.match(text, /When neither is possible, say so; never invent a test\./);
    });

    test(`${wrapper} closes on the checks, the debt-sweep offer by commit or push, and the checks again after its findings`, () => {
      const close = closeOf(read(wrapper));
      const checks = close.indexOf("**The checks, always.**");
      const offer = close.indexOf("**Offer the review, never require it**");
      const rerun = close.indexOf("then run the checks of step 1 again to zero warnings");
      assert.ok(checks !== -1 && offer > checks && rerun > offer, "the close is out of order or missing a step");
      assert.match(close, /the debt-sweep judge in its own fresh context, with no ledger/);
      assert.match(close, /before a commit, no base ref/);
      assert.match(close, /before a push, the base ref is `git merge-base HEAD @\{upstream\}`/);
      assert.match(close, /one review per repository/);
    });
  }

  for (const reference of FIX_REFERENCES) {
    test(`${reference} names how the debt-sweep and security-pass judges are reached`, () => {
      const text = read(reference);
      assert.match(text, /debt-sweep/);
      assert.match(text, /security/);
    });
  }
});
