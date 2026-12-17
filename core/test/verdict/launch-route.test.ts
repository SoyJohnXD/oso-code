import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  REPOSITORY_RUNS_DIR,
  STATE_ROOT_THESE_TESTS_SPELL,
  type StateSandbox,
  withStateSandbox,
} from "../support/state-sandbox.ts";
import { CLI_SUBJECT, linesOf, osoInSession } from "../support/state-cli.ts";

const VERDICTS_LOG = `${REPOSITORY_RUNS_DIR}/verdicts.jsonl`;
const LAUNCHES_LOG = `${REPOSITORY_RUNS_DIR}/launches.jsonl`;
const SESSION = "ses-route";
const PROFILE_MIRROR = `${STATE_ROOT_THESE_TESTS_SPELL}/profiles/{repo}.profile`;
const NORMAL_ROLES = "model_profile=normal\napplier.tier=default\nverifier.tier=default\njudges.tier=strong\nunattended.doom_loop=ask\n";
const APPLIER_LAUNCH_USAGE_LINE =
  "       oso-state [--session <id>] applier-launch <slice> <model> <effort> <risk> [inline|fresh|continued] [child]\n";
const APPLIER_DONE_USAGE_LINE =
  "       oso-state [--session <id>] applier-done <slice> <child> <done|blocked|empty>\n";

function oso(sandbox: StateSandbox, ...args: string[]) {
  return osoInSession(sandbox, SESSION, ...args);
}

function untimed(sandbox: StateSandbox): Record<string, unknown>[] {
  return linesOf(sandbox, LAUNCHES_LOG).map(({ time, ...named }) => named);
}

function reportJson(sandbox: StateSandbox): Record<string, unknown> {
  return JSON.parse(sandbox.run(CLI_SUBJECT, ["report", "--json"]).stdout) as Record<string, unknown>;
}

function appendFirstVerdict(sandbox: StateSandbox, slice: string, verdict: "pass" | "fail"): void {
  const current = sandbox.read(VERDICTS_LOG);
  const existing = current.kind === "file" ? current.content : "";
  const record = {
    time: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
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
  sandbox.seed({ [VERDICTS_LOG]: `${existing}${JSON.stringify(record)}\n` });
}

describe("oso-state applier-launch records the route a launch took", () => {
  test("a six-argument launch records its route and child, and the four-argument form records the fresh route with no child", () => {
    withStateSandbox("workspace", (sandbox) => {
      assert.equal(oso(sandbox, "set", "auto_change=alpha").exit, 0);
      assert.equal(oso(sandbox, "applier-launch", "s1", "opus", "high", "high", "continued", "agent-7").exit, 0);
      assert.equal(oso(sandbox, "applier-launch", "s2", "haiku", "low", "low").exit, 0);
      assert.equal(oso(sandbox, "applier-launch", "s3", "claude-opus-5-5", "default", "high", "inline").exit, 0);
      assert.deepEqual(untimed(sandbox), [
        { kind: "launch", slice: "s1", model: "opus", effort: "high", risk: "high", change: "alpha", session: SESSION, route: "continued", child: "agent-7" },
        { kind: "launch", slice: "s2", model: "haiku", effort: "low", risk: "low", change: "alpha", session: SESSION, route: "fresh", child: null },
        { kind: "launch", slice: "s3", model: "claude-opus-5-5", effort: "default", risk: "high", change: "alpha", session: SESSION, route: "inline", child: null },
      ]);
    });
  });

  test("a continued launch without a child, an unknown or retired route or a bad child id is refused with the usage text and writes nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      const malformed = [
        ["s1", "opus", "high", "high", "continued"],
        ["s1", "opus", "high", "high", "resumed", "agent-7"],
        ["s1", "opus", "high", "high", "piece"],
        ["s1", "opus", "high", "high", "fresh", "--files", "a.ts"],
        ["s1", "opus", "high", "high", "fresh", "agent:7"],
        ["s1", "opus", "high", "high", "fresh", "agent-7", "extra"],
      ];
      for (const args of malformed) {
        const refused = oso(sandbox, "applier-launch", ...args);
        assert.equal(refused.exit, 1, `applier-launch ${args.join(" ")} should exit 1`);
        assert.ok(refused.stderr.includes(APPLIER_LAUNCH_USAGE_LINE), refused.stderr);
      }
      assert.deepEqual(sandbox.read(LAUNCHES_LOG), { kind: "absent" });
    });
  });
});

