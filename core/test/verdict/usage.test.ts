import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readUsage, usageTotalsOf } from "../../src/verdict/usage.ts";

const TOKENS = { input_tokens: 4, output_tokens: 3, cache_read_input_tokens: 2, cache_creation_input_tokens: 1 };

const recordWith = (models: unknown): object => ({ time: "2026-09-01T10:00:00Z", session: "s", scope: "subagent", agent: "a", role: "applier", models });

test("a usage record with a malformed model element is skipped and the totals stay finite", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "usage-"));
  try {
    const file = path.join(directory, "usage.jsonl");
    const lines = [
      recordWith([{ model: "m1", ...TOKENS }]),
      recordWith([{ model: "m2", input_tokens: "many" }]),
      recordWith([{ model: 7, ...TOKENS }]),
      recordWith([null]),
    ];
    writeFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
    const totals = usageTotalsOf(readUsage(file));
    assert.deepEqual(totals.by_model, [{ model: "m1", ...TOKENS }]);
    assert.deepEqual(totals.by_role, [{ role: "applier", ...TOKENS }]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
