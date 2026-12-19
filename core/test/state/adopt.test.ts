import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, readdirSync, utimesSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { runApprovePlan, runCapturePlan } from "../../src/state/plan.ts";
import { sha256Hex, writeStateValues } from "../../src/state/store.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { git, writeFiles } from "../support/repository-files.ts";
import { repositoryRoot, type StateSandbox, type StateSubject, withStateSandbox } from "../support/state-sandbox.ts";

const FIRST = "first-session";
const SECOND = "second-session";
const OSO_GIT_HOOKS = path.join(repositoryRoot, "plugin", "git-hooks");

const OSO_STATE: StateSubject = {
  name: "core/src/bin/oso-state.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "oso-state.ts")],
};

const PLAN = [
  "# Repaso de cambios",
  "",
  "## Slices",
  "",
  "- **S1 — a.txt.**",
  "  Goal: a.txt holds 1.",
  "  Files: `a.txt`.",
  "  Verify: `grep -q 1 a.txt`; failing-check: a.txt holds 1.",
  "  Depends-on: nothing.",
  "",
].join("\n");

type Run = Readonly<{ exit: number; stdout: string; stderr: string }>;

type Project = Readonly<{
  repository: string;
  sandbox: StateSandbox;
  as: (session: string, ...argv: string[]) => Run;
  hook: (gate: string, session: string, payload: Record<string, unknown>) => ReturnType<typeof runGate>;
  endSession: (session: string) => void;
}>;

function withFirstSessionPlan<T>(use: (project: Project) => T): T {
  return withStateSandbox("workspace", (sandbox) =>
    withHookEnvironment({ HOME: sandbox.home }, () => {
      const repository = sandbox.seedGitRepository("project", { "a.txt": "0\n" });
      git(repository, "config", "core.hooksPath", OSO_GIT_HOOKS);
      runCapturePlan(repository, FIRST, sha256Hex(PLAN), PLAN);
      runApprovePlan(repository, FIRST, sha256Hex(PLAN));
      const as = (session: string, ...argv: string[]) => sandbox.run(OSO_STATE, ["--session", session, ...argv], { cwd: repository });
      assert.equal(as(FIRST, "set", "mode=plan", "active_slice=S1", "verify_green=false", "execution=thin").exit, 0);
      const hook = (gate: string, session: string, payload: Record<string, unknown>) =>
        runGate([gate], spawnedEnvelope(JSON.stringify({ session_id: session, cwd: repository, ...payload }), process.env));
      return use({
        repository,
        sandbox,
        as,
        hook,
        endSession: (session) => void hook("teardown", session, { hook_event_name: "SessionEnd" }),
      });
    }),
  );
}

function commitSliceInFirstSession(project: Project): void {
  writeFiles(project.repository, { "a.txt": "1\n" });
  assert.equal(project.as(FIRST, "verify").exit, 0);
  git(project.repository, "-c", "core.hooksPath=/dev/null", "commit", "-qam", "slice one");
}

describe("a plan left parked by an ended session is taken over explicitly", () => {
  test("the adopting session closes the slice the ended session committed without verifying again", () => {
    withFirstSessionPlan((project) => {
      commitSliceInFirstSession(project);
      project.endSession(FIRST);
      const adopted = project.as(SECOND, "adopt");
      assert.equal(adopted.exit, 0, adopted.stderr);
      assert.equal(project.as(SECOND, "get", "adopted_from").stdout.trim(), FIRST);
      const closed = project.as(SECOND, "close-slice", "S1");
      assert.equal(closed.exit, 0, closed.stderr);
      assert.match(project.as(SECOND, "get", "closed_slices").stdout, /^S1@/u);
    });
  });

  test("a new plan does not start over a parked active plan of another session", () => {
    withFirstSessionPlan((project) => {
      project.endSession(FIRST);
      const other = "# Repaso de cambios\n\n## Slices\n\nnothing else\n";
      assert.throws(() => runCapturePlan(project.repository, SECOND, sha256Hex(other), other), /adopt --from first-session/u);
      const armed = project.as(SECOND, "set", "mode=plan", "active_slice=none");
      assert.equal(armed.exit, 1);
      assert.match(armed.stderr, /adopt --from first-session/u);
    });
  });

  test("adopt names the session to take when several left a plan parked", () => {
    withFirstSessionPlan((project) => {
      project.endSession(FIRST);
      const parkedRoot = path.join(project.sandbox.home, ".local", "state", "oso-code", "parked");
      const stateName = readdirSync(path.join(parkedRoot, FIRST))[0] as string;
      mkdirSync(path.join(parkedRoot, "third-session"));
      copyFileSync(path.join(parkedRoot, FIRST, stateName), path.join(parkedRoot, "third-session", stateName));
      const ambiguous = project.as(SECOND, "adopt");
      assert.equal(ambiguous.exit, 1);
      assert.match(ambiguous.stderr, /first-session, third-session.*--from/su);
      assert.equal(project.as(SECOND, "adopt", "--from", "third-session").exit, 0);
    });
  });

  test("the seven-day clean-up keeps a parked plan that was approved", () => {
    withFirstSessionPlan((project) => {
      project.endSession(FIRST);
      const parked = path.join(project.sandbox.home, ".local", "state", "oso-code", "parked", FIRST);
      const longAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      utimesSync(parked, longAgo, longAgo);
      project.endSession(SECOND);
      assert.equal(existsSync(parked) && readdirSync(parked).length === 1, true);
    });
  });
});

