import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { readWaveLog } from "../../src/verdict/wave.ts";
import {
  EVENTS_LOG,
  REPOSITORY_RUNS_DIR,
  STATE_FILE,
  STATE_ROOT_THESE_TESTS_SPELL,
  type StateSandbox,
  withStateSandbox,
} from "../support/state-sandbox.ts";
import { CLI_SUBJECT, linesOf, osoInSession } from "../support/state-cli.ts";

const VERDICTS_LOG = `${REPOSITORY_RUNS_DIR}/verdicts.jsonl`;
const WAVES_LOG = `${REPOSITORY_RUNS_DIR}/waves.jsonl`;
const PROFILE_MIRROR = `${STATE_ROOT_THESE_TESTS_SPELL}/profiles/{repo}.profile`;
const NORMAL_ROLES = "model_profile=normal\napplier.tier=default\nverifier.tier=default\njudges.tier=strong\nunattended.doom_loop=ask\n";
const SESSION = "ses-wave";

function oso(sandbox: StateSandbox, ...args: string[]) {
  return osoInSession(sandbox, SESSION, ...args);
}

function startWave(sandbox: StateSandbox, ...slices: string[]) {
  return oso(sandbox, "wave", "start", "wave-1", ...slices);
}

function gitIn(directory: string, ...argv: string[]): string {
  return spawnSync("git", ["-C", directory, ...argv], { encoding: "utf8" }).stdout.trim();
}

function repositoryWavesFile(repository: string): string {
  const commonDirectory = gitIn(repository, "rev-parse", "--path-format=absolute", "--git-common-dir");
  const key = createHash("sha256").update(commonDirectory).digest("hex");
  return `${STATE_ROOT_THESE_TESTS_SPELL}/runs/${key}/waves.jsonl`;
}

describe("oso-state wave start", () => {
  test("records the wave's slices with their risk and one arm marker per slice nested in the wave", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: "mode=plan\nactive_slice=wave-1\nverify_green=false\nauto_change=alpha\n" });
      const started = startWave(sandbox, "s1=low", "s2=high", "s3=low");
      assert.equal(started.exit, 0, started.stderr);
      const [wave, ...rest] = linesOf(sandbox, WAVES_LOG);
      assert.deepEqual(rest, []);
      const { time, ...named } = wave ?? {};
      assert.deepEqual(named, {
        kind: "wave",
        wave: "wave-1",
        slices: [
          { slice: "s1", risk: "low", place: "worktree", files: [] },
          { slice: "s2", risk: "high", place: "worktree", files: [] },
          { slice: "s3", risk: "low", place: "worktree", files: [] },
        ],
        generated: [],
        session: SESSION,
        change: "alpha",
        start: null,
        branch: null,
        knobs: { concurrency_cap: 4, inline_high: "on", continue_fixes: "on" },
      });
      const markers = linesOf(sandbox, VERDICTS_LOG).map(({ time: _time, ...marker }) => marker);
      assert.deepEqual(
        markers,
        ["s1", "s2", "s3"].map((slice) => ({ kind: "arm", slice, session: SESSION, change: "alpha", wave: "wave-1" })),
      );
    });
  });

  test("records the main checkout's HEAD sha and its branch as the wave's start and branch", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = sandbox.seedGitRepository("project");
      const started = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "wave", "start", "wave-1", "s1=low"], { cwd: repository });
      assert.equal(started.exit, 0, started.stderr);
      const [wave] = linesOf(sandbox, repositoryWavesFile(repository));
      assert.equal(wave?.["start"], gitIn(repository, "rev-parse", "HEAD"));
      assert.equal(wave?.["branch"], gitIn(repository, "symbolic-ref", "--short", "HEAD"));
    });
  });

  test("records the HEAD sha as start and a null branch when the main checkout is detached, and never refuses", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = sandbox.seedGitRepository("project");
      gitIn(repository, "checkout", "--detach", "-q");
      const started = sandbox.run(CLI_SUBJECT, ["--session", SESSION, "wave", "start", "wave-1", "s1=low"], { cwd: repository });
      assert.equal(started.exit, 0, started.stderr);
      const [wave] = linesOf(sandbox, repositoryWavesFile(repository));
      assert.equal(wave?.["start"], gitIn(repository, "rev-parse", "HEAD"));
      assert.equal(wave?.["branch"], null);
    });
  });

  test("reads a wave record written before start and branch were recorded as null", () => {
    withStateSandbox("workspace", (sandbox) => {
      const legacy = path.join(sandbox.root, "waves.jsonl");
      const record = { kind: "wave", wave: "wave-1", slices: [{ slice: "s1", risk: "low" }], session: SESSION, change: "alpha", time: "2026-09-01T10:00:00Z" };
      writeFileSync(legacy, `${JSON.stringify(record)}\n`);
      const [wave] = readWaveLog(legacy).waves;
      assert.equal(wave?.wave, "wave-1");
      assert.equal(wave?.start, null);
      assert.equal(wave?.branch, null);
    });
  });

  test("is refused for a missing slice list, a bad risk, a repeated slice or a bad name, and writes nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      const none = startWave(sandbox);
      assert.equal(none.exit, 1);
      assert.match(none.stderr, /wave start refused: /);
      const badRisk = startWave(sandbox, "s1=medium");
      assert.equal(badRisk.exit, 1);
      assert.equal(badRisk.stderr, "oso-state: wave start refused: s1=medium is not <slice>=<low|high>[@<main|worktree>[:<file>,...]]\n");
      const colon = startWave(sandbox, "s:1=low");
      assert.equal(colon.exit, 1);
      assert.equal(colon.stderr, "oso-state: wave start refused: s:1=low is not <slice>=<low|high>[@<main|worktree>[:<file>,...]]\n");
      const repeated = startWave(sandbox, "s1=low", "s1=high");
      assert.equal(repeated.exit, 1);
      assert.equal(repeated.stderr, "oso-state: wave start refused: slice s1 is listed twice\n");
      assert.deepEqual(sandbox.read(WAVES_LOG), { kind: "absent" });
      assert.deepEqual(sandbox.read(VERDICTS_LOG), { kind: "absent" });
    });
  });
});