describe("oso-state applier-launch holds a launch to the model profile's knobs", () => {
  test("inline_high=off refuses a high inline launch and still records a low inline launch and a high fresh one", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [PROFILE_MIRROR]: `${NORMAL_ROLES}knobs.inline_high=off\n` });
      const refused = oso(sandbox, "applier-launch", "s1", "claude-opus-5-5", "default", "high", "inline");
      assert.equal(refused.exit, 1);
      assert.equal(
        refused.stderr,
        "oso-state: applier-launch refused: knobs.inline_high=off in the model profile sends every high-risk slice to an applier — launch s1 fresh\n",
      );
      assert.deepEqual(sandbox.read(LAUNCHES_LOG), { kind: "absent" });
      assert.equal(oso(sandbox, "applier-launch", "s2", "claude-opus-5-5", "default", "low", "inline").exit, 0);
      assert.equal(oso(sandbox, "applier-launch", "s1", "opus", "high", "high", "fresh", "agent-1").exit, 0);
      assert.deepEqual(
        untimed(sandbox).map(({ slice, route }) => ({ slice, route })),
        [
          { slice: "s2", route: "inline" },
          { slice: "s1", route: "fresh" },
        ],
      );
    });
  });

  test("continue_fixes=off refuses a continued launch and says to launch fresh", () => {
    withStateSandbox("workspace", (sandbox) => {
      sandbox.seed({ [PROFILE_MIRROR]: `${NORMAL_ROLES}knobs.continue_fixes=off\n` });
      const refused = oso(sandbox, "applier-launch", "s1", "opus", "high", "high", "continued", "agent-7");
      assert.equal(refused.exit, 1);
      assert.equal(
        refused.stderr,
        "oso-state: applier-launch refused: knobs.continue_fixes=off in the model profile makes every fix round a fresh launch — launch s1 fresh rather than continuing agent-7\n",
      );
      assert.deepEqual(sandbox.read(LAUNCHES_LOG), { kind: "absent" });
      assert.equal(oso(sandbox, "applier-launch", "s1", "claude-opus-5-5", "default", "high", "inline").exit, 0);
    });
  });
});

describe("oso-state applier-done records a read applier report", () => {
  test("records the slice, the child and the outcome, with or without --session", () => {
    withStateSandbox("workspace", (sandbox) => {
      assert.equal(oso(sandbox, "set", "auto_change=alpha").exit, 0);
      assert.equal(oso(sandbox, "applier-done", "s1", "agent-7", "blocked").exit, 0);
      assert.equal(sandbox.run(CLI_SUBJECT, ["applier-done", "s2", "ses_abc", "empty"]).exit, 0);
      assert.deepEqual(untimed(sandbox), [
        { kind: "applier-done", slice: "s1", child: "agent-7", outcome: "blocked", change: "alpha", session: SESSION },
        { kind: "applier-done", slice: "s2", child: "ses_abc", outcome: "empty", change: "alpha", session: null },
      ]);
    });
  });

  test("an unknown outcome, a missing child or an extra argument is refused with the usage text and writes nothing", () => {
    withStateSandbox("workspace", (sandbox) => {
      const malformed = [
        ["s1", "agent-7", "finished"],
        ["s1", "done"],
        ["s1", "agent-7", "done", "extra"],
      ];
      for (const args of malformed) {
        const refused = oso(sandbox, "applier-done", ...args);
        assert.equal(refused.exit, 1, `applier-done ${args.join(" ")} should exit 1`);
        assert.ok(refused.stderr.includes(APPLIER_DONE_USAGE_LINE), refused.stderr);
      }
      assert.deepEqual(sandbox.read(LAUNCHES_LOG), { kind: "absent" });
    });
  });
});