describe("a live plan is taken over only with the operator's confirmation that its owner is gone", () => {
  test("adopt without --owner-gone is refused and names the flag", () => {
    withFirstSessionPlan((project) => {
      const refused = project.as(SECOND, "adopt");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /--owner-gone/u);
      assert.equal(project.as(SECOND, "get", "session").stdout.trim(), FIRST);
    });
  });

  test("after --owner-gone the displaced session can neither edit nor commit in that worktree", () => {
    withFirstSessionPlan((project) => {
      const adopted = project.as(SECOND, "adopt", "--owner-gone");
      assert.equal(adopted.exit, 0, adopted.stderr);
      const edit = project.hook("edits", FIRST, {
        hook_event_name: "PreToolUse",
        tool_name: "Write",
        tool_input: { file_path: path.join(project.repository, "a.txt") },
      });
      assert.equal(edit.verdict.kind, "deny");
      const commit = project.hook("commit", FIRST, {
        hook_event_name: "PreToolUse",
        tool_name: "Bash",
        tool_input: { command: "git add -A && git commit -m unit" },
      });
      assert.equal(commit.verdict.kind, "deny");
      assert.equal(project.as(FIRST, "set", "verify_green=true").exit, 1);
    });
  });
});

describe("a host that names its own sessions has the plan's host session rewritten by adopt", () => {
  const asHost = (project: Project, hostSession: string, ...argv: string[]) =>
    project.sandbox.run(OSO_STATE, ["--session", FIRST, ...argv], { cwd: project.repository, env: { OSO_HOST_SESSION: hostSession } });

  test("adopt run for another host session takes the recorded host session over only with --owner-gone", () => {
    withFirstSessionPlan((project) => {
      writeStateValues(project.repository, FIRST, ["host_session=host-a"]);
      assert.equal(project.as(FIRST, "adopt").exit, 1);
      const refused = asHost(project, "host-b", "adopt");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /--owner-gone/u);
      assert.equal(project.as(FIRST, "get", "host_session").stdout.trim(), "host-a");
      const taken = asHost(project, "host-b", "adopt", "--owner-gone");
      assert.equal(taken.exit, 0, taken.stderr);
      assert.equal(project.as(FIRST, "get", "host_session").stdout.trim(), "host-b");
    });
  });

  test("a host session id keeps its underscores", () => {
    withFirstSessionPlan((project) => {
      writeStateValues(project.repository, FIRST, ["host_session=ses_abc"]);
      const taken = asHost(project, "ses_def", "adopt", "--owner-gone");
      assert.equal(taken.exit, 0, taken.stderr);
      assert.equal(project.as(FIRST, "get", "host_session").stdout.trim(), "ses_def");
    });
  });
});

describe("a displaced session and a closed slice stay out of a plan", () => {
  test("a session displaced by adopt can no longer set any key of the plan it lost", () => {
    withFirstSessionPlan((project) => {
      project.endSession(FIRST);
      assert.equal(project.as(SECOND, "adopt").exit, 0);
      const displaced = project.as(FIRST, "set", "auto=done");
      assert.equal(displaced.exit, 1);
      assert.match(displaced.stderr, /second-session/u);
    });
  });

  test("a closed slice is refused when armed again without naming verify_green", () => {
    withFirstSessionPlan((project) => {
      commitSliceInFirstSession(project);
      assert.equal(project.as(FIRST, "close-slice", "S1").exit, 0);
      const again = project.as(FIRST, "set", "active_slice=S1");
      assert.equal(again.exit, 1);
      assert.match(again.stderr, /closed/u);
    });
  });

  test("reopen-slice accepts a slice named by its number", () => {
    withFirstSessionPlan((project) => {
      const reopened = project.as(FIRST, "reopen-slice", "1");
      assert.equal(reopened.exit, 0, reopened.stderr);
    });
  });
});