describe("oso-state wave start places each member in the main checkout or a worktree", () => {
  test("records each member's place and planned files with the main checkout's HEAD as the wave start, and reads them back", () => {
    withStateSandbox("workspace", (sandbox) => {
      const repository = sandbox.seedGitRepository("project");
      const started = sandbox.run(
        CLI_SUBJECT,
        ["--session", SESSION, "wave", "start", "wave-1", "s1=high@main:core/src/a.ts,core/src/b.ts", "s2=low@worktree:core/src/c.ts"],
        { cwd: repository },
      );
      assert.equal(started.exit, 0, started.stderr);
      const [wave] = readWaveLog(path.join(sandbox.home, repositoryWavesFile(repository))).waves;
      assert.deepEqual(wave?.slices, [
        { slice: "s1", risk: "high", place: "main", files: ["core/src/a.ts", "core/src/b.ts"] },
        { slice: "s2", risk: "low", place: "worktree", files: ["core/src/c.ts"] },
      ]);
      assert.equal(wave?.start, gitIn(repository, "rev-parse", "HEAD"));
    });
  });

  test("arms a width-1 wave of one main member as a wave", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: "mode=plan\nactive_slice=wave-1\nverify_green=false\nauto_change=alpha\n" });
      const started = startWave(sandbox, "s1=low@main:core/src/a.ts");
      assert.equal(started.exit, 0, started.stderr);
      assert.deepEqual(
        linesOf(sandbox, WAVES_LOG).map((entry) => entry["slices"]),
        [[{ slice: "s1", risk: "low", place: "main", files: ["core/src/a.ts"] }]],
      );
      assert.deepEqual(
        linesOf(sandbox, VERDICTS_LOG).map(({ kind, slice, wave }) => ({ kind, slice, wave })),
        [{ kind: "arm", slice: "s1", wave: "wave-1" }],
      );
    });
  });

  test("refuses two main members planning the same source file, and records nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      const refused = startWave(sandbox, "s1=low@main:core/src/a.ts", "s2=high@main:core/src/b.ts,./core/src/a.ts");
      assert.equal(refused.exit, 1);
      assert.equal(
        refused.stderr,
        "oso-state: wave start refused: slices s1 and s2 are both placed main and both plan core/src/a.ts\n",
      );
      assert.deepEqual(sandbox.read(WAVES_LOG), { kind: "absent" });
      assert.deepEqual(sandbox.read(VERDICTS_LOG), { kind: "absent" });
    });
  });

  test("counts no declared generated output as an overlap, and no overlap between a main and a worktree member", () => {
    withStateSandbox("workspace", (sandbox) => {
      const started = startWave(
        sandbox,
        "--generated",
        "plugin/dist/**",
        "--generated",
        "bootstrap/oso.js",
        "s1=low@main:core/src/a.ts,plugin/dist/oso-state.js,bootstrap/oso.js",
        "s2=low@main:core/src/b.ts,plugin/dist/oso-state.js,bootstrap/oso.js",
        "s3=low@worktree:core/src/a.ts",
      );
      assert.equal(started.exit, 0, started.stderr);
    });
  });

  test("refuses a main member planning package.json or a lockfile, and records nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      for (const file of ["package.json", "package-lock.json", "core/package.json"]) {
        const refused = startWave(sandbox, `s1=low@main:core/src/a.ts,${file}`);
        assert.equal(refused.exit, 1);
        assert.equal(
          refused.stderr,
          `oso-state: wave start refused: slice s1 is placed main and plans ${file}, which only a worktree member may touch\n`,
        );
      }
      assert.deepEqual(sandbox.read(WAVES_LOG), { kind: "absent" });
      assert.equal(startWave(sandbox, "s1=low@worktree:package.json,package-lock.json").exit, 0);
    });
  });

  test("refuses a malformed placement", () => {
    withStateSandbox("workspace", (sandbox) => {
      for (const pair of ["s1=low@shared:a.ts", "s1=low@main:a.ts,,b.ts", "s1=low@main:"]) {
        const refused = startWave(sandbox, pair);
        assert.equal(refused.exit, 1);
        assert.equal(refused.stderr, `oso-state: wave start refused: ${pair} is not <slice>=<low|high>[@<main|worktree>[:<file>,...]]\n`);
      }
      assert.equal(startWave(sandbox, "s1=low", "--generated").exit, 1);
      assert.deepEqual(sandbox.read(WAVES_LOG), { kind: "absent" });
    });
  });

  test("reads an old-format member as a worktree member with no planned files", () => {
    withStateSandbox("workspace", (sandbox) => {
      const legacy = path.join(sandbox.root, "waves.jsonl");
      const record = { kind: "wave", wave: "wave-1", slices: [{ slice: "S1", risk: "high" }], session: SESSION, change: "alpha", start: null, branch: null, time: "2026-09-01T10:00:00Z" };
      writeFileSync(legacy, `${JSON.stringify(record)}\n`);
      const [wave] = readWaveLog(legacy).waves;
      assert.deepEqual(wave?.slices, [{ slice: "S1", risk: "high", place: "worktree", files: [] }]);
    });
  });
});

