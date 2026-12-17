import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { EvalSetupError, taskPromptFile, withPromptCommand } from "../../../evals/lib/run-task.ts";
import { assembleVariant, overlayFiles, promptCommandOf, proposalsStand, soloAppendix, taskPromptsOf, wiresGitHooks } from "../../../evals/lib/variant.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";

function tree(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), "oso-variant-test-"));
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return root;
}

function contentsOf(root: string): Record<string, string> {
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return Object.fromEntries(
    files.map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      return [file.slice(root.length + 1), readFileSync(file, "utf8")];
    }),
  );
}

const PLUGIN = { "agents/oso-applier.md": "base applier", "agents/oso-verifier.md": "base verifier", "skills/plan/SKILL.md": "base plan" };

test("overlay files are listed by their path relative to the overlay, sorted", () => {
  const overlay = tree({ "skills/plan/SKILL.md": "x", "agents/oso-applier.md": "y" });
  assert.deepEqual(overlayFiles(overlay), ["agents/oso-applier.md", "skills/plan/SKILL.md"]);
});

test("an assembled variant replaces exactly the overlay files and leaves the rest identical", () => {
  const plugin = tree(PLUGIN);
  const overlay = tree({ "agents/oso-applier.md": "variant applier" });
  const assembled = assembleVariant(plugin, overlay);
  try {
    assert.deepEqual(contentsOf(assembled), { ...PLUGIN, "agents/oso-applier.md": "variant applier" });
    assert.deepEqual(contentsOf(plugin), PLUGIN);
  } finally {
    rmSync(assembled, { recursive: true, force: true });
  }
});

test("an overlay file with no counterpart in the plugin is added at its relative path", () => {
  const plugin = tree(PLUGIN);
  const assembled = assembleVariant(plugin, tree({ "agents/oso-extra.md": "new" }));
  try {
    assert.deepEqual(contentsOf(assembled), { ...PLUGIN, "agents/oso-extra.md": "new" });
  } finally {
    rmSync(assembled, { recursive: true, force: true });
  }
});

test("a missing or empty overlay is refused before anything is assembled", () => {
  const plugin = tree(PLUGIN);
  const missing = path.join(tmpdir(), "oso-variant-test-absent");
  assert.throws(() => assembleVariant(plugin, missing), EvalSetupError);
  assert.throws(() => assembleVariant(plugin, mkdtempSync(path.join(tmpdir(), "oso-variant-test-"))), /holds no files/);
});

test("the solo-debt variant hands its final reviewer the rubric and the debt-sweep brief", () => {
  const included = (file: string): string => readFileSync(path.join(repositoryRoot, file), "utf8");
  const appendix = soloAppendix(repositoryRoot, path.join(repositoryRoot, "evals/variants/solo-debt"));
  assert.ok(appendix.includes(included("plugin/skills/_shared/rubric.md")));
  assert.ok(appendix.includes(included("plugin/skills/debt-sweep/SKILL.md")));
  assert.match(appendix, /only the operator dismisses a finding/);
});

test("review variants strip the skill model pin and change only the brief or the requested reviewer model", () => {
  const appendix = (variant: string) => soloAppendix(repositoryRoot, path.join(repositoryRoot, "evals", "variants", variant));
  const plain = appendix("s5-plain-sonnet");
  const debt = appendix("s5-debt-sonnet");
  const opus = appendix("s5-debt-opus");
  assert.match(plain, /model parameter to `sonnet`/);
  assert.match(debt, /# Debt sweep/);
  assert.doesNotMatch(plain, /# Debt sweep/);
  assert.doesNotMatch(debt, /^model:|\{\{include/m);
  assert.equal(plain.split("### Reviewer brief")[0], debt.split("### Reviewer brief")[0]);
  assert.equal(debt.replace("model parameter to `sonnet`", "model parameter to `opus`"), opus);
});

test("the plan-next variant runs every planning task's prompt as /oso-code:plan-next and changes nothing else", () => {
  const command = promptCommandOf(path.join(repositoryRoot, "evals", "variants", "plan-next"));
  assert.equal(command, "plan-next");
  for (const task of ["m", "n", "o"]) {
    const prompt = readFileSync(path.join(repositoryRoot, "evals", "tasks", task, "prompt.md"), "utf8");
    const rewritten = withPromptCommand(prompt, command!);
    assert.ok(rewritten.startsWith("/oso-code:plan-next "), task);
    assert.equal(rewritten.replace("/oso-code:plan-next ", "/oso-code:plan "), prompt, task);
  }
});

test("a variant with no prompt-command keeps the task's command, and a prompt that does not open with /plan is refused", () => {
  assert.equal(promptCommandOf(tree({ "skills/plan/SKILL.md": "x" })), undefined);
  assert.throws(() => promptCommandOf(tree({ "prompt-command": "Plan Next!" })), EvalSetupError);
  assert.throws(() => withPromptCommand("/oso-code:quick fix it", "plan-next"), EvalSetupError);
  assert.throws(() => withPromptCommand("/oso-code:planner x", "plan-next"), EvalSetupError);
});

test("only a variant that asks for it gets oso's git hook wired, as the installer wires it for thin execution", () => {
  assert.equal(wiresGitHooks(path.join(repositoryRoot, "evals", "variants", "plan-next")), true);
  assert.equal(wiresGitHooks(path.join(repositoryRoot, "evals", "variants", "solo-thin")), false);
});

test("a variant's own task prompt replaces the task's, and a task it does not carry keeps its own", () => {
  const overlay = tree({ "prompts/k.md": "/oso-code:plan thin k" });
  const prompts = taskPromptsOf(overlay);
  const config = { kind: "variant", variant: "plan-next" } as const;
  assert.equal(taskPromptFile({ task: "k", taskDir: "/tasks/k" }, { config, taskPromptsDir: prompts }), path.join(overlay, "prompts", "k.md"));
  assert.equal(taskPromptFile({ task: "l", taskDir: "/tasks/l" }, { config, taskPromptsDir: prompts }), path.join("/tasks/l", "prompt.md"));
  assert.equal(taskPromptsOf(tree({ "prompt-command": "plan-next" })), undefined);
  rmSync(overlay, { recursive: true });
});

test("plan-next's thin prompts for k and l keep the task's ledger and drop every wave", () => {
  const prompts = taskPromptsOf(path.join(repositoryRoot, "evals", "variants", "plan-next"));
  assert.ok(prompts !== undefined);
  for (const task of ["k", "l"]) {
    const thin = readFileSync(path.join(prompts, `${task}.md`), "utf8");
    assert.match(thin, /Execution: thin\./);
    assert.match(thin, /Resume into thin execution at §7/);
    assert.doesNotMatch(thin, /\bwaves?\b|worktree|oso-state integrate/i);
  }
});

test("only plan-next's simulator lets proposals the operator leaves unanswered stand, as its freeze rule says", () => {
  assert.equal(proposalsStand(path.join(repositoryRoot, "evals", "variants", "plan-next")), true);
  assert.equal(proposalsStand(path.join(repositoryRoot, "evals", "variants", "solo-thin")), false);
});
