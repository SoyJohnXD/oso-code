import assert from "node:assert/strict";
import { readdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { repositoryIdentityFor, sha256Hex } from "../../src/state/store.ts";
import { git } from "../support/repository-files.ts";
import {
  provedTheStateSubjectIsMeasurable,
  skipUnlessGitSeedsRepositories,
  skipUnlessSpawnable,
  STATE_ROOT_THESE_TESTS_SPELL,
  STATE_SUBJECT,
  type StateSandbox,
  withStateSandbox,
} from "../support/state-sandbox.ts";

const SESSION = "worktree-case";
const ARM = ["--session", SESSION, "set", "mode=plan", "active_slice=none", "verify_green=false"];

provedTheStateSubjectIsMeasurable();

type Worktrees = Readonly<{ main: string; linked: string; common: string; linkedGitDir: string }>;

function withLinkedWorktree(use: (sandbox: StateSandbox, trees: Worktrees) => void): void {
  withStateSandbox("workspace", (sandbox) => {
    const main = sandbox.seedGitRepository("main");
    const linked = path.join(sandbox.home, "linked");
    git(main, "worktree", "add", "-q", "-b", "side", linked);
    const common = realpathSync(path.join(main, ".git"));
    use(sandbox, { main: realpathSync(main), linked: realpathSync(linked), common, linkedGitDir: path.join(common, "worktrees", "linked") });
  });
}

function stateFileOf(identity: string): string {
  return `${STATE_ROOT_THESE_TESTS_SPELL}/${sha256Hex(identity)}.state`;
}

describe("plan state per worktree", { skip: skipUnlessSpawnable(STATE_SUBJECT) || skipUnlessGitSeedsRepositories() }, () => {
  test("a linked worktree holds its own state while the main worktree keeps the state it always had", () => {
    withLinkedWorktree((sandbox, { main, linked, common, linkedGitDir }) => {
      assert.equal(sandbox.run(STATE_SUBJECT, ARM, { cwd: main }).exit, 0);
      assert.equal(sandbox.run(STATE_SUBJECT, ARM, { cwd: linked }).exit, 0);
      assert.equal(sandbox.read(stateFileOf(common)).kind, "file");
      assert.equal(sandbox.read(stateFileOf(linkedGitDir)).kind, "file");
      assert.equal(repositoryIdentityFor(linked), linkedGitDir);
      assert.equal(repositoryIdentityFor(main), common);
    });
  });

  test("a state written from a linked worktree records the worktree that holds it", () => {
    withLinkedWorktree((sandbox, { linked, linkedGitDir }) => {
      sandbox.run(STATE_SUBJECT, ARM, { cwd: linked });
      const held = sandbox.read(stateFileOf(linkedGitDir));
      assert.equal(held.kind === "file" && held.content.includes(`worktree=${linked}\n`), true);
    });
  });

  test("a deny pattern added from a linked worktree is the one the main worktree reads", () => {
    withLinkedWorktree((sandbox, { linked, common }) => {
      const added = sandbox.run(STATE_SUBJECT, ["--session", SESSION, "deny-pattern", "add", "^deploy-it$"], { cwd: linked });
      assert.equal(added.exit, 0);
      const file = `${STATE_ROOT_THESE_TESTS_SPELL}/deploy-deny/${sha256Hex(common)}.patterns`;
      assert.deepEqual(sandbox.read(file), { kind: "file", content: "^deploy-it$\n" });
      const stateRoot = path.join(sandbox.home, ".local", "state", "oso-code", "deploy-deny");
      assert.deepEqual(readdirSync(stateRoot), [`${sha256Hex(common)}.patterns`]);
    });
  });

  test("a plan state armed before worktrees had their own keeps governing a linked worktree after it is written", () => {
    withLinkedWorktree((sandbox, { linked, common, linkedGitDir }) => {
      sandbox.seed({ [stateFileOf(common)]: `mode=plan\nactive_slice=S2\nverify_green=false\nsession=${SESSION}\n` });
      const written = sandbox.run(STATE_SUBJECT, ["--session", SESSION, "set", "verify_green=true"], { cwd: linked });
      assert.equal(written.exit, 0);
      const again = sandbox.run(STATE_SUBJECT, ["--session", SESSION, "get", "active_slice"], { cwd: linked });
      assert.equal(again.stdout.trim(), "S2");
      assert.equal(sandbox.read(stateFileOf(linkedGitDir)).kind, "absent");
      const held = sandbox.read(stateFileOf(common));
      assert.equal(held.kind === "file" && held.content.includes(`worktree=${linked}\n`), true);
    });
  });

  test("the main worktree cannot arm over a state a linked worktree claimed", () => {
    withLinkedWorktree((sandbox, { main, linked, common }) => {
      sandbox.seed({ [stateFileOf(common)]: `mode=plan\nactive_slice=S2\nverify_green=false\nworktree=${linked}\nsession=${SESSION}\n` });
      const armed = sandbox.run(STATE_SUBJECT, ARM, { cwd: main });
      assert.equal(armed.exit, 1);
      assert.match(armed.stderr, /held by the worktree/);
    });
  });
});

