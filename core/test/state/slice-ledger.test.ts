import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { runAmendPlan, runApprovePlan, runCapturePlan } from "../../src/state/plan.ts";
import { sha256Hex } from "../../src/state/store.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { git, writeFiles } from "../support/repository-files.ts";
import { repositoryRoot, type StateSandbox, type StateSubject, withStateSandbox } from "../support/state-sandbox.ts";

const SESSION = "ledger-session";
const OSO_GIT_HOOKS = path.join(repositoryRoot, "plugin", "git-hooks");

const OSO_STATE: StateSubject = {
  name: "core/src/bin/oso-state.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "oso-state.ts")],
};

function sliceBlock(id: string, file: string, holds = "1"): string {
  return [
    `- **${id} — ${file}.**`,
    `  Goal: ${file} holds ${holds}.`,
    `  Files: \`${file}\`.`,
    `  Verify: \`grep -q ${holds} ${file}\`; failing-check: ${file} holds ${holds}.`,
    "  Depends-on: nothing.",
    "",
  ].join("\n");
}

function planOf(...blocks: readonly string[]): string {
  return ["# Repaso de cambios", "", "## Slices", "", ...blocks].join("\n");
}

type Project = Readonly<{
  repository: string;
  sandbox: StateSandbox;
  oso: (...argv: string[]) => Readonly<{ exit: number; stdout: string; stderr: string }>;
  value: (key: string) => string;
  commitVerdict: () => string;
}>;

function withThinPlan<T>(plan: string, use: (project: Project) => T): T {
  return withStateSandbox("workspace", (sandbox) =>
    withHookEnvironment({ HOME: sandbox.home }, () => {
      const repository = sandbox.seedGitRepository("project", { "a.txt": "0\n", "b.txt": "0\n" });
      git(repository, "config", "core.hooksPath", OSO_GIT_HOOKS);
      runCapturePlan(repository, SESSION, sha256Hex(plan), plan);
      runApprovePlan(repository, SESSION, sha256Hex(plan));
      const oso = (...argv: string[]) => sandbox.run(OSO_STATE, ["--session", SESSION, ...argv], { cwd: repository });
      assert.equal(oso("set", "mode=plan", "active_slice=none", "verify_green=false", "execution=thin").exit, 0);
      return use({
        repository,
        sandbox,
        oso,
        value: (key) => oso("get", key).stdout.trim(),
        commitVerdict: () => {
          const payload = JSON.stringify({
            session_id: SESSION,
            cwd: repository,
            hook_event_name: "PreToolUse",
            tool_name: "Bash",
            tool_input: { command: "git add -A && git commit -m unit" },
          });
          return runGate(["pretooluse"], spawnedEnvelope(payload, process.env)).verdict.kind;
        },
      });
    }),
  );
}

const TWO_SLICES = planOf(sliceBlock("S1", "a.txt"), sliceBlock("S2", "b.txt"));

function arm(project: Project, slice: string): void {
  const run = project.oso("set", `active_slice=${slice}`, "verify_green=false");
  assert.equal(run.exit, 0, run.stderr);
}

function closeFirstSlice(project: Project): void {
  arm(project, "S1");
  writeFiles(project.repository, { "a.txt": "1\n" });
  const verified = project.oso("verify");
  assert.equal(verified.exit, 0, verified.stderr);
  git(project.repository, "-c", "core.hooksPath=/dev/null", "commit", "-qam", "slice one");
  const closed = project.oso("close-slice", "S1");
  assert.equal(closed.exit, 0, closed.stderr);
}

