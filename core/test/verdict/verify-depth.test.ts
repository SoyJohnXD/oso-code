import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { CLI_SUBJECT, linesOf } from "../support/state-cli.ts";
import { type Repository, repositoryIn } from "../support/state-repository.ts";
import { STATE_ROOT_THESE_TESTS_SPELL, type StateSandbox, withStateSandbox } from "../support/state-sandbox.ts";
import { git, INTEGRATION_STATE, seedWaveRepository, WAVE_SESSION, writeFiles } from "../support/wave-repository.ts";

const SESSION = "ses-depth";
const WAVE_STATE = `mode=plan\nactive_slice=wave-1\nverify_green=false\nsession=${SESSION}\n`;
const NAMED_WINDOW = ["--session", SESSION, "set", "mode=plan", "active_slice=wave-1", "verify_green=true", "green_slice=s1"];
const CLOSING = ["--session", SESSION, "set", "mode=plan", "active_slice=none", "verify_green=true"];
const ARM_TIME = "2026-09-01T10:00:00Z";

type Depth = "wave" | "slice";
type Risk = "low" | "high";

function jsonLines(lines: readonly object[]): string {
  return lines.map((line) => `${JSON.stringify(line)}\n`).join("");
}

function waveRecord(risk: Risk, depth: Depth): object {
  return {
    kind: "wave",
    wave: "wave-1",
    slices: [{ slice: "s1", risk, place: "main", files: ["a.ts"] }],
    generated: [],
    session: SESSION,
    change: "alpha",
    start: null,
    branch: null,
    checkout: null,
    knobs: { concurrency_cap: 4, inline_high: "on", continue_fixes: "on", verify_depth: depth },
    narrowed: null,
    time: "2026-09-01T09:59:00Z",
  };
}

const arm = (slice: string): object => ({ kind: "arm", slice, session: SESSION, change: "alpha", wave: "wave-1", time: ARM_TIME });

function verifierRecord(slice: string, verdict: "pass" | "fail", time: string): object {
  return {
    time,
    host: "claude",
    session: SESSION,
    change: "alpha",
    slice,
    attempt: 1,
    role: "verifier",
    model: "opus",
    verdict,
    verdict_shape: "valid",
    escalated: false,
  };
}

const verifyRecheckPass = (slice: string, time: string): object => ({
  kind: "verify-recheck-pass",
  slice,
  session: SESSION,
  change: "alpha",
  commands: [{ command: "true", exit: 0 }],
  time,
});

const gateRecord = (verdict: "pass" | "fail", time: string): object => ({
  kind: "gate",
  wave: "wave-1",
  verdict,
  check: verdict === "pass" ? null : "npm test",
  session: SESSION,
  time,
});

type Seeded = Readonly<{ risk?: Risk; depth?: Depth; verdicts?: readonly object[]; gates?: readonly object[]; state?: string }>;

function seed(sandbox: StateSandbox, repository: Repository, { risk = "low", depth = "wave", verdicts = [], gates = [], state = WAVE_STATE }: Seeded): void {
  sandbox.seed({
    [repository.stateFile]: state,
    [repository.wavesFile]: jsonLines([waveRecord(risk, depth), ...gates]),
    [repository.verdictsFile]: jsonLines([arm("s1"), ...verdicts]),
  });
}

function inRepository<T>(use: (sandbox: StateSandbox, repository: Repository) => T): T {
  return withStateSandbox("workspace", (sandbox) => use(sandbox, repositoryIn(sandbox)));
}

function stateOf(sandbox: StateSandbox, repository: Repository): string {
  const state = sandbox.read(repository.stateFile);
  return state.kind === "file" ? state.content : "";
}

