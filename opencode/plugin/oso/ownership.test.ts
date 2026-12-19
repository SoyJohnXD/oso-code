import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { publishIdentity } from "./identity.ts";
import { isForeignToPlan, ownershipRefusal, recordSessionParent } from "./ownership.ts";
import { armStateUnder, underFixtureHome } from "../../test-support/state-fixture.ts";

const HOLDER = "ses-holder";
const OTHER = "ses-other";

function withHeldPlan<T>(run: (repo: string) => T): T {
  const base = mkdtempSync(join(tmpdir(), "oso-ownership-"));
  const repo = join(base, "repo");
  const home = join(base, "home");
  mkdirSync(repo, { recursive: true });
  mkdirSync(home, { recursive: true });
  const init = spawnSync("git", ["init", "-b", "main"], { cwd: repo, encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  try {
    armStateUnder(home, repo, publishIdentity(repo).OSO_AGENT, ["mode=plan", "active_slice=1", `host_session=${HOLDER}`]);
    return underFixtureHome(home, () => run(repo));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

function refusalFor(repo: string, sessionID: string, tool: string, args: Record<string, unknown>): string | undefined {
  return ownershipRefusal({ tool, sessionID, cwd: repo }, { args });
}

test("a session that is not the plan's host session cannot edit, commit or drive the plan", () => {
  withHeldPlan((repo) => {
    assert.match(refusalFor(repo, OTHER, "edit", {}) ?? "", new RegExp(HOLDER));
    assert.match(refusalFor(repo, OTHER, "shell", { command: "git add -A && git commit -m x" }) ?? "", /git worktree add/);
    assert.match(refusalFor(repo, OTHER, "shell", { command: 'oso-state --session abc set active_slice=2' }) ?? "", /holds this worktree's plan/);
    assert.match(refusalFor(repo, OTHER, "shell", { command: '"${OSO_STATE_BIN:-oso-state}" --session abc close-slice S1' }) ?? "", /holds this worktree's plan/);
    assert.match(refusalFor(repo, OTHER, "shell", { command: '"$OSO_STATE_BIN" --session "$OSO_AGENT" clear' }) ?? "", /holds this worktree's plan/);
    assert.match(refusalFor(repo, OTHER, "shell", { command: "oso-state --session abc plan-delta plan.md" }) ?? "", /holds this worktree's plan/);
    assert.match(refusalFor(repo, OTHER, "shell", { command: "oso-state --session abc cancel-delta" }) ?? "", /holds this worktree's plan/);
  });
});

test("a session that is not the host session can still read and adopt", () => {
  withHeldPlan((repo) => {
    assert.equal(refusalFor(repo, OTHER, "read", {}), undefined);
    assert.equal(refusalFor(repo, OTHER, "shell", { command: "git status && git log --oneline" }), undefined);
    assert.equal(refusalFor(repo, OTHER, "shell", { command: "oso-state --session abc show" }), undefined);
    assert.equal(refusalFor(repo, OTHER, "shell", { command: "oso-state --session abc adopt --owner-gone" }), undefined);
  });
});

test("the host session and the sessions it spawned write freely", () => {
  withHeldPlan((repo) => {
    recordSessionParent("ses-child", HOLDER);
    recordSessionParent("ses-grandchild", "ses-child");
    for (const session of [HOLDER, "ses-child", "ses-grandchild"]) {
      assert.equal(refusalFor(repo, session, "edit", {}), undefined);
      assert.equal(isForeignToPlan(session, repo), false);
    }
    assert.equal(isForeignToPlan(OTHER, repo), true);
  });
});

test("a plan with no host session recorded keeps working for every session", () => {
  const base = mkdtempSync(join(tmpdir(), "oso-ownership-legacy-"));
  const repo = join(base, "repo");
  const home = join(base, "home");
  mkdirSync(repo, { recursive: true });
  mkdirSync(home, { recursive: true });
  try {
    spawnSync("git", ["init", "-b", "main"], { cwd: repo });
    armStateUnder(home, repo, publishIdentity(repo).OSO_AGENT, ["mode=plan", "active_slice=1"]);
    underFixtureHome(home, () => assert.equal(refusalFor(repo, OTHER, "edit", {}), undefined));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
