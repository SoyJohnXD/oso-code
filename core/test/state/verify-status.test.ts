import assert from "node:assert/strict";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { OSO_STATE, planWithVerify, type Project, SESSION, withThinSlice } from "../support/thin-slice.ts";

const FIRST = "test -f counter.txt";
const REPORT_WHILE_RUNNING = `${OSO_STATE.command.map((word) => `'${word.replaceAll("\\", "/")}'`).join(" ")} report --json > .git/while-running.json`;
const KEEP_THE_RECORDS_OF_NOW = 'cp "$(cat .git/records-path)" .git/records-while-running.jsonl';
const THREE_COMMANDS = `\`${FIRST}\`; \`${REPORT_WHILE_RUNNING}\`; \`${KEEP_THE_RECORDS_OF_NOW}\`; failing-check: x.`;

type Status = Readonly<{ state: string; slice: string; tree?: string; done: readonly Readonly<{ command: string; exit: number; seconds?: number }>[]; at?: Readonly<{ command: string; position: number; total: number }>; elapsed_seconds?: number; last_seconds?: number | null }>;

function statusOf({ oso }: Project): Status {
  return JSON.parse(oso("report", "--json").stdout).verify;
}

function withThreeCommands(use: (project: Project, inGit: (name: string) => string) => void): void {
  withThinSlice(planWithVerify(THREE_COMMANDS), (project) => {
    const inGit = (name: string) => path.join(project.repository, ".git", name);
    writeFileSync(inGit("records-path"), project.runsFile("receipts.jsonl").replaceAll("\\", "/"));
    use(project, inGit);
  });
}

describe("a verify says which command it is running, and for how long", () => {
  test("the report read while it runs names the command, its place and what is already done", () => {
    withThreeCommands((project, inGit) => {
      const run = project.verify();
      assert.equal(run.exit, 0, run.stderr);
      const during = JSON.parse(readFileSync(inGit("while-running.json"), "utf8")).verify as Status;
      assert.deepEqual([during.state, during.slice, during.at?.command, during.at?.position, during.at?.total], ["running", "S1", REPORT_WHILE_RUNNING, 2, 3]);
      assert.deepEqual(during.done.map(({ command, exit }) => [command, exit]), [[FIRST, 0]]);
      assert.ok((during.elapsed_seconds ?? -1) >= 0);
      assert.equal(during.last_seconds, null);
    });
  });

  test("each command is announced as it starts, with its last passing time from the second run on", () => {
    withThreeCommands((project) => {
      assert.match(project.verify().stderr, /^oso-state: verify S1: 1 of 3, test -f counter\.txt$/mu);
      assert.match(project.verify().stderr, /^oso-state: verify S1: 1 of 3, test -f counter\.txt, \d+ s last time$/mu);
    });
  });

  test("a finished one shows how long each command took and on which files", () => {
    withThreeCommands((project) => {
      const tree = /for tree ([0-9a-f]+)/u.exec(project.verify().stdout)?.[1];
      const status = statusOf(project);
      assert.deepEqual([status.state, status.tree, status.done.length], ["passed", tree, 3]);
      assert.match(project.oso("report").stdout, new RegExp(`^verify {2}S1 passed on tree ${tree}\\n {2}test -f counter\\.txt exited 0 in \\d+ s$`, "mu"));
    });
  });
});

describe("a verify that stops early never counts as passed", () => {
  test("the report says where it was cut short and the commit is refused, though its first commands passed", () => {
    withThreeCommands((project, inGit) => {
      assert.equal(project.verify().exit, 0);
      assert.equal(project.commit(), "allow");
      copyFileSync(inGit("records-while-running.jsonl"), project.runsFile("receipts.jsonl"));
      const status = statusOf(project);
      assert.deepEqual([status.state, status.at?.position, status.done.map(({ exit }) => exit)], ["cut-short", 3, [0, 0]]);
      assert.match(project.oso("report").stdout, /^verify {2}S1 was cut short at 3 of 3, .*; it does not count as passed$/mu);
      assert.equal(project.commit(), "deny");
      assert.match(project.hook().stderr, /its newest verify did not pass/u);
    });
  });

  test("a full bar cut short is not running, not passed and not unstable", () => {
    withThinSlice(`${planWithVerify("`true`; failing-check: x.")}\nClose-only: none — two commands.\n\nFull bar: \`${FIRST}\`; \`${KEEP_THE_RECORDS_OF_NOW}\`; \`false\`\n`, (project) => {
      const inGit = (name: string) => path.join(project.repository, ".git", name);
      writeFileSync(inGit("records-path"), project.runsFile("receipts.jsonl").replaceAll("\\", "/"));
      assert.equal(project.oso("--session", SESSION, "set", "active_slice=close").exit, 0);
      assert.equal(project.verify().exit, 1);
      copyFileSync(inGit("records-while-running.jsonl"), project.runsFile("receipts.jsonl"));
      const { closing } = JSON.parse(project.oso("report", "--json").stdout);
      assert.deepEqual(closing, { full_bar: { state: "failed", commands: [] }, unstable: [] });
    });
  });
});
