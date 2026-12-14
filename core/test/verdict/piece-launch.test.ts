import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CLI_SUBJECT, linesOf } from "../support/state-cli.ts";
import { type Repository, repositoryIn } from "../support/state-repository.ts";
import { type StateSandbox, withStateSandbox } from "../support/state-sandbox.ts";

const SESSION = "ses-piece";
const WAVE_STATE = `mode=plan\nactive_slice=wave-1\nverify_green=false\nsession=${SESSION}\n`;
const WAVE_TIME = "2026-09-01T09:59:00Z";
const ARM_TIME = "2026-09-01T10:00:00Z";

function jsonLines(lines: readonly object[]): string {
  return lines.map((line) => `${JSON.stringify(line)}\n`).join("");
}

const waveRecord = {
  kind: "wave",
  wave: "wave-1",
  slices: [
    { slice: "s1", risk: "low", place: "main", files: ["a.ts"] },
    { slice: "s2", risk: "low", place: "main", files: ["b.ts"] },
  ],
  generated: [],
  session: SESSION,
  change: "alpha",
  start: null,
  branch: null,
  checkout: null,
  knobs: { concurrency_cap: 4, inline_high: "on", continue_fixes: "on", verify_depth: "wave" },
  narrowed: null,
  time: WAVE_TIME,
};

const arm = (slice: string): object => ({ kind: "arm", slice, session: SESSION, change: "alpha", wave: "wave-1", time: ARM_TIME });

const verifierPass = (slice: string): object => ({
  time: "2026-09-01T10:05:00Z",
  host: "claude",
  session: SESSION,
  change: "alpha",
  slice,
  attempt: 1,
  role: "verifier",
  model: "opus",
  verdict: "pass",
  verdict_shape: "valid",
  escalated: false,
});

function launchesOf(sandbox: StateSandbox, repository: Repository): Record<string, unknown>[] {
  return linesOf(sandbox, repository.verdictsFile.replace("verdicts.jsonl", "launches.jsonl"));
}

function inWave<T>(verdicts: readonly object[], use: (sandbox: StateSandbox, repository: Repository, oso: (...args: string[]) => ReturnType<StateSandbox["run"]>) => T): T {
  return withStateSandbox("workspace", (sandbox) => {
    const repository = repositoryIn(sandbox);
    sandbox.seed({
      [repository.stateFile]: WAVE_STATE,
      [repository.wavesFile]: jsonLines([waveRecord]),
      [repository.verdictsFile]: jsonLines([arm("s1"), arm("s2"), ...verdicts]),
    });
    const oso = (...args: string[]) => sandbox.run(CLI_SUBJECT, ["--session", SESSION, ...args], { cwd: repository.directory });
    return use(sandbox, repository, oso);
  });
}

