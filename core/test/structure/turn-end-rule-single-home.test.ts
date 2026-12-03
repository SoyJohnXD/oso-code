import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readTrackedText } from "../support/tracked-files.ts";

const CLAUDE_GUIDANCE = ["plugin/output-styles/oso.md", "bootstrap/claude-global.md"];
const TURN_END_HOME = "bootstrap/claude-global.md";
const TURN_END_MARKER = /\bthe TUI\b[\s\S]*\bauto=running\b|\bauto=running\b[\s\S]*\bthe TUI\b/;

describe("the turn-end rule has a single home among the Claude always-loaded guidance", () => {
  test("exactly one file states it, and it is bootstrap/claude-global.md", () => {
    const stating = CLAUDE_GUIDANCE.filter((file) => TURN_END_MARKER.test(readTrackedText(file).text));
    assert.deepEqual(stating, [TURN_END_HOME]);
  });
});
