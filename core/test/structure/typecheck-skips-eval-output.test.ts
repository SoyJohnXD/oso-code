import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { repositoryRoot } from "../support/state-sandbox.ts";

const TSC = path.join(repositoryRoot, "node_modules", "typescript", "bin", "tsc");
const RUNNER = "evals/run.ts";
const EVAL_OUTPUT_CHECK = "evals/results-local/run/a-1/work/checks/check.ts";
const TASK_FIXTURE_CHECK = "evals/tasks/a/checks/check.ts";

function filesTypecheckReads(planted: readonly string[]): string[] {
  const directory = mkdtempSync(path.join(tmpdir(), "oso-typecheck-scope-"));
  try {
    copyFileSync(path.join(repositoryRoot, "tsconfig.json"), path.join(directory, "tsconfig.json"));
    for (const file of planted) {
      mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
      writeFileSync(path.join(directory, file), "export {};\n");
    }
    const shown = spawnSync(process.execPath, [TSC, "--showConfig", "-p", path.join(directory, "tsconfig.json")], {
      encoding: "utf8",
    });
    assert.equal(shown.status, 0, `tsc --showConfig failed: ${shown.stderr}${shown.stdout}`);
    const files: unknown = JSON.parse(shown.stdout).files;
    assert.ok(Array.isArray(files), "tsc --showConfig printed no files list");
    return files.map((file: string) => path.posix.normalize(file));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe("npm run typecheck reads the eval runner but never the trees an eval run writes", () => {
  test("a check.ts left under evals/results-local/ stays out of the typecheck, beside the task fixtures", () => {
    const files = filesTypecheckReads([RUNNER, EVAL_OUTPUT_CHECK, TASK_FIXTURE_CHECK]);
    assert.ok(files.includes(RUNNER), `typecheck no longer reads ${RUNNER}: ${files.join(", ")}`);
    assert.deepEqual(
      files.filter((file) => file.startsWith("evals/results-local/") || file.startsWith("evals/tasks/")),
      [],
    );
  });
});