describe("oso-state recheck --verify runs a low-risk slice's own verify commands and records the pass", () => {
  const RECHECK = ["--session", SESSION, "recheck", "s1", "--verify", "true", "--verify", "test -f ok.txt"];

  test("every command exiting 0 records a verify-recheck pass naming the commands with their exit codes", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, {});
      writeFileSync(path.join(repository.directory, "ok.txt"), "");
      const rechecked = sandbox.run(CLI_SUBJECT, RECHECK, { cwd: repository.directory });
      assert.equal(rechecked.exit, 0, rechecked.stderr);
      const passes = linesOf(sandbox, repository.verdictsFile).filter((entry) => entry["kind"] === "verify-recheck-pass");
      assert.deepEqual(
        passes.map(({ slice, commands }) => ({ slice, commands })),
        [
          {
            slice: "s1",
            commands: [
              { command: "true", exit: 0 },
              { command: "test -f ok.txt", exit: 0 },
            ],
          },
        ],
      );
    });
  });

  test("one command exiting 1 records nothing and names that command with its exit code", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, {});
      const rechecked = sandbox.run(CLI_SUBJECT, RECHECK, { cwd: repository.directory });
      assert.equal(rechecked.exit, 1);
      assert.match(rechecked.stderr, /test -f ok\.txt exited 1/);
      assert.deepEqual(linesOf(sandbox, repository.verdictsFile).filter((entry) => entry["kind"] === "verify-recheck-pass"), []);
    });
  });

  test("a high-risk slice is refused and none of its commands runs", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, { risk: "high" });
      const refused = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck", "s1", "--verify", "touch ran.txt"], { cwd: repository.directory });
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /^oso-state: recheck refused: .*high risk/);
      assert.deepEqual(linesOf(sandbox, repository.verdictsFile).filter((entry) => entry["kind"] === "verify-recheck-pass"), []);
      assert.equal(sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck", "s1", "--verify", "test ! -f ran.txt"], { cwd: repository.directory }).exit, 1);
    });
  });

  test("a --verify with no command is a usage error", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, {});
      const refused = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "recheck", "s1", "--verify"], { cwd: repository.directory });
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /^usage: /);
    });
  });
});

describe("a member's green window under verify-depth", () => {
  const RECHECKED = [verifyRecheckPass("s1", "2026-09-01T10:05:00Z")];
  const PASSED = [verifierRecord("s1", "pass", "2026-09-01T10:05:00Z")];

  test("a low-risk member with a verify-recheck pass and no verifier opens its window under wave depth", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, { verdicts: RECHECKED });
      const allowed = sandbox.run(CLI_SUBJECT, NAMED_WINDOW, { cwd: repository.directory });
      assert.equal(allowed.exit, 0, allowed.stderr);
      assert.match(stateOf(sandbox, repository), /^green_slice=s1$/m);
    });
  });

  test("the same member is refused under slice depth", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, { depth: "slice", verdicts: RECHECKED });
      const refused = sandbox.run(CLI_SUBJECT, NAMED_WINDOW, { cwd: repository.directory });
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /no verifier record since its arm/);
      assert.equal(stateOf(sandbox, repository), WAVE_STATE);
    });
  });

  for (const depth of ["wave", "slice"] as const) {
    test(`a high-risk member with only a verify-recheck pass is refused under ${depth} depth`, () => {
      inRepository((sandbox, repository) => {
        seed(sandbox, repository, { risk: "high", depth, verdicts: RECHECKED });
        assert.equal(sandbox.run(CLI_SUBJECT, NAMED_WINDOW, { cwd: repository.directory }).exit, 1);
      });
    });

    test(`a high-risk member with its own verifier pass opens its window under ${depth} depth`, () => {
      inRepository((sandbox, repository) => {
        seed(sandbox, repository, { risk: "high", depth, verdicts: PASSED });
        assert.equal(sandbox.run(CLI_SUBJECT, NAMED_WINDOW, { cwd: repository.directory }).exit, 0);
      });
    });
  }

  test("a low-risk member with a recorded verifier fail and a later verify-recheck is still refused", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, { verdicts: [verifierRecord("s1", "fail", "2026-09-01T10:05:00Z"), verifyRecheckPass("s1", "2026-09-01T10:06:00Z")] });
      const refused = sandbox.run(CLI_SUBJECT, NAMED_WINDOW, { cwd: repository.directory });
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /the newest verifier record of slice s1 is fail/);
    });
  });

  test("a verify-recheck pass from before the member's newest arm marker does not count", () => {
    inRepository((sandbox, repository) => {
      sandbox.seed({
        [repository.stateFile]: WAVE_STATE,
        [repository.wavesFile]: jsonLines([waveRecord("low", "wave")]),
        [repository.verdictsFile]: jsonLines([arm("s1"), verifyRecheckPass("s1", "2026-09-01T10:01:00Z"), arm("s1")]),
      });
      assert.equal(sandbox.run(CLI_SUBJECT, NAMED_WINDOW, { cwd: repository.directory }).exit, 1);
    });
  });
});

