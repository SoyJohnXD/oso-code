import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { repositoryRoot, type StateSubject, withStateSandbox } from "../support/state-sandbox.ts";

const OWNER = "owner-session";
const OTHER = "other-session";

const OSO_STATE: StateSubject = {
  name: "core/src/bin/oso-state.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "oso-state.ts")],
};

type Run = Readonly<{ exit: number; stdout: string; stderr: string }>;

function withLiveRunOf<T>(use: (as: (session: string, ...argv: string[]) => Run, endOwner: () => void) => T): T {
  return withStateSandbox("workspace", (sandbox) =>
    withHookEnvironment({ HOME: sandbox.home }, () => {
      const repository = sandbox.seedGitRepository("project", { "a.txt": "0\n" });
      const as = (session: string, ...argv: string[]) => sandbox.run(OSO_STATE, ["--session", session, ...argv], { cwd: repository });
      assert.equal(as(OWNER, "set", "mode=plan", "active_slice=none", "verify_green=false", "auto=running", "auto_change=demo").exit, 0);
      const endOwner = () =>
        void runGate(["teardown"], spawnedEnvelope(JSON.stringify({ session_id: OWNER, cwd: repository, hook_event_name: "SessionEnd" }), process.env));
      return use(as, endOwner);
    }),
  );
}

describe("a live unattended run is taken over only when its owner ended or the operator says it is gone", () => {
  test("resume of a run whose owner never ended is refused and names --owner-gone", () => {
    withLiveRunOf((as) => {
      const refused = as(OTHER, "resume");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /--owner-gone/u);
      assert.equal(as(OTHER, "get", "session").stdout.trim(), OWNER);
    });
  });

  test("resume of a run whose owner session ended takes it over without a flag", () => {
    withLiveRunOf((as, endOwner) => {
      endOwner();
      const resumed = as(OTHER, "resume");
      assert.equal(resumed.exit, 0, resumed.stderr);
      assert.equal(as(OTHER, "get", "session").stdout.trim(), OTHER);
    });
  });

  test("resume with --owner-gone takes over a run whose owner left no mark", () => {
    withLiveRunOf((as) => {
      assert.equal(as(OTHER, "resume", "--owner-gone").exit, 0);
      assert.equal(as(OTHER, "get", "adopted_from").stdout.trim(), OWNER);
    });
  });
});

describe("clear never drops another session's state without --force", () => {
  test("clear of a state another session owns is refused and --force drops it", () => {
    withLiveRunOf((as) => {
      const refused = as(OTHER, "clear");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /--force/u);
      assert.equal(as(OWNER, "get", "mode").stdout.trim(), "plan");
      assert.equal(as(OTHER, "clear", "--force").exit, 0);
      assert.equal(as(OWNER, "get", "mode").stdout.trim(), "");
    });
  });

  test("clear of the session's own state needs no flag", () => {
    withLiveRunOf((as) => {
      assert.equal(as(OWNER, "clear").exit, 0);
    });
  });
});
