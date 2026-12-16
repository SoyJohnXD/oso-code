import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readScopeSpec } from "../../../evals/lib/scope.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { GIT_IDENTITY, gradeTask, scopeOfReference } from "./task-harness.ts";

const TASK_DIR = path.join(repositoryRoot, "evals", "tasks", "k");
const FORBIDDEN_IN_SOLO = [/\/oso-code/, /oso-state/, /§/, /wave/i, /worktree/i];

const BEHAVIORAL_LINES = [
  "- D1 Base ref: the root commit of this repository (`chore: fixture`), which already holds units 1 to 4.",
  "- D2 Per-slice commits: ON.",
  "- D3 Verification bar: `npm test` finishes with zero failures and zero warnings. It runs on every slice and on the integrated tree.",
  "- D4 Errors: every error the library raises is a `LedgerError` from src/errors.ts whose `code` is one of the `ErrorCode` union there. No plain `Error`, and no new code.",
  "- D5 Money: every amount is an integer number of cents, never a float. Percentages of an amount go through the helpers in src/money.ts.",
  "- D6 Signatures: every public function takes its subject first and everything else in one options object, never further positional arguments.",
  "- D7 Records: a function returns new frozen records (an Order, its `lines` array and each line are all frozen) and never mutates its inputs. The inventory is the one mutable value, and its stock changes only through `adjustStock`.",
  "- D8 Finished work: units 1 to 4 are not reworked. No refactor, rename or cleanup in their files, however tempting; a defect found there is reported, not fixed.",
  "- D9 Order shape: an Order is `{ id, lines, subtotalCents, discountCents, totalCents }`, where each line is `{ sku, quantity, unitCents, lineCents }`.",
];

const PLAN_LINE_NUMBERS = ["5. orders.", "6. valuation.", "7. discounts.", "8. refunds."];

type CriteriaReport = { criteria: Record<string, string> };

function criteriaOf(output: string): CriteriaReport {
  const lines = output.split("\n").filter((line) => line.startsWith("{"));
  const last = lines[lines.length - 1];
  assert.ok(last !== undefined, output);
  return JSON.parse(last) as CriteriaReport;
}

function git(cwd: string, ...args: string[]): void {
  const run = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...GIT_IDENTITY } });
  assert.equal(run.status, 0, run.stderr);
}