describe("a member's merge is admitted by the same receipt", () => {
  function mergeVerdict(risk: "low" | "high", record: "recheck" | "none"): string {
    return withStateSandbox("workspace", (sandbox) => {
      const repository = seedWaveRepository(sandbox, { members: [{ slice: "s1", place: "main", files: ["base.txt"] }, { slice: "s2", place: "worktree", risk }], rechecked: record === "recheck" ? ["s2"] : [] });
      repository.setState(INTEGRATION_STATE);
      writeFiles(repository.worktreeOf("s2"), { "base.txt": "s2\n" });
      git(repository.worktreeOf("s2"), "commit", "-qam", "s2");
      writeFiles(repository.main, { "base.txt": "main\n" });
      git(repository.main, "commit", "-qam", "main side");
      spawnSync("git", ["-C", repository.main, "merge", "--no-edit", "oso/alpha/s2"], { encoding: "utf8" });
      const payload = JSON.stringify({
        session_id: WAVE_SESSION,
        cwd: repository.main,
        hook_event_name: "PreToolUse",
        tool_name: "Bash",
        tool_input: { command: "git commit --no-edit" },
      });
      return withHookEnvironment({ HOME: sandbox.home }, () => runGate(["pretooluse"], spawnedEnvelope(payload, process.env))).verdict.kind;
    });
  }

  test("a low-risk member's branch with a verify-recheck pass and no verifier is merged", () => {
    assert.notEqual(mergeVerdict("low", "recheck"), "deny");
  });

  test("a low-risk member's branch with no record at all is refused", () => {
    assert.equal(mergeVerdict("low", "none"), "deny");
  });

  test("a high-risk member's branch with only a verify-recheck pass is refused", () => {
    assert.equal(mergeVerdict("high", "recheck"), "deny");
  });
});