describe("oso-state wave files widens a main member's planned files", () => {
  const MEMBERS = ["--generated", "plugin/dist/**", "s1=low@main:core/src/a.ts", "s2=low@main:core/src/b.ts", "s3=low@worktree:core/src/c.ts"];

  function membersOf(sandbox: StateSandbox) {
    return readWaveLog(path.join(sandbox.home, WAVES_LOG.replace("{repo}", sandbox.repositoryKey))).waves.at(-1)?.slices;
  }

  test("records the declared generated outputs on the wave", () => {
    withStateSandbox("workspace", (sandbox) => {
      assert.equal(startWave(sandbox, ...MEMBERS).exit, 0);
      assert.deepEqual(linesOf(sandbox, WAVES_LOG)[0]?.["generated"], ["plugin/dist/**"]);
    });
  });

  test("appends a file no other main member plans, and the wave reads back the widened set", () => {
    withStateSandbox("workspace", (sandbox) => {
      assert.equal(startWave(sandbox, ...MEMBERS).exit, 0);
      const widened = oso(sandbox, "wave", "files", "wave-1", "s1", "core/src/d.ts", "./core/src/a.ts", "plugin/dist/gate.js");
      assert.equal(widened.exit, 0, widened.stderr);
      assert.deepEqual(membersOf(sandbox)?.[0], { slice: "s1", risk: "low", place: "main", files: ["core/src/a.ts", "core/src/d.ts", "plugin/dist/gate.js"] });
    });
  });

  test("refuses a file another main member plans, and records nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      assert.equal(startWave(sandbox, ...MEMBERS).exit, 0);
      const refused = oso(sandbox, "wave", "files", "wave-1", "s1", "core/src/b.ts");
      assert.equal(refused.exit, 1);
      assert.equal(refused.stderr, "oso-state: wave files refused: slices s1 and s2 are both placed main and both plan core/src/b.ts\n");
      assert.equal(linesOf(sandbox, WAVES_LOG).length, 1);
    });
  });

  test("refuses a worktree member, a slice outside the wave, an unstarted wave and an empty file list", () => {
    withStateSandbox("workspace", (sandbox) => {
      assert.equal(startWave(sandbox, ...MEMBERS).exit, 0);
      assert.match(oso(sandbox, "wave", "files", "wave-1", "s3", "core/src/e.ts").stderr, /slice s3 is placed in a worktree/);
      assert.match(oso(sandbox, "wave", "files", "wave-1", "s9", "core/src/e.ts").stderr, /slice s9 is not in wave-1/);
      assert.match(oso(sandbox, "wave", "files", "wave-2", "s1", "core/src/e.ts").stderr, /no wave-2 was started/);
      assert.equal(oso(sandbox, "wave", "files", "wave-1", "s1").exit, 1);
      assert.equal(linesOf(sandbox, WAVES_LOG).length, 1);
    });
  });
});

