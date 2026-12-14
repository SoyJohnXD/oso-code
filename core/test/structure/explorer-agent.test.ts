import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { repositoryRoot } from "../support/state-sandbox.ts";

function shipped(file: string): string {
  return readFileSync(path.join(repositoryRoot, file), "utf8");
}

test("the shipped Claude explorer runs on Sonnet with read-only tools, so a launch without a model never inherits the session model", () => {
  const agent = shipped("plugin/agents/oso-explorer.md");
  assert.match(agent, /^name: oso-explorer$/m);
  assert.match(agent, /^model: sonnet$/m);
  assert.match(agent, /^tools: Read, Glob, Grep, Bash$/m);
});

test("the shipped OpenCode explorer is denied edits and subagents", () => {
  const agent = shipped("opencode/agents/oso-explorer.md");
  assert.match(agent, /^  edit: deny$/m);
  assert.match(agent, /^  subagent: deny$/m);
});