describe("a started slice keeps its approved definition", () => {
  test("an amendment of a started slice is refused until the slice is reopened", () => {
    withThinPlan(TWO_SLICES, (project) => {
      arm(project, "S1");
      const redefined = planOf(sliceBlock("S1", "a.txt", "2"));
      assert.throws(() => runAmendPlan(project.repository, SESSION, "S1", redefined), /slice S1 is started.*reopen-slice S1/su);
      const reopened = project.oso("reopen-slice", "S1");
      assert.equal(reopened.exit, 0, reopened.stderr);
      assert.equal(project.value("active_slice"), "none");
      assert.equal(runAmendPlan(project.repository, SESSION, "S1", redefined), 0);
    });
  });

  test("a slice that never started can be amended freely", () => {
    withThinPlan(TWO_SLICES, (project) => {
      arm(project, "S1");
      assert.equal(runAmendPlan(project.repository, SESSION, "S2", planOf(sliceBlock("S2", "b.txt", "2"))), 0);
    });
  });

  test("an amendment aimed at another slice cannot carry a new definition of a started one", () => {
    withThinPlan(TWO_SLICES, (project) => {
      arm(project, "S1");
      const smuggled = planOf(sliceBlock("S1", "a.txt", "2"), sliceBlock("S2", "b.txt", "2"));
      assert.throws(() => runAmendPlan(project.repository, SESSION, "S2", smuggled), /slice S1 is started/su);
    });
  });
});

describe("a closed slice is recorded with its commit and never redefined or armed again", () => {
  test("closing a slice records it with the commit it landed in", () => {
    withThinPlan(TWO_SLICES, (project) => {
      closeFirstSlice(project);
      assert.equal(project.value("closed_slices"), `S1@${git(project.repository, "rev-parse", "HEAD")}`);
    });
  });

  test("a closed slice is refused when armed again or amended", () => {
    withThinPlan(TWO_SLICES, (project) => {
      closeFirstSlice(project);
      const rearmed = project.oso("set", "active_slice=S1", "verify_green=false");
      assert.equal(rearmed.exit, 1);
      assert.match(rearmed.stderr, /slice S1 is closed/u);
      assert.throws(() => runAmendPlan(project.repository, SESSION, "S1", planOf(sliceBlock("S1", "a.txt", "2"))), /slice S1 is closed.*add a new slice/su);
    });
  });

  test("republishing the plan with a new slice keeps the closed slices, and with a changed closed slice is refused", () => {
    withThinPlan(TWO_SLICES, (project) => {
      closeFirstSlice(project);
      const extended = planOf(sliceBlock("S1", "a.txt"), sliceBlock("S2", "b.txt"), sliceBlock("S3", "b.txt", "3"));
      assert.equal(runCapturePlan(project.repository, SESSION, sha256Hex(extended), extended), 0);
      assert.match(project.value("closed_slices"), /^S1@/u);
      const rewritten = planOf(sliceBlock("S1", "a.txt", "2"), sliceBlock("S2", "b.txt"));
      assert.throws(() => runCapturePlan(project.repository, SESSION, sha256Hex(rewritten), rewritten), /slice S1 is closed/u);
    });
  });

  test("a closed slice whose commit left the branch blocks arming the next slice", () => {
    withThinPlan(TWO_SLICES, (project) => {
      closeFirstSlice(project);
      git(project.repository, "reset", "-q", "--hard", "HEAD~1");
      const next = project.oso("set", "active_slice=S2", "verify_green=false");
      assert.equal(next.exit, 1);
      assert.match(next.stderr, /no longer in this branch/u);
    });
  });

  test("report counts the closed slices against the planned ones", () => {
    withThinPlan(TWO_SLICES, (project) => {
      closeFirstSlice(project);
      assert.match(project.oso("report").stdout, /^closed slices\s+1 of 2$/mu);
    });
  });
});

describe("a green receipt belongs to the plan version it was recorded under", () => {
  test("an amendment after verify sends the commit back to verify", () => {
    withThinPlan(TWO_SLICES, (project) => {
      arm(project, "S1");
      writeFiles(project.repository, { "a.txt": "1\n" });
      assert.equal(project.oso("verify").exit, 0);
      assert.equal(project.commitVerdict(), "allow");
      runAmendPlan(project.repository, SESSION, "S2", planOf(sliceBlock("S2", "b.txt", "2")));
      assert.equal(project.oso("set", "verify_green=true").exit, 0);
      assert.equal(project.commitVerdict(), "deny");
    });
  });
});