describe("a piece launch coordinates work inside a slice without being a fix", () => {
  test("four piece launches then a fresh build are not refused as a fifth fix", () => {
    inWave([], (sandbox, repository, oso) => {
      for (const child of ["p1", "p2", "p3", "p4"]) {
        assert.equal(oso("applier-launch", "s1", "opus", "high", "low", "piece", child).exit, 0);
      }
      assert.equal(oso("applier-launch", "s1", "opus", "high", "low", "fresh", "b1").exit, 0);
      assert.equal(launchesOf(sandbox, repository).length, 5);
    });
  });

  test("a piece launch after a recorded verdict is refused with the fix-route message, and fresh and continued still work", () => {
    inWave([verifierPass("s1")], (sandbox, repository, oso) => {
      const refused = oso("applier-launch", "s1", "opus", "high", "low", "piece", "p1");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /after a verdict a launch is a fix — launch it fresh or continued/);
      assert.deepEqual(launchesOf(sandbox, repository), []);
      assert.equal(oso("applier-launch", "s1", "opus", "high", "low", "fresh", "f1").exit, 0);
      assert.equal(oso("applier-launch", "s1", "opus", "high", "low", "continued", "f1").exit, 0);
      assert.equal(oso("applier-launch", "s2", "opus", "high", "low", "piece", "p2").exit, 0);
    });
  });

  test("overlapping files across two open launches warn on stderr, exit 0 and are recorded", () => {
    inWave([], (sandbox, repository, oso) => {
      assert.equal(oso("applier-launch", "s1", "opus", "high", "low", "piece", "p1", "--files", "a.ts", "shared.ts").exit, 0);
      const overlapping = oso("applier-launch", "s2", "opus", "high", "low", "fresh", "f2", "--files", "shared.ts", "c.ts");
      assert.equal(overlapping.exit, 0);
      assert.match(overlapping.stderr, /shared\.ts is also named by the open piece launch of s1 \(p1\)/);
      assert.deepEqual(
        launchesOf(sandbox, repository).map(({ slice, files }) => ({ slice, files })),
        [
          { slice: "s1", files: ["a.ts", "shared.ts"] },
          { slice: "s2", files: ["shared.ts", "c.ts"] },
        ],
      );
      assert.equal(oso("applier-done", "s1", "p1", "done").exit, 0);
      const closed = oso("applier-launch", "s1", "opus", "high", "low", "piece", "p3", "--files", "shared.ts");
      assert.equal(closed.stderr, "oso-state: applier-launch s1: shared.ts is also named by the open fresh launch of s2 (f2)\n");
    });
  });

  test("a piece naming a file an inline launch registered warns and exits 0", () => {
    inWave([], (_sandbox, _repository, oso) => {
      assert.equal(oso("applier-launch", "s1", "opus", "high", "low", "inline", "--files", "a.ts").exit, 0);
      const piece = oso("applier-launch", "s2", "opus", "high", "low", "piece", "p2", "--files", "a.ts");
      assert.equal(piece.exit, 0);
      assert.match(piece.stderr, /a\.ts is also named by the open inline launch of s1/);
    });
  });

  test("blocked reports of piece children do not escalate the slice, and the same reports of other children do", () => {
    inWave([], (sandbox, repository, oso) => {
      for (const child of ["p1", "p2"]) {
        assert.equal(oso("applier-launch", "s1", "opus", "high", "low", "piece", child).exit, 0);
        assert.equal(oso("applier-done", "s1", child, "blocked").exit, 0);
      }
      const escalations = () => linesOf(sandbox, repository.verdictsFile).filter((entry) => entry["kind"] === "escalated");
      assert.deepEqual(escalations(), []);
      for (const child of ["f1", "f2"]) {
        assert.equal(oso("applier-launch", "s1", "opus", "high", "low", "fresh", child).exit, 0);
        assert.equal(oso("applier-done", "s1", child, "blocked").exit, 0);
      }
      assert.equal(escalations().length, 1);
    });
  });
});

describe("oso-state promote makes a slice of the armed wave high risk", () => {
  test("the promotion is recorded, recheck --verify refuses the slice as high and its receipt needs a verifier pass", () => {
    inWave([], (sandbox, repository, oso) => {
      assert.equal(oso("promote", "s1", "it now changes the auth surface").exit, 0);
      const marker = linesOf(sandbox, repository.verdictsFile).find((entry) => entry["kind"] === "risk-high");
      assert.equal(marker?.["slice"], "s1");
      assert.equal(marker?.["reason"], "it now changes the auth surface");
      const refused = oso("recheck", "s1", "--verify", "true");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /slice s1 is high risk/);
      assert.equal(oso("recheck", "s2", "--verify", "true").exit, 0);
      const window = oso("set", "mode=plan", "active_slice=wave-1", "verify_green=true", "green_slice=s1");
      assert.equal(window.exit, 1);
      assert.match(window.stderr, /slice s1 has no verifier record since its arm/);
    });
  });

  test("a slice outside the armed wave or a missing reason is refused", () => {
    inWave([], (_sandbox, _repository, oso) => {
      assert.equal(oso("promote", "s9", "why").exit, 1);
      assert.equal(oso("promote", "s1").exit, 1);
    });
  });
});
