import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { EvalSetupError } from "../../../evals/lib/run-task.ts";
import { assembleVariant, overlayFiles } from "../../../evals/lib/variant.ts";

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
