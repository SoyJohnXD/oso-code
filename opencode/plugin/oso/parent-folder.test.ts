import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { journalFileFor } from "@oso-code/core";
import { continueUnattendedRun } from "./continuation-rail.ts";
import { routeForGate, routes, runAdvisoryGate, runToolGate } from "./gates.ts";
import { deriveRootId } from "./identity.ts";
import { armStateUnder, underFixtureHome, underFixtureHomeAsync } from "../../test-support/state-fixture.ts";

interface Workspace {
  base: string;
  home: string;
  parent: string;
  backend: string;
  frontend: string;
  owner: string;
}

function withWorkspace(use: (workspace: Workspace) => Promise<void> | void): Promise<void> {
  const base = mkdtempSync(join(tmpdir(), "oso-parent-folder-"));
  const home = join(base, "home");
  const parent = join(base, "workspace");
  mkdirSync(home);
  const [backend, frontend] = ["backend", "frontend"].map((name) => {
    const repository = join(parent, name);
    mkdirSync(repository, { recursive: true });
    const init = spawnSync("git", ["init", "-b", "main"], { cwd: repository, encoding: "utf8" });
    assert.equal(init.status, 0, init.stderr);
    return repository;
  }) as [string, string];
  const workspace = { base, home, parent, backend, frontend, owner: deriveRootId(parent) };
  return Promise.resolve(use(workspace)).finally(() => rmSync(base, { recursive: true, force: true }));
}

function runningIn(workspace: Workspace, repository: string): void {
  armStateUnder(workspace.home, repository, workspace.owner, [
    "mode=plan",
    "active_slice=S1",
    "auto=running",
    "auto_change=demo",
    `repo_path=${repository}`,
  ]);
}

function routeOf(gate: string) {
  const route = routeForGate(routes, gate);
  assert.ok(route !== undefined, `no route names the ${gate} gate`);
  return route;
}

test("from a parent folder a production deploy is denied while backend runs unattended", () =>
  withWorkspace((workspace) => {
    runningIn(workspace, workspace.backend);
    const verdict = underFixtureHome(workspace.home, () =>
      runToolGate(routeOf("proddeploy"), { tool: "shell", sessionID: "ses-root", cwd: workspace.parent }, { args: { command: "vercel --prod" } }));
    assert.equal(verdict.kind, "deny");
  }));

test("from a parent folder a release-shaped tool is denied while backend carries run state", () =>
  withWorkspace((workspace) => {
    runningIn(workspace, workspace.backend);
    const verdict = underFixtureHome(workspace.home, () =>
      runToolGate(routeOf("unknown"), { tool: "host_publish", sessionID: "ses-root", cwd: workspace.parent }, { args: {} }));
    assert.equal(verdict.kind, "deny");
  }));

test("from a parent folder a compaction is re-anchored on backend's run journal", () =>
  withWorkspace((workspace) => {
    runningIn(workspace, workspace.backend);
    const outcome = underFixtureHome(workspace.home, () =>
      runAdvisoryGate(routeOf("reanchor"), { sessionID: "ses-root", directory: workspace.parent, moment: "compact" }));
    const journal = underFixtureHome(workspace.home, () => journalFileFor(workspace.backend));
    assert.ok(outcome.kind === "context" && outcome.text.includes(journal), JSON.stringify(outcome));
  }));

test("from a parent folder the rail pushes on while frontend runs after backend is done, and stands down when both are done", () =>
  withWorkspace(async (workspace) => {
    runningIn(workspace, workspace.backend);
    runningIn(workspace, workspace.frontend);
    armStateUnder(workspace.home, workspace.backend, workspace.owner, ["auto=done"]);
    const orders: string[] = [];
    const request = { sessionID: "ses-parent-root", directory: workspace.parent, admitTurn: async (order: string) => { orders.push(order); } };
    const pushed = await underFixtureHomeAsync(workspace.home, () => continueUnattendedRun(request));
    assert.equal(pushed.kind, "admitted");
    armStateUnder(workspace.home, workspace.frontend, workspace.owner, ["auto=done"]);
    const stood = await underFixtureHomeAsync(workspace.home, () => continueUnattendedRun(request));
    assert.equal(stood.kind, "stood-down");
    assert.equal(orders.length, 1);
  }));