describe("oso-state launch-token", () => {
  test("registers a batch token of up to 3 low-risk wave slices and a solo token for a high-risk one", () => {
    withStateSandbox("workspace", (sandbox) => {
      startWave(sandbox, "s1=low", "s2=low", "s3=low", "s4=high");
      assert.equal(oso(sandbox, "launch-token", "wave-1", "tok-a", "s1", "s2", "s3").exit, 0);
      assert.equal(oso(sandbox, "launch-token", "wave-1", "tok-b", "s4").exit, 0);
      const tokens = linesOf(sandbox, WAVES_LOG)
        .filter((entry) => entry["kind"] === "token")
        .map(({ time, ...named }) => named);
      assert.deepEqual(tokens, [
        { kind: "token", wave: "wave-1", token: "tok-a", slices: ["s1", "s2", "s3"], session: SESSION },
        { kind: "token", wave: "wave-1", token: "tok-b", slices: ["s4"], session: SESSION },
      ]);
    });
  });

  test("refuses a batch token naming a high-risk slice", () => {
    withStateSandbox("workspace", (sandbox) => {
      startWave(sandbox, "s1=low", "s2=high");
      const refused = oso(sandbox, "launch-token", "wave-1", "tok-a", "s1", "s2");
      assert.equal(refused.exit, 1);
      assert.equal(refused.stderr, "oso-state: launch-token refused: slice s2 is high risk and is verified solo\n");
      assert.equal(linesOf(sandbox, WAVES_LOG).filter((entry) => entry["kind"] === "token").length, 0);
    });
  });

  test("refuses a token name the capture grammar cannot read", () => {
    withStateSandbox("workspace", (sandbox) => {
      startWave(sandbox, "s1=low", "s2=low");
      const refused = oso(sandbox, "launch-token", "wave-1", "w1:batch", "s1", "s2");
      assert.equal(refused.exit, 1);
      assert.equal(refused.stderr, "oso-state: launch-token refused: w1:batch is not a token name\n");
      assert.equal(linesOf(sandbox, WAVES_LOG).filter((entry) => entry["kind"] === "token").length, 0);
    });
  });

  test("refuses a batch token with 4 ids", () => {
    withStateSandbox("workspace", (sandbox) => {
      startWave(sandbox, "s1=low", "s2=low", "s3=low", "s4=low");
      const refused = oso(sandbox, "launch-token", "wave-1", "tok-a", "s1", "s2", "s3", "s4");
      assert.equal(refused.exit, 1);
      assert.equal(refused.stderr, "oso-state: launch-token refused: a batch holds at most 3 slices, not 4\n");
      assert.equal(linesOf(sandbox, WAVES_LOG).filter((entry) => entry["kind"] === "token").length, 0);
    });
  });

  test("refuses an id outside the armed wave, an unknown wave, a repeated id, a repeated token and no ids", () => {
    withStateSandbox("workspace", (sandbox) => {
      startWave(sandbox, "s1=low", "s2=low");
      assert.equal(
        oso(sandbox, "launch-token", "wave-1", "tok-a", "s9").stderr,
        "oso-state: launch-token refused: slice s9 is not in wave-1\n",
      );
      assert.equal(
        oso(sandbox, "launch-token", "wave-7", "tok-a", "s1").stderr,
        "oso-state: launch-token refused: no wave-7 was started\n",
      );
      assert.equal(
        oso(sandbox, "launch-token", "wave-1", "tok-a", "s1", "s1").stderr,
        "oso-state: launch-token refused: slice s1 is listed twice\n",
      );
      assert.equal(oso(sandbox, "launch-token", "wave-1", "tok-a", "s1").exit, 0);
      assert.equal(
        oso(sandbox, "launch-token", "wave-1", "tok-a", "s2").stderr,
        "oso-state: launch-token refused: token tok-a is already registered\n",
      );
      assert.equal(oso(sandbox, "launch-token", "wave-1", "tok-b").exit, 1);
      assert.equal(linesOf(sandbox, WAVES_LOG).filter((entry) => entry["kind"] === "token").length, 1);
    });
  });
});

