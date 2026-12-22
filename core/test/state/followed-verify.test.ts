import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { writeFiles } from "../support/repository-files.ts";
import { repositoryRoot } from "../support/state-sandbox.ts";
import { skipUnlessKillReachesTheParentProcess } from "../support/win32-skip-guards.ts";
import { OSO_STATE, planWithVerify, type Project, SESSION, withThinSlice } from "../support/thin-slice.ts";
import type { WaiterScript } from "../support/waiter-driver.ts";

const DRIVER = [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "test", "support", "waiter-driver.ts")];
const WAITS_FOR_GO = "`echo started >> .git/starts; while [ ! -f .git/go ]; do sleep 0.1; done`; failing-check: x.";
const RUN_IS_UP = "1 of 1, echo started";

function inGit({ repository }: Project, name: string): string {
  return path.join(repository, ".git", name);
}

function follow({ sandbox, repository }: Project) {
  return sandbox.run(OSO_STATE, ["--session", SESSION, "verify", "--follow"], { cwd: repository });
}

function driveWaiter(project: Project, until: string, then: WaiterScript["then"]) {
  const output = inGit(project, `${then}-waiter.txt`);
  const script: WaiterScript = { command: [...OSO_STATE.command, "--session", SESSION, "verify", "--follow"], output, until, then, file: inGit(project, "go") };
  const { exit } = project.sandbox.run({ name: "waiter-driver.ts", command: DRIVER }, [JSON.stringify(script)], { cwd: project.repository });
  return { exit, output: readFileSync(output, "utf8") };
}

function startsOf(project: Project): number {
  return readFileSync(inGit(project, "starts"), "utf8").trim().split("\n").length;
}

function verifyStateOf({ oso }: Project): string {
  return JSON.parse(oso("report", "--json").stdout).verify.state;
}

function cutTheWait(project: Project): void {
  assert.notEqual(driveWaiter(project, RUN_IS_UP, "kill").exit, 0);
  assert.equal(verifyStateOf(project), "running");
}

describe("a followed verify outlives whoever waits for it", () => {
  test("killing the waiting process and its children leaves the run alive, and a second follow attaches to it", () => {
    withThinSlice(planWithVerify(WAITS_FOR_GO), (project) => {
      cutTheWait(project);
      const plain = project.verify();
      assert.equal(plain.exit, 1);
      assert.match(plain.stderr, /a verify of S1 is already running here as process \d+/u);
      const second = driveWaiter(project, "following process", "create");
      assert.equal(second.exit, 0, second.output);
      assert.match(second.output, /green receipt recorded for tree/u);
      assert.equal(startsOf(project), 1);
      assert.equal(project.commit(), "allow");
    });
  });

  test("a run whose files changed meanwhile never approves the current code", () => {
    withThinSlice(planWithVerify(WAITS_FOR_GO), (project) => {
      cutTheWait(project);
      writeFiles(project.repository, { "counter.txt": "changed while it ran\n" });
      const second = driveWaiter(project, "following process", "create");
      assert.equal(second.exit, 1);
      assert.match(second.output, /changed the working tree; run verify again/u);
      assert.equal(project.commit(), "deny");
    });
  });
});

describe("a followed verify answers as a plain one", () => {
  test("it returns green, shows the output of the checks, and starts nothing while the same files are green", () => {
    withThinSlice(planWithVerify("`echo started >> .git/starts; echo seen from the check`; failing-check: x."), (project) => {
      const first = follow(project);
      assert.equal(first.exit, 0, first.stderr);
      assert.match(first.stdout, /^seen from the check$/mu);
      assert.match(follow(project).stdout, /already green on these files, so nothing ran/u);
      assert.equal(startsOf(project), 1);
      assert.equal(project.verify().exit, 0);
      assert.equal(startsOf(project), 2);
      writeFiles(project.repository, { "counter.txt": "1\n" });
      assert.equal(follow(project).exit, 0);
      assert.equal(startsOf(project), 3);
    });
  });

  test("a reader slower than the checks still receives all of their output", () => {
    withThinSlice(planWithVerify("`head -c 1000000 /dev/zero | tr '\\\\0' x; echo; echo the cause at the end; false`; failing-check: x."), (project) => {
      const command = `${[...OSO_STATE.command, "--session", SESSION, "verify", "--follow"].map((word) => `'${word.replaceAll("\\", "/")}'`).join(" ")} | (sleep 1; cat) > .git/received.txt`;
      project.sandbox.run({ name: "a slow reader", command: ["bash", "-c", command] }, [], { cwd: project.repository });
      const received = readFileSync(inGit(project, "received.txt"), "utf8");
      assert.ok(received.length > 1_000_000, String(received.length));
      assert.match(received, /^the cause at the end$/mu);
      assert.match(received, /exited 1$/mu);
    });
  });

  test("a check that leaves a process writing behind it is still green", () => {
    const writer = "(for i in $(seq 100); do echo still writing; sleep 0.02; done) &";
    withThinSlice(planWithVerify(`\`${writer} true\`; failing-check: x.`), (project) => {
      const run = follow(project);
      assert.equal(run.exit, 0, run.stderr);
      assert.equal(project.commit(), "allow");
    });
  });

  test("a red check is red, and following again runs it again", () => {
    withThinSlice(planWithVerify("`test -f .git/fixed`; failing-check: x."), (project) => {
      const red = follow(project);
      assert.equal(red.exit, 1);
      assert.match(red.stdout, /verify S1: test -f \.git\/fixed exited 1/u);
      assert.equal(project.commit(), "deny");
      writeFileSync(inGit(project, "fixed"), "");
      assert.equal(follow(project).exit, 0);
    });
  });

  test("a run that is killed ends the wait as cut short, never as green", { skip: skipUnlessKillReachesTheParentProcess() }, () => {
    withThinSlice(planWithVerify("`kill -9 $PPID`; failing-check: x."), (project) => {
      const cut = follow(project);
      assert.equal(cut.exit, 1);
      assert.match(cut.stderr, /verify was cut short, so it does not count as passed/u);
      assert.equal(verifyStateOf(project), "cut-short");
      assert.equal(project.commit(), "deny");
    });
  });

  test("what plain verify refuses, it refuses before starting anything", () => {
    withThinSlice(planWithVerify("`echo started >> .git/starts`; failing-check: x."), (project) => {
      assert.equal(project.oso("--session", SESSION, "set", "active_slice=none").exit, 0);
      const refused = follow(project);
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /no slice is armed/u);
      assert.equal(existsSync(inGit(project, "starts")), false);
    });
  });
});
