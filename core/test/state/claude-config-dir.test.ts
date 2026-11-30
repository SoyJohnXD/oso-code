import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { claudeConfigDirFrom, claudeGlobalConfigFileFrom } from "../../src/state/store.ts";

const HOME = "/home/oso";
const CONFIG_DIR = "/srv/claude-account";

describe("claudeConfigDirFrom", () => {
  test("is CLAUDE_CONFIG_DIR when set", () => {
    assert.equal(claudeConfigDirFrom(HOME, { CLAUDE_CONFIG_DIR: CONFIG_DIR }), CONFIG_DIR);
  });

  test("falls back to <home>/.claude when CLAUDE_CONFIG_DIR is unset or empty", () => {
    assert.equal(claudeConfigDirFrom(HOME, {}), path.join(HOME, ".claude"));
    assert.equal(claudeConfigDirFrom(HOME, { CLAUDE_CONFIG_DIR: "" }), path.join(HOME, ".claude"));
  });
});

describe("claudeGlobalConfigFileFrom", () => {
  test("lives inside CLAUDE_CONFIG_DIR when set", () => {
    assert.equal(claudeGlobalConfigFileFrom(HOME, { CLAUDE_CONFIG_DIR: CONFIG_DIR }), path.join(CONFIG_DIR, ".claude.json"));
  });

  test("falls back to <home>/.claude.json when CLAUDE_CONFIG_DIR is unset or empty", () => {
    assert.equal(claudeGlobalConfigFileFrom(HOME, {}), path.join(HOME, ".claude.json"));
    assert.equal(claudeGlobalConfigFileFrom(HOME, { CLAUDE_CONFIG_DIR: "" }), path.join(HOME, ".claude.json"));
  });
});
