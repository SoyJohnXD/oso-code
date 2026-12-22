import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { currentProcess, startToldByPs, stillRuns } from "../../src/state/process-identity.ts";
import { skipUnlessPsTellsStartTimes } from "../support/win32-skip-guards.ts";

test("this process is the one recorded, and another that took over its pid is not", () => {
  const recorded = currentProcess();
  assert.match(recorded.start, /^\d+$/u);
  assert.equal(stillRuns(recorded), true);
  assert.equal(stillRuns(recorded, () => "1"), false);
});

test("a process that ended no longer runs, whatever the system tells about its start", () => {
  const { pid } = spawnSync(process.execPath, ["-e", ""]);
  assert.equal(stillRuns({ pid, start: "1" }, () => undefined), false);
});

test("ps tells one start time per process", { skip: skipUnlessPsTellsStartTimes() }, () => {
  assert.match(startToldByPs(process.pid) ?? "", /^\d+$/u);
  assert.notEqual(startToldByPs(process.pid), startToldByPs(1));
});