describe("oso-state gate", () => {
  const gates = (sandbox: StateSandbox) =>
    linesOf(sandbox, WAVES_LOG)
      .filter((entry) => entry["kind"] === "gate")
      .map(({ time, ...named }) => named);

  test("records a passing and a failing verdict of a started wave, and logs the failing check as an integration red", () => {
    withStateSandbox("workspace", (sandbox) => {
      startWave(sandbox, "s1=low", "s2=high");
      assert.equal(oso(sandbox, "gate", "wave-1", "fail", "npm test -- s2").exit, 0);
      assert.equal(oso(sandbox, "gate", "wave-1", "pass", "none").exit, 0);
      assert.deepEqual(gates(sandbox), [
        { kind: "gate", wave: "wave-1", verdict: "fail", check: "npm test -- s2", session: SESSION },
        { kind: "gate", wave: "wave-1", verdict: "pass", check: null, session: SESSION },
      ]);
      const reds = linesOf(sandbox, EVENTS_LOG).filter((entry) => entry["event"] === "integration-red");
      assert.deepEqual(
        reds.map(({ command, session }) => ({ command, session })),
        [{ command: "npm test -- s2", session: SESSION }],
      );
    });
  });

  test("refuses any verdict but pass or fail, an unstarted wave and a check that contradicts the verdict, and writes nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      startWave(sandbox, "s1=low");
      const refusals = [
        [["wave-1", "green", "none"], "oso-state: gate refused: green is not pass or fail\n"],
        [["wave-1", "PASS", "none"], "oso-state: gate refused: PASS is not pass or fail\n"],
        [["wave-7", "pass", "none"], "oso-state: gate refused: no wave-7 was started\n"],
        [["wave-1", "pass", "npm test"], "oso-state: gate refused: a passing gate names no failing check, only none\n"],
        [["wave-1", "fail", "none"], "oso-state: gate refused: a failing gate names the check that failed\n"],
        [["wave-1", "fail", ""], "oso-state: gate refused: a failing gate names the check that failed\n"],
      ] as const;
      for (const [args, stderr] of refusals) {
        const refused = oso(sandbox, "gate", ...args);
        assert.equal(refused.exit, 1);
        assert.equal(refused.stderr, stderr);
      }
      assert.equal(oso(sandbox, "gate", "wave-1", "pass").exit, 1);
      assert.deepEqual(gates(sandbox), []);
      assert.equal(linesOf(sandbox, EVENTS_LOG).filter((entry) => entry["event"] === "integration-red").length, 0);
    });
  });
});

