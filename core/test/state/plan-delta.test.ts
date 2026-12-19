import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { runApprovePlan, runCapturePlan } from "../../src/state/plan.ts";
import { sha256Hex } from "../../src/state/store.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { git, writeFiles } from "../support/repository-files.ts";
import { repositoryRoot, type StateSubject, withStateSandbox } from "../support/state-sandbox.ts";

const SESSION = "delta-session";
const OSO_GIT_HOOKS = path.join(repositoryRoot, "plugin", "git-hooks");

const OSO_STATE: StateSubject = {
  name: "core/src/bin/oso-state.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "oso-state.ts")],
};

function planOf(holds: string): string {
  return [
    "# Repaso de cambios",
    "",
    "## Slices",
    "",
    "- **S1 — a.txt.**",
    `  Goal: a.txt holds ${holds}.`,
    "  Files: `a.txt`.",
    `  Verify: \`grep -q ${holds} a.txt\`; failing-check: a.txt holds ${holds}.`,
    "  Depends-on: nothing.",
    "",
  ].join("\n");
}

const APPROVED = planOf("1");
const CANDIDATE = planOf("2");

type Project = Readonly<{
  repository: string;
  oso: (...argv: string[]) => Readonly<{ exit: number; stdout: string; stderr: string }>;
  value: (key: string) => string;
}>;

function withApprovedPlan<T>(use: (project: Project) => T): T {
  return withStateSandbox("workspace", (sandbox) =>
    withHookEnvironment({ HOME: sandbox.home }, () => {
      const repository = sandbox.seedGitRepository("project", { "a.txt": "0\n" });
      git(repository, "config", "core.hooksPath", OSO_GIT_HOOKS);
      runCapturePlan(repository, SESSION, sha256Hex(APPROVED), APPROVED);
      runApprovePlan(repository, SESSION, sha256Hex(APPROVED));
      writeFiles(repository, { "candidate.md": CANDIDATE, "other.md": planOf("3") });
      const oso = (...argv: string[]) => sandbox.run(OSO_STATE, ["--session", SESSION, ...argv], { cwd: repository });
      return use({ repository, oso, value: (key) => oso("get", key).stdout.trim() });
    }),
  );
}

describe("a plan delta is shown once and only the document it was computed from is published", () => {
  test("plan-delta prints the difference and records the candidate's digest", () => {
    withApprovedPlan((project) => {
      const shown = project.oso("plan-delta", "candidate.md");
      assert.equal(shown.exit, 0, shown.stderr);
      assert.match(shown.stdout, /holds 2/u);
      assert.equal(project.value("plan_delta_candidate"), sha256Hex(CANDIDATE));
    });
  });

  test("a second plan-delta is refused until the first is published or cancelled", () => {
    withApprovedPlan((project) => {
      assert.equal(project.oso("plan-delta", "candidate.md").exit, 0);
      const refused = project.oso("plan-delta", "other.md");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /cancel-delta/u);
      assert.equal(project.oso("cancel-delta").exit, 0);
      assert.equal(project.value("plan_delta_candidate"), "");
      assert.equal(project.oso("plan-delta", "other.md").exit, 0);
    });
  });

  test("publishing a document other than the candidate is refused and the candidate itself is accepted", () => {
    withApprovedPlan((project) => {
      assert.equal(project.oso("plan-delta", "candidate.md").exit, 0);
      const changedByAByte = `${CANDIDATE} `;
      assert.throws(() => runCapturePlan(project.repository, SESSION, sha256Hex(changedByAByte), changedByAByte), /delta candidate/u);
      assert.equal(runCapturePlan(project.repository, SESSION, sha256Hex(CANDIDATE), CANDIDATE), 0);
      assert.equal(project.value("plan_delta_candidate"), "");
    });
  });

  test("cancel-delta with nothing pending is refused", () => {
    withApprovedPlan((project) => {
      const refused = project.oso("cancel-delta");
      assert.equal(refused.exit, 1);
      assert.match(refused.stderr, /no pending delta candidate/u);
    });
  });
});