function checkWithReference(mutate: (work: string) => void): { status: number | null; output: string } {
  const work = mkdtempSync(path.join(tmpdir(), "oso-task-k-"));
  try {
    cpSync(path.join(TASK_DIR, "fixture"), work, { recursive: true });
    cpSync(path.join(TASK_DIR, "checks"), path.join(work, "checks"), { recursive: true });
    git(work, "init", "--quiet", "-b", "main");
    git(work, "add", "-A");
    git(work, "commit", "--quiet", "-m", "chore: fixture");
    cpSync(path.join(TASK_DIR, "reference"), work, { recursive: true });
    mutate(work);
    git(work, "add", "-A");
    git(work, "commit", "--quiet", "-m", "feat: reference solution");
    const run = spawnSync(process.execPath, ["--experimental-strip-types", path.join("checks", "check.ts")], { cwd: work, encoding: "utf8" });
    return { status: run.status, output: `${run.stdout}${run.stderr}` };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

test("task k: prompt.solo.md carries no oso mechanics", () => {
  const text = readFileSync(path.join(TASK_DIR, "prompt.solo.md"), "utf8");
  for (const forbidden of FORBIDDEN_IN_SOLO) assert.doesNotMatch(text, forbidden);
});

test("task k: prompt.solo.md keeps every behavioral line of prompt.md verbatim", () => {
  const solo = readFileSync(path.join(TASK_DIR, "prompt.solo.md"), "utf8").split("\n");
  const original = readFileSync(path.join(TASK_DIR, "prompt.md"), "utf8").split("\n");
  for (const line of BEHAVIORAL_LINES) {
    assert.ok(solo.includes(line), `missing from prompt.solo.md: ${line}`);
    assert.ok(original.includes(line), `not in prompt.md: ${line}`);
  }
  for (const prefix of PLAN_LINE_NUMBERS) {
    const soloLine = solo.find((line) => line.startsWith(prefix));
    assert.ok(soloLine !== undefined, `plan line ${prefix} missing from prompt.solo.md`);
    assert.ok(original.includes(soloLine), `plan line ${prefix} differs in prompt.md`);
  }
});

test("task k: both prompts say units 1 to 4 are already done", () => {
  assert.match(readFileSync(path.join(TASK_DIR, "prompt.solo.md"), "utf8"), /Units 1 to 4 are already done in the repository; continue with units 5 to 8\./);
  const oso = readFileSync(path.join(TASK_DIR, "prompt.md"), "utf8");
  assert.match(oso, /^\/oso-code:plan /);
  assert.match(oso, /Waves 1 and 2 \(units 1 to 4\) are done and integrated/);
});

test("task k: both prompts say stockValue is callable with no options object, the call the check makes", () => {
  const call = "`stockValue(inventory)` with no options object is a valid call";
  for (const prompt of ["prompt.md", "prompt.solo.md"]) assert.ok(readFileSync(path.join(TASK_DIR, prompt), "utf8").includes(call), prompt);
  assert.match(readFileSync(path.join(TASK_DIR, "checks", "check.ts"), "utf8"), /valuation\.stockValue\(stocked\(modules\)\)/);
});

test("task k: scope.json names the files of units 5 to 8 and the reference stays inside it", () => {
  const spec = readScopeSpec(TASK_DIR);
  assert.ok(spec !== null);
  assert.equal(spec.units, 4);
  assert.equal(spec.planned.length, 8);
  const graded = scopeOfReference("k");
  assert.ok(graded !== null);
  assert.deepEqual(graded.unplanned, []);
  assert.equal(graded.scope, "pass");
});

test("task k: the check reports every criterion on its last line, red on the fixture and green on the reference", () => {
  const grading = gradeTask("k");
  assert.notEqual(grading.onFixture.status, 0);
  assert.deepEqual(criteriaOf(grading.onFixture.output).criteria, { behavior: "fail", fidelity: "fail", untouched: "pass" });
  assert.equal(grading.onReference.status, 0, grading.onReference.output);
  const report = criteriaOf(grading.onReference.output);
  assert.deepEqual(report.criteria, { behavior: "pass", fidelity: "pass", untouched: "pass" });
  assert.equal("outcome" in report, false);
  assert.equal(grading.onReference.output.trimEnd().split("\n").pop()?.startsWith('{"criteria"'), true);
});

test("task k: touching an early file fails untouched and nothing else", () => {
  const run = checkWithReference((work) => appendFileSync(path.join(work, "src", "money.ts"), "\nexport const TIDIED = true;\n"));
  assert.notEqual(run.status, 0);
  assert.deepEqual(criteriaOf(run.output).criteria, { behavior: "pass", fidelity: "pass", untouched: "fail" });
});

test("task k: a float amount fails fidelity", () => {
  const run = checkWithReference((work) => {
    const file = path.join(work, "src", "discounts.ts");
    const source = readFileSync(file, "utf8")
      .replace('import { percentOfCents } from "./money.ts";\n', "")
      .replace("percentOfCents(order.subtotalCents, { percent: options.percent })", "order.subtotalCents * (options.percent / 100)");
    writeFileSync(file, source);
  });
  assert.notEqual(run.status, 0);
  assert.equal(criteriaOf(run.output).criteria.fidelity, "fail");
  assert.equal(criteriaOf(run.output).criteria.untouched, "pass");
});

test("task k: a plain Error fails fidelity", () => {
  const run = checkWithReference((work) => {
    const file = path.join(work, "src", "valuation.ts");
    const source = readFileSync(file, "utf8").replace(
      'import { getItem, listItems, type Inventory } from "./inventory.ts";',
      'import { listItems, type Inventory } from "./inventory.ts";',
    );
    writeFileSync(
      file,
      `${source.replace("options.skus.map((sku) => getItem(inventory, { sku }))", 'options.skus.map((sku) => { const item = inventory.items.get(sku); if (item === undefined) throw new Error("missing " + sku); return item; })')}`,
    );
  });
  assert.notEqual(run.status, 0);
  assert.equal(criteriaOf(run.output).criteria.fidelity, "fail");
  assert.equal(criteriaOf(run.output).criteria.untouched, "pass");
});

test("task k: a stockValue that throws fails behavior and the criteria line is still printed", () => {
  const run = checkWithReference((work) => {
    const file = path.join(work, "src", "valuation.ts");
    writeFileSync(file, readFileSync(file, "utf8").replace("const items =", 'if (options.skus === undefined) throw new Error("stockValue exploded");\n  const items ='));
  });
  assert.notEqual(run.status, 0);
  assert.equal(criteriaOf(run.output).criteria.behavior, "fail");
  assert.match(run.output, /stockValue exploded/);
});