describe("oso-state wave start holds a wave to the model profile's concurrency cap", () => {
  test("a wave wider than the profile's cap is refused, naming the cap and the profile key, and records nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [PROFILE_MIRROR]: `${NORMAL_ROLES}knobs.concurrency_cap=2\nknobs.inline_high=off\n` });
      const refused = startWave(sandbox, "s1=low", "s2=low", "s3=high");
      assert.equal(refused.exit, 1);
      assert.equal(
        refused.stderr,
        "oso-state: wave start refused: a wave of 3 slices is wider than the concurrency cap of 2 the model profile sets as knobs.concurrency_cap\n",
      );
      assert.deepEqual(sandbox.read(WAVES_LOG), { kind: "absent" });
      assert.deepEqual(sandbox.read(VERDICTS_LOG), { kind: "absent" });
    });
  });

  test("a wave at the cap is accepted and records the knobs in effect", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [PROFILE_MIRROR]: `${NORMAL_ROLES}knobs.concurrency_cap=2\nknobs.inline_high=off\n` });
      const started = startWave(sandbox, "s1=low", "s2=high");
      assert.equal(started.exit, 0, started.stderr);
      assert.deepEqual(
        linesOf(sandbox, WAVES_LOG).map((entry) => entry["knobs"]),
        [{ concurrency_cap: 2, inline_high: "off", continue_fixes: "on" }],
      );
    });
  });

  test("with no mirror the cap is its default of 4: four slices start and five are refused", () => {
    withStateSandbox("workspace", (sandbox) => {
      const refused = startWave(sandbox, "s1=low", "s2=low", "s3=low", "s4=low", "s5=low");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /a wave of 5 slices is wider than the concurrency cap of 4 the model profile sets as knobs\.concurrency_cap/);
      const started = startWave(sandbox, "s1=low", "s2=low", "s3=low", "s4=low");
      assert.equal(started.exit, 0, started.stderr);
    });
  });

  test("a wave record written before the knobs were recorded reads with no knobs", () => {
    withStateSandbox("workspace", (sandbox) => {
      const legacy = path.join(sandbox.root, "waves.jsonl");
      const record = { kind: "wave", wave: "wave-1", slices: [{ slice: "s1", risk: "low" }], session: SESSION, change: "alpha", time: "2026-09-01T10:00:00Z" };
      writeFileSync(legacy, `${JSON.stringify(record)}\n`);
      const [wave] = readWaveLog(legacy).waves;
      assert.equal(wave?.wave, "wave-1");
      assert.equal(wave?.knobs, null);
    });
  });
});

describe("oso-state mark inside a wave", () => {
  test("a mark naming slice A is counted for A and never against slice B", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [STATE_FILE]: "mode=plan\nactive_slice=wave-1\nverify_green=false\nauto_change=alpha\n" });
      startWave(sandbox, "s1=low", "s2=low");
      assert.equal(oso(sandbox, "mark", "empty-result", "s1").exit, 0);
      assert.equal(oso(sandbox, "mark", "diagnosed", "s1").exit, 0);
      const markers = linesOf(sandbox, VERDICTS_LOG).filter((entry) => entry["kind"] !== "arm");
      assert.deepEqual(
        markers.map(({ time, ...named }) => named),
        [
          { kind: "empty-result", slice: "s1", session: SESSION, change: "alpha" },
          { kind: "diagnosed", slice: "s1", session: SESSION, change: "alpha" },
        ],
      );
    });
  });

  test("a slice id outside the wave is refused and writes no marker", () => {
    withStateSandbox("workspace", (sandbox) => {
      startWave(sandbox, "s1=low");
      const refused = oso(sandbox, "mark", "diagnosed", "s9");
      assert.equal(refused.exit, 1);
      assert.equal(refused.stderr, "oso-state: mark diagnosed refused: slice s9 is not in the armed wave\n");
      assert.equal(linesOf(sandbox, VERDICTS_LOG).filter((entry) => entry["kind"] !== "arm").length, 0);
    });
  });
});