describe("oso-state report attributes launches by route and lists the unread ones", () => {
  test("counts launches and first-fail per route, the done records counting as no launch", () => {
    withStateSandbox("workspace", (sandbox) => {
      oso(sandbox, "set", "auto_change=alpha");
      oso(sandbox, "set", "active_slice=s1", "verify_green=false");
      oso(sandbox, "applier-launch", "s1", "haiku", "low", "low", "fresh", "agent-1");
      oso(sandbox, "applier-done", "s1", "agent-1", "done");
      oso(sandbox, "set", "active_slice=s2", "verify_green=false");
      oso(sandbox, "applier-launch", "s2", "claude-opus-5-5", "default", "high", "inline");
      appendFirstVerdict(sandbox, "s1", "fail");
      appendFirstVerdict(sandbox, "s2", "pass");

      assert.deepEqual(reportJson(sandbox)["launches_by_route"], [
        { route: "inline", launches: 1, slices: 1, first_fail_slices: 0, first_fail_rate_percent: 0 },
        { route: "fresh", launches: 1, slices: 1, first_fail_slices: 1, first_fail_rate_percent: 100 },
        { route: "continued", launches: 0, slices: 0, first_fail_slices: 0, first_fail_rate_percent: null },
      ]);
      const table = sandbox.run(CLI_SUBJECT, ["report"]).stdout;
      assert.match(table, /^launches by route\s+inline: 1 launch, 0\.0 % first-fail \(0 of 1 slices\)$/m);
      assert.match(table, /^\s+fresh: 1 launch, 100\.0 % first-fail \(1 of 1 slices\)$/m);
      assert.match(table, /^\s+continued: 0 launches, no first verdict$/m);
    });
  });

  test("a launch with no applier-done reads as pending until its done is written, and an inline launch is never pending", () => {
    withStateSandbox("workspace", (sandbox) => {
      oso(sandbox, "set", "auto_change=alpha", "active_slice=s1", "verify_green=false");
      oso(sandbox, "applier-launch", "s1", "opus", "high", "high", "fresh", "agent-1");
      oso(sandbox, "applier-done", "s1", "agent-1", "done");
      oso(sandbox, "applier-launch", "s1", "opus", "high", "high", "continued", "agent-1");
      oso(sandbox, "applier-launch", "s2", "haiku", "low", "low");
      oso(sandbox, "applier-launch", "s3", "claude-opus-5-5", "default", "high", "inline");

      const pending = (reportJson(sandbox)["pending_launches"] as Record<string, unknown>[]).map(({ time, ...named }) => named);
      assert.deepEqual(pending, [
        { slice: "s1", route: "continued", child: "agent-1", model: "opus" },
        { slice: "s2", route: "fresh", child: null, model: "haiku" },
      ]);
      assert.match(sandbox.run(CLI_SUBJECT, ["report"]).stdout, /^pending launches\s+s1: continued, child agent-1, opus, launched /m);

      oso(sandbox, "applier-done", "s1", "agent-1", "blocked");
      oso(sandbox, "applier-done", "s2", "agent-9", "empty");
      assert.deepEqual(reportJson(sandbox)["pending_launches"], []);
      assert.match(sandbox.run(CLI_SUBJECT, ["report"]).stdout, /^pending launches\s+none$/m);
    });
  });

  test("a launch older than the armed slice's newest arming is not pending, and one launched after it is", () => {
    withStateSandbox("workspace", (sandbox) => {
      const anHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const olderLaunch = { kind: "launch", slice: "s0", model: "opus", effort: "high", risk: "high", change: "alpha", session: SESSION, route: "fresh", child: "agent-0", time: anHourAgo };
      sandbox.seed({ [LAUNCHES_LOG]: `${JSON.stringify(olderLaunch)}\n` });
      assert.equal(oso(sandbox, "set", "mode=debug", "active_slice=s1", "verify_green=false", "auto_change=alpha").exit, 0);
      assert.equal(oso(sandbox, "applier-launch", "s1", "haiku", "low", "low", "fresh", "agent-1").exit, 0);

      const metrics = reportJson(sandbox);
      const pending = (metrics["pending_launches"] as Record<string, unknown>[]).map(({ time, ...named }) => named);
      assert.deepEqual(pending, [{ slice: "s1", route: "fresh", child: "agent-1", model: "haiku" }]);
      const fresh = (metrics["launches_by_route"] as Record<string, unknown>[]).find((row) => row["route"] === "fresh");
      assert.equal(fresh?.["launches"], 2);
    });
  });

  test("with no slice armed no launch reads as pending", () => {
    withStateSandbox("workspace", (sandbox) => {
      assert.equal(oso(sandbox, "set", "mode=debug", "active_slice=s1", "verify_green=false").exit, 0);
      assert.equal(oso(sandbox, "applier-launch", "s1", "haiku", "low", "low", "fresh", "agent-1").exit, 0);
      assert.equal((reportJson(sandbox)["pending_launches"] as unknown[]).length, 1);
      assert.equal(oso(sandbox, "set", "active_slice=none").exit, 0);
      assert.deepEqual(reportJson(sandbox)["pending_launches"], []);
    });
  });

  test("an applier-done closes its own child's launch, never an older child-less launch of the same slice id", () => {
    withStateSandbox("workspace", (sandbox) => {
      const aDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const legacyLaunch = { kind: "launch", slice: "s5", model: "opus", effort: "high", risk: "high", change: "old", session: SESSION, time: aDayAgo };
      sandbox.seed({ [LAUNCHES_LOG]: `${JSON.stringify(legacyLaunch)}\n` });
      assert.equal(oso(sandbox, "set", "mode=debug", "active_slice=s5", "verify_green=false", "auto_change=alpha").exit, 0);
      assert.equal(oso(sandbox, "applier-launch", "s5", "haiku", "low", "low", "fresh", "agent-9").exit, 0);
      assert.equal(oso(sandbox, "applier-done", "s5", "agent-9", "done").exit, 0);

      assert.deepEqual(reportJson(sandbox)["pending_launches"], []);
    });
  });
});
