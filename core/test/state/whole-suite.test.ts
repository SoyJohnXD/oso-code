import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { repositoryIdentityFor, sha256Hex } from "../../src/state/store.ts";
import { git, writeFiles } from "../support/repository-files.ts";
import { STATE_ROOT_THESE_TESTS_SPELL, type StateSandbox, withStateSandbox } from "../support/state-sandbox.ts";
import { OSO_GIT_HOOKS, OSO_STATE, SESSION } from "../support/thin-slice.ts";

const BAR = "Full bar: `npm run lint`; `npm test`; `npm run e2e`";
const MARK = "Close-only: `npm test`; `npm run e2e`";
const REPEATED = /slice S1 runs npm test, which tests the whole system/u;

function slice(id: string, command: string, risk: string, repo?: string): string {
  return [
    `- **${id} — Part ${id}.**`,
    "  Goal: one part.",
    "  Files: `src/`.",
    `  Verify: \`${command}\`; failing-check: the part is missing.`,
    "  Depends-on: nothing.",
    `  Risk: ${risk}`,
    ...(repo === undefined ? [] : [`  Repo: ${repo}`]),
    "",
  ].join("\n");
}

const FOCUSED_LAST = slice("S2", "npm test -- s2", "low.");

function planOf(slices: readonly string[], ...lines: readonly string[]): string {
  return `# Plan\n\n## Slices\n\n${slices.join("\n")}\n## Verification bar\n\n${lines.join("\n\n")}\n`;
}

type Harness = Readonly<{
  repository: string;
  sandbox: StateSandbox;
  check: (document: string) => Readonly<{ exit: number; stderr: string }>;
  oso: (args: readonly string[], stdin?: string) => Readonly<{ exit: number; stderr: string }>;
}>;

function withProject(run: (harness: Harness) => void): void {
  withStateSandbox("workspace", (sandbox) => {
    const repository = sandbox.seedGitRepository("project", { "README.md": "fixture\n" });
    git(repository, "config", "core.hooksPath", OSO_GIT_HOOKS);
    const oso: Harness["oso"] = (args, stdin) => sandbox.run(OSO_STATE, ["--session", SESSION, ...args], { cwd: repository, ...(stdin !== undefined && { stdin }) });
    run({
      repository,
      sandbox,
      oso,
      check: (document) => {
        writeFiles(repository, { "plan.md": document });
        return oso(["check-plan", "plan.md"]);
      },
    });
  });
}

function approve({ oso }: Harness, document: string): void {
  const digest = sha256Hex(document);
  const captured = oso(["capture-plan", digest], document);
  assert.equal(captured.exit, 0, captured.stderr);
  assert.equal(oso(["approve-plan", digest]).exit, 0);
}

describe("a plan never repeats the whole suite in a low-risk slice before the last", () => {
  test("a local format change marked low is refused by name when it asks for the whole suite", () => {
    withProject((harness) => {
      const document = planOf([slice("S1", "npm test", "low."), FOCUSED_LAST], BAR, MARK);
      const run = harness.check(document);
      assert.equal(run.exit, 1);
      assert.match(run.stderr, REPEATED);
      assert.match(harness.oso(["capture-plan", sha256Hex(document)], document).stderr, REPEATED);
    });
  });

  test("a global style change marked high runs it, and so does the last slice", () => {
    withProject(({ check }) => {
      for (const risk of ["high", "high.", "**high** — a global style"]) {
        const run = check(planOf([slice("S1", "npm test", risk), slice("S2", "npm test", "low.")], BAR, MARK));
        assert.equal(run.exit, 0, run.stderr);
      }
    });
  });

  test("a risk that only mentions high is not high", () => {
    withProject(({ check }) => assert.match(check(planOf([slice("S1", "npm test", "low, not high."), FOCUSED_LAST], BAR, MARK)).stderr, REPEATED));
  });

  test("a focused form of the same command is a low-risk slice's own test", () => {
    withProject(({ check }) => assert.equal(check(planOf([slice("S1", "npm test -- s1", "low."), FOCUSED_LAST], BAR, MARK)).exit, 0));
  });

  test("the mark is required beside a full bar, belongs to it, and says why when it is none", () => {
    withProject(({ check }) => {
      const refusalOf = (...lines: string[]) => check(planOf([slice("S1", "npm test", "low.")], ...lines)).stderr;
      assert.match(refusalOf(BAR), /no Close-only line for the planning repository/u);
      assert.match(refusalOf(BAR, "Close-only: `npm run other`"), /names npm run other, which is not in its Full bar line/u);
      assert.match(refusalOf(BAR, "Close-only: none"), /says none and states no reason/u);
      assert.match(refusalOf(BAR, "Close-only: the e2e battery"), /text outside backticks/u);
      assert.match(refusalOf(BAR, `${MARK}\n${MARK}`), /more than one Close-only line/u);
      assert.equal(refusalOf(BAR, "Close-only: none — no command tests the whole system."), "");
      assert.equal(refusalOf(`${BAR}\n${MARK}.`), "");
    });
  });
});

describe("an amendment is held to the same rule", () => {
  test("a slice armed by its number alone counts as started", () => {
    withProject((harness) => {
      approve(harness, planOf([slice("S1", "npm test", "low.")], BAR, MARK));
      assert.equal(harness.oso(["set", "mode=plan", "active_slice=1", "verify_green=false", "execution=thin"]).exit, 0);
      const amended = harness.oso(["amend-plan", "S2"], FOCUSED_LAST);
      assert.equal(amended.exit, 0, amended.stderr);
    });
  });

  const amendWith = (harness: Harness, document: string) => harness.oso(["amend-plan", "S3"], document);

  test("a slice added after the last one leaves the earlier one focused, unless it already started", () => {
    const plan = planOf([slice("S1", "npm test -- s1", "low."), slice("S2", "npm test", "low.")], BAR, MARK);
    withProject((harness) => {
      approve(harness, plan);
      assert.match(amendWith(harness, slice("S3", "npm test", "low.")).stderr, /slice S2 runs npm test/u);
    });
    withProject((harness) => {
      approve(harness, plan);
      assert.equal(harness.oso(["set", "mode=plan", "active_slice=S2", "verify_green=false", "execution=thin"]).exit, 0);
      const amended = amendWith(harness, slice("S3", "npm test", "low."));
      assert.equal(amended.exit, 0, amended.stderr);
    });
  });

  test("a plan approved before the mark existed is still amended without it", () => {
    withProject((harness) => {
      const { repository, sandbox } = harness;
      approve(harness, planOf([slice("S1", "npm test", "low."), FOCUSED_LAST], BAR, "Close-only: none — replaced below."));
      const key = sha256Hex(repositoryIdentityFor(repository));
      const heldFile = path.posix.join(STATE_ROOT_THESE_TESTS_SPELL, "plans", key, "current.md");
      const stateFile = path.posix.join(STATE_ROOT_THESE_TESTS_SPELL, `${key}.state`);
      const textOf = (file: string) => {
        const read = sandbox.read(file);
        assert.equal(read.kind, "file");
        return read.kind === "file" ? read.content : "";
      };
      const earlier = textOf(heldFile).replace("Close-only: none — replaced below.", "");
      writeFileSync(path.join(sandbox.home, heldFile), earlier);
      writeFileSync(path.join(sandbox.home, stateFile), textOf(stateFile).replace(/^plan_current_digest=.*$/mu, `plan_current_digest=${sha256Hex(earlier)}`));
      const amended = amendWith(harness, slice("S3", "npm test -- s3", "low."));
      assert.equal(amended.exit, 0, amended.stderr);
    });
  });
});