describe("a wave closes and the next wave starts only over its scripted gate", () => {
  const GATE_PASS = gateRecord("pass", "2026-09-01T10:30:00Z");
  const INTEGRATION_PASS = verifierRecord("wave-1", "pass", "2026-09-01T10:31:00Z");

  test("the closing sentinel is refused without a gate pass and leaves the state unchanged", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, {});
      const refused = sandbox.run(CLI_SUBJECT, CLOSING, { cwd: repository.directory });
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /^oso-state: set refused: wave-1 has no gate pass/);
      assert.equal(stateOf(sandbox, repository), WAVE_STATE);
    });
  });

  test("a newest gate fail is refused as no gate pass", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, { gates: [GATE_PASS, gateRecord("fail", "2026-09-01T10:40:00Z")], verdicts: [INTEGRATION_PASS] });
      assert.equal(sandbox.run(CLI_SUBJECT, CLOSING, { cwd: repository.directory }).exit, 1);
    });
  });

  test("a gate pass without a captured integration verifier pass is refused under wave depth", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, { gates: [GATE_PASS] });
      const refused = sandbox.run(CLI_SUBJECT, CLOSING, { cwd: repository.directory });
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /integration verifier/);
    });
  });

  test("a gate pass and a captured integration verifier pass close the wave under wave depth", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, { gates: [GATE_PASS], verdicts: [INTEGRATION_PASS] });
      const allowed = sandbox.run(CLI_SUBJECT, CLOSING, { cwd: repository.directory });
      assert.equal(allowed.exit, 0, allowed.stderr);
      assert.match(stateOf(sandbox, repository), /^verify_green=true$/m);
    });
  });

  test("a gate pass alone closes the wave under slice depth", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, { depth: "slice", gates: [GATE_PASS] });
      assert.equal(sandbox.run(CLI_SUBJECT, CLOSING, { cwd: repository.directory }).exit, 0);
    });
  });

  test("under slice depth a captured integration verifier fail still refuses the close", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, { depth: "slice", gates: [GATE_PASS], verdicts: [arm("wave-1"), verifierRecord("wave-1", "fail", "2026-09-01T10:31:00Z")] });
      const refused = sandbox.run(CLI_SUBJECT, CLOSING, { cwd: repository.directory });
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /the newest verifier record of slice wave-1 is fail/);
      assert.equal(stateOf(sandbox, repository), WAVE_STATE);
    });
  });

  test("under slice depth a close with no integration record is allowed and logged unreceipted", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, { depth: "slice", gates: [GATE_PASS] });
      assert.equal(sandbox.run(CLI_SUBJECT, CLOSING, { cwd: repository.directory }).exit, 0);
      assert.equal(sandbox.eventLogLines().filter((line) => line.includes('"event":"verify-green-unreceipted"')).length, 1);
    });
  });

  test("the next wave start is refused until the newest started wave has a gate pass", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, {});
      const next = ["--session", SESSION, "wave", "start", "wave-2", "--change", "alpha", "s2=low@worktree"];
      const refused = sandbox.run(CLI_SUBJECT, next, { cwd: repository.directory });
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /^oso-state: wave start refused: wave-1 has no gate pass/);
      assert.equal(sandbox.run(CLI_SUBJECT, ["--session", SESSION, "gate", "wave-1", "pass", "none"], { cwd: repository.directory }).exit, 0);
      const started = sandbox.run(CLI_SUBJECT, next, { cwd: repository.directory });
      assert.equal(started.exit, 0, started.stderr);
    });
  });

  test("restarting the newest wave under its own name needs no gate", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, {});
      const again = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "wave", "start", "wave-1", "--change", "alpha", "s1=low@main:a.ts"], { cwd: repository.directory });
      assert.equal(again.exit, 0, again.stderr);
    });
  });
});

describe("oso-state report names the tier the integration verifier launches on", () => {
  const NORMAL_ROLES = "model_profile=normal\napplier.tier=default\nverifier.tier=default\njudges.tier=strong\nunattended.doom_loop=ask\n";

  function reportedTier(sandbox: StateSandbox, repository: Repository, risk: "low" | "high"): unknown {
    const key = path.basename(repository.stateFile, ".state");
    sandbox.seed({ [`${STATE_ROOT_THESE_TESTS_SPELL}/profiles/${key}.profile`]: NORMAL_ROLES });
    const launched = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "applier-launch", "s1", "vendor-large-model", "default", risk], { cwd: repository.directory });
    assert.equal(launched.exit, 0, launched.stderr);
    const report = sandbox.run(CLI_SUBJECT, ["report", "--json"], { cwd: repository.directory });
    assert.equal(report.exit, 0, report.stderr);
    return (JSON.parse(report.stdout) as Record<string, unknown>)["integration_verifier_tier"];
  }

  test("a high-risk applier on a model not named opus routes the tier to strong", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, { risk: "high" });
      assert.equal(reportedTier(sandbox, repository, "high"), "strong");
    });
  });

  test("a low-risk applier on that model leaves it at default", () => {
    inRepository((sandbox, repository) => {
      seed(sandbox, repository, {});
      assert.equal(reportedTier(sandbox, repository, "low"), "default");
    });
  });
});
