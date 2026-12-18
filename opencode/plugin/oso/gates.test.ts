import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { type OpenCodeRoute } from "@oso-code/core";
import {
  assertGateRoutesCompile,
  composeEnvelope,
  composeLifecycleEnvelope,
  matchesTool,
  routeForGate,
  routes,
  runAdvisoryGate,
  runCreatedSessionAnchor,
  runToolGate,
  type ToolExecuteInput,
  type ToolExecuteOutput,
} from "./gates.ts";
import { publishIdentity } from "./identity.ts";
import { stateBinPath } from "./installed-tree.ts";
import { armStateUnder, underFixtureHome } from "../../test-support/state-fixture.ts";

const PRODUCTION_DEPLOY = "vercel --prod";
const PADDING_REPEATS = 200;
const LONG_PR_BODY_THEN_OWN_BRANCH_PUSH =
  `cat > /tmp/pr-body.md <<'EOF'\n${"- one line of the pull request body\n".repeat(PADDING_REPEATS)}EOF\n` +
  "git push -u origin oso-run/gate-probe";
const LONG_PRODUCTION_DEPLOY = `${PRODUCTION_DEPLOY}${" and echo padding".repeat(PADDING_REPEATS)}`;
const A_GATE_CORE_DOES_NOT_KNOW = "frobnicate" as OpenCodeRoute["gate"];
const ARMED_SLICE_SESSION = "ses-armed";

interface Fixture {
  base: string;
  repo: string;
  home: string;
  owner: string;
}

function makeFixture(): Fixture {
  const base = mkdtempSync(join(tmpdir(), "oso-gates-"));
  const repo = join(base, "repo");
  const home = join(base, "home");
  mkdirSync(repo, { recursive: true });
  const init = spawnSync("git", ["init", "-b", "main"], { cwd: repo, encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  mkdirSync(home, { recursive: true });
  return { base, repo, home, owner: publishIdentity(repo).OSO_AGENT };
}

function inHome<T>(fixture: Fixture, run: () => T): T {
  return underFixtureHome(fixture.home, run);
}

function arm(fixture: Fixture, pairs: readonly string[]): void {
  armAs(fixture, fixture.owner, pairs);
}

function armAs(fixture: Fixture, owner: string, pairs: readonly string[]): void {
  armStateUnder(fixture.home, fixture.repo, owner, pairs);
}

function toolCall(tool: string, args: Record<string, unknown>): [ToolExecuteInput, ToolExecuteOutput] {
  return [{ tool, sessionID: "ses-tool", callID: "call-1" }, { args }];
}

function gateOf(gate: string): OpenCodeRoute {
  const route = routeForGate(routes, gate);
  assert.ok(route !== undefined, `no route names the ${gate} gate`);
  return route;
}

function judgeTool(fixture: Fixture, gate: string, tool: string, args: Record<string, unknown>): {
  kind: string;
  message: string;
} {
  const [input, output] = toolCall(tool, args);
  return inHome(fixture, () =>
    runToolGate(gateOf(gate), { ...input, cwd: fixture.repo }, output));
}

test("the route table the adapter runs is the one core derives, and every matcher in it compiles", () => {
  assert.ok(routes.length > 0, "the adapter was handed no routes at all");
  assert.doesNotThrow(() => assertGateRoutesCompile(routes));
  assert.throws(
    () => assertGateRoutesCompile([{ ...gateOf("commit"), matcher: "(unclosed" }]),
    /\(unclosed/,
  );
});

test("an unarmed repository lets a commit through", () => {
  const fixture = makeFixture();
  try {
    const verdict = judgeTool(fixture, "commit", "shell", { command: "git commit -m x" });
    assert.equal(verdict.kind, "allow");
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("a red slice denies the commit in-process, carrying the gate's own remedy", () => {
  const fixture = makeFixture();
  try {
    arm(fixture, ["mode=plan", "active_slice=4", "verify_green=false"]);
    const verdict = judgeTool(fixture, "commit", "shell", { command: "git commit -m x" });
    assert.equal(verdict.kind, "deny");
    assert.match(verdict.message, /oso-code/);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("an armed unattended run denies a production deploy in-process", () => {
  const fixture = makeFixture();
  try {
    arm(fixture, ["auto=running", "auto_change=gate-probe"]);
    const verdict = judgeTool(fixture, "proddeploy", "shell", { command: PRODUCTION_DEPLOY });
    assert.equal(verdict.kind, "deny");
    assert.match(verdict.message, /a production deploy stays with the operator/);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("an armed unattended run lets a long pull request body heredoc and its own branch push through", () => {
  const fixture = makeFixture();
  try {
    arm(fixture, ["auto=running", "auto_change=gate-probe"]);
    const verdict = judgeTool(fixture, "proddeploy", "shell", { command: LONG_PR_BODY_THEN_OWN_BRANCH_PUSH });
    assert.equal(verdict.kind, "allow");
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("an armed unattended run reads a production deploy padded past 3 KiB and denies it as one", () => {
  const fixture = makeFixture();
  try {
    arm(fixture, ["auto=running", "auto_change=gate-probe"]);
    const verdict = judgeTool(fixture, "proddeploy", "shell", { command: LONG_PRODUCTION_DEPLOY });
    assert.equal(verdict.kind, "deny");
    assert.match(verdict.message, /a production deploy stays with the operator/);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("an edit with no slice armed is denied and names the state write that arms one", () => {
  const fixture = makeFixture();
  try {
    arm(fixture, ["mode=plan", "active_slice=none", "verify_green=false"]);
    const verdict = judgeTool(fixture, "edits", "edit", { path: join(fixture.repo, "a.ts") });
    assert.equal(verdict.kind, "deny");
    assert.match(verdict.message, /oso-state/);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

const UNLISTED_TOOLS = ["engram_mem_timeline", "somemcp_do_thing"];
const RELEASE_SHAPED_TOOLS = ["vercel_create_deployment", "npm_publish", "gh_release_create"];
const KNOWN_HARNESS_TOOLS = ["read", "grep", "engram_mem_search", "engram_mem_save", "subagent"];
const PLAN_AWAITING_A_SLICE = ["mode=plan", "active_slice=none", "verify_green=false"];
const MODES_WITH_WORK_UNDER_WAY: readonly (readonly string[])[] = [
  ["mode=plan", "active_slice=4", "verify_green=false"],
];

function underState(pairs: readonly string[], check: (fixture: Fixture) => void): void {
  const fixture = makeFixture();
  try {
    if (pairs.length > 0) arm(fixture, pairs);
    check(fixture);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
}

function unknownGateKinds(fixture: Fixture, tools: readonly string[]): Record<string, string> {
  return Object.fromEntries(tools.map((tool) => [tool, judgeTool(fixture, "unknown", tool, {}).kind]));
}

function everyToolJudged(tools: readonly string[], kind: string): Record<string, string> {
  return Object.fromEntries(tools.map((tool) => [tool, kind]));
}

function installedHarnessFiles(fixture: Fixture): string[] {
  const configHome = join(process.env.XDG_CONFIG_HOME ?? join(fixture.home, ".config"), "opencode");
  return [
    ...["skill", "agent", "command", "plugin", "hooks"].map((directory) => join(configHome, directory, "x.md")),
    join(fixture.home, ".local", "state", "oso-code", "x.state"),
  ];
}

function harnessWriteKinds(fixture: Fixture, target: string): Record<string, string> {
  const patchText = `*** Begin Patch\n*** Update File: ${target}\n@@\n-a\n+b\n*** End Patch`;
  return {
    edit: judgeTool(fixture, "unknown", "edit", { path: target }).kind,
    write: judgeTool(fixture, "unknown", "write", { path: target }).kind,
    patch: judgeTool(fixture, "unknown", "patch", { patchText }).kind,
  };
}

test("an unlisted tool passes the armed unknown-tool gate while a slice is active", () => {
  for (const pairs of MODES_WITH_WORK_UNDER_WAY) {
    underState(pairs, (fixture) => {
      assert.deepEqual(unknownGateKinds(fixture, UNLISTED_TOOLS), everyToolJudged(UNLISTED_TOOLS, "allow"), pairs.join(" "));
    });
  }
});

test("a deploy-, publish- or release-shaped tool is denied in every mode while a state file exists", () => {
  for (const pairs of [...MODES_WITH_WORK_UNDER_WAY, PLAN_AWAITING_A_SLICE]) {
    underState(pairs, (fixture) => {
      assert.deepEqual(unknownGateKinds(fixture, RELEASE_SHAPED_TOOLS), everyToolJudged(RELEASE_SHAPED_TOOLS, "deny"), pairs.join(" "));
      assert.match(judgeTool(fixture, "unknown", "npm_publish", {}).message, /deploy, publish or release/);
    });
  }
});

test("a plan awaiting its slice refuses an unknown tool and names the slice arming, while the harness's known tools pass, write-capable ones included", () => {
  underState(PLAN_AWAITING_A_SLICE, (fixture) => {
    const stranger = judgeTool(fixture, "unknown", "somemcp_do_thing", {});
    assert.equal(stranger.kind, "deny");
    assert.match(stranger.message, /set active_slice=<n>/);
    assert.deepEqual(unknownGateKinds(fixture, KNOWN_HARNESS_TOOLS), everyToolJudged(KNOWN_HARNESS_TOOLS, "allow"));
  });
});

test("edit, write and patch aimed inside the installed harness tree are denied, and aimed at the repository are not", () => {
  underState(MODES_WITH_WORK_UNDER_WAY[0] ?? [], (fixture) => {
    for (const target of installedHarnessFiles(fixture)) {
      assert.deepEqual(harnessWriteKinds(fixture, target), { edit: "deny", write: "deny", patch: "deny" }, target);
    }
    assert.match(judgeTool(fixture, "unknown", "edit", { path: installedHarnessFiles(fixture)[0] }).message, /harness tree/);
    const repositoryFile = join(fixture.repo, "src", "a.ts");
    assert.deepEqual(harnessWriteKinds(fixture, repositoryFile), { edit: "allow", write: "allow", patch: "allow" });
    assert.deepEqual(harnessWriteKinds(fixture, "src/a.ts"), { edit: "allow", write: "allow", patch: "allow" });
  });
});

test("with no state file the unknown-tool gate lets every tool through, harness writes and release-shaped names alike", () => {
  underState([], (fixture) => {
    const tools = [...UNLISTED_TOOLS, ...RELEASE_SHAPED_TOOLS];
    assert.deepEqual(unknownGateKinds(fixture, tools), everyToolJudged(tools, "allow"));
    for (const target of installedHarnessFiles(fixture)) {
      assert.deepEqual(harnessWriteKinds(fixture, target), { edit: "allow", write: "allow", patch: "allow" }, target);
    }
  });
});

test("a gate core cannot run blocks the call fail-closed, carrying the gate error core reports", () => {
  const fixture = makeFixture();
  try {
    const [input, output] = toolCall("shell", { command: "git commit -m x" });
    const verdict = inHome(fixture, () =>
      runToolGate({ ...gateOf("commit"), gate: A_GATE_CORE_DOES_NOT_KNOW }, { ...input, cwd: fixture.repo }, output));
    assert.equal(verdict.kind, "block");
    assert.match(verdict.message, /blocked this call instead of opening the gate/);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("the stale advisory reaches the host as context, spelling this host's own skill prefix", () => {
  const fixture = makeFixture();
  try {
    armAs(fixture, "another-session", ["mode=plan", "active_slice=4", "verify_green=false"]);
    const outcome = inHome(fixture, () =>
      runAdvisoryGate(gateOf("stale"), { sessionID: "ses-other", directory: fixture.repo, moment: "startup" }));
    assert.equal(outcome.kind, "context");
    assert.match(outcome.kind === "context" ? outcome.text : "", /\/oso-plan/);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("a repository with no state at all leaves the stale advisory silent", () => {
  const fixture = makeFixture();
  try {
    const outcome = inHome(fixture, () =>
      runAdvisoryGate(gateOf("stale"), { sessionID: "ses-other", directory: fixture.repo, moment: "startup" }));
    assert.equal(outcome.kind, "silent");
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("teardown produces no advisory of its own", () => {
  const fixture = makeFixture();
  try {
    arm(fixture, ["mode=plan"]);
    const outcome = inHome(fixture, () =>
      runAdvisoryGate(gateOf("teardown"), { sessionID: ARMED_SLICE_SESSION, directory: fixture.repo, moment: "end" }));
    assert.equal(outcome.kind, "silent");
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("a session created over a live unattended run is handed the re-anchor, and over none stays silent", () => {
  const fixture = makeFixture();
  try {
    const created = { type: "session.created", data: { sessionID: "ses-new" } };
    arm(fixture, ["mode=plan", "active_slice=3", "auto=running", "auto_change=demo"]);
    const anchor = inHome(fixture, () => runCreatedSessionAnchor(created, fixture.repo));
    assert.equal(anchor?.kind, "context");
    assert.match(anchor?.kind === "context" ? anchor.text : "", /a run of this repository was in flight/);
    arm(fixture, ["auto=done"]);
    assert.equal(inHome(fixture, () => runCreatedSessionAnchor(created, fixture.repo))?.kind, "silent");
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("only a primary session.created event is anchored", () => {
  const fixture = makeFixture();
  try {
    arm(fixture, ["mode=plan", "active_slice=3", "auto=running", "auto_change=demo"]);
    const child = { type: "session.created", data: { sessionID: "ses-child", parentID: "ses-new" } };
    const idle = { type: "session.idle", data: { sessionID: "ses-new" } };
    assert.equal(inHome(fixture, () => runCreatedSessionAnchor(child, fixture.repo)), undefined);
    assert.equal(inHome(fixture, () => runCreatedSessionAnchor(idle, fixture.repo)), undefined);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("envelope: the shell command line becomes the command the lexer reads", () => {
  const [input, output] = toolCall("shell", { script: "git commit -m x" });
  const envelope = composeEnvelope(input, output);
  assert.equal(envelope.commandLine, "git commit -m x");
  assert.equal(envelope.sessionId, "ses-tool");
  assert.equal(envelope.toolName, "shell");
});

test("envelope: the shell's workdir is the directory the gates judge, the session's directory keeps the identity", () => {
  const [input, output] = toolCall("shell", { command: "git commit -m x", workdir: "back" });
  const envelope = composeEnvelope({ ...input, cwd: "/work/front" }, output);
  assert.equal(envelope.cwd, "/work/front/back");
  assert.equal(envelope.caller.agentSession, publishIdentity("/work/front").OSO_AGENT);
});

test("envelope: a command-bearing tool without a script keeps its command", () => {
  const envelope = composeEnvelope(...toolCall("shell", { command: "echo x" }));
  assert.equal(envelope.commandLine, "echo x");
});

test("envelope: the path argument is the file the edits gate judges, and its absence is the empty name", () => {
  assert.equal(composeEnvelope(...toolCall("edit", { path: "/repo/src/a.ts" })).filePath, "/repo/src/a.ts");
  assert.equal(composeEnvelope(...toolCall("edit", {})).filePath, "");
});

test("envelope: patch's patchText is the body the unknown-tool gate reads target paths from, and its absence is empty", () => {
  const patchText = "*** Begin Patch\n*** Add File: a.ts\n+x\n*** End Patch";
  assert.equal(composeEnvelope(...toolCall("patch", { patchText })).patchText, patchText);
  assert.equal(composeEnvelope(...toolCall("patch", {})).patchText, "");
});

test("envelope: cwd falls back to the process working directory", () => {
  const envelope = composeEnvelope({ tool: "shell" }, { args: {} });
  assert.equal(envelope.cwd, process.cwd());
});

test("envelope: the caller it carries names this host, its own root identity and the installed state binary", () => {
  const fixture = makeFixture();
  try {
    const [input, output] = toolCall("shell", {});
    const envelope = composeEnvelope({ ...input, cwd: fixture.repo }, output);
    assert.deepEqual(envelope.caller, {
      host: "opencode",
      agentSession: fixture.owner,
      stateBin: stateBinPath(),
    });
    assert.notEqual(envelope.caller.agentSession, envelope.sessionId);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test("lifecycle envelope: the moment becomes the source every SessionStart gate reads, and end names none", () => {
  const startup = composeLifecycleEnvelope({ sessionID: "s", directory: process.cwd(), moment: "startup" });
  const compact = composeLifecycleEnvelope({ sessionID: "s", directory: process.cwd(), moment: "compact" });
  const end = composeLifecycleEnvelope({ sessionID: "s", directory: process.cwd(), moment: "end" });
  assert.deepEqual([startup.source, compact.source, end.source], ["startup", "compact", ""]);
});

test("matcher: an edits matcher applies to the native writers and nothing else", () => {
  const matcher = gateOf("edits").matcher;
  assert.equal(matchesTool(matcher, "edit"), true);
  assert.equal(matchesTool(matcher, "write"), true);
  assert.equal(matchesTool(matcher, "patch"), true);
  assert.equal(matchesTool(matcher, "shell"), false);
  assert.equal(matchesTool(matcher, "read"), false);
});

function gatesDenying(fixture: Fixture, tool: string): string[] {
  const [input, output] = toolCall(tool, { path: join(fixture.repo, "a.ts") });
  return routes
    .filter((route) => route.hook === "execute.before" && matchesTool(route.matcher, tool))
    .filter((route) => inHome(fixture, () => runToolGate(route, { ...input, cwd: fixture.repo }, output)).kind === "deny")
    .map((route) => route.gate);
}

function underPlanWithNoSlice(check: (fixture: Fixture) => void): void {
  const fixture = makeFixture();
  try {
    arm(fixture, ["mode=plan", "active_slice=none", "verify_green=false"]);
    check(fixture);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
}

test("a plan with no slice has the edits gate deny every real edit tool routed through the route table", () => {
  underPlanWithNoSlice((fixture) => {
    const editTools = ["edit", "write", "patch", "fallow_fix_apply", "myserver_fix_apply"];
    const slippedPast = editTools.filter((tool) => !gatesDenying(fixture, tool).includes("edits"));
    assert.deepEqual(slippedPast, []);
  });
});

test("a plan with no slice leaves a tool that merely contains an edit tool's name to the gates that name it", () => {
  underPlanWithNoSlice((fixture) => {
    const lookalikes = ["todowrite", "notebook_editor", "rewrite_fix_apply_report"];
    const overBlocked = lookalikes.filter((tool) => gatesDenying(fixture, tool).includes("edits"));
    assert.deepEqual(overBlocked, []);
  });
});

test("matcher: every tool-call matcher names its tools exactly, so a longer name that contains one is no match", () => {
  assert.equal(matchesTool(gateOf("commit").matcher, "shell"), true);
  assert.equal(matchesTool(gateOf("commit").matcher, "shell_output"), false);
  assert.equal(matchesTool(gateOf("proddeploy").matcher, "shell"), true);
  assert.equal(matchesTool(gateOf("proddeploy").matcher, "vercel_deploy_to_production"), true);
  assert.equal(matchesTool(gateOf("proddeploy").matcher, "shell_output"), false);
});

test("matcher: a catch-all matcher applies to any tool", () => {
  assert.equal(matchesTool(gateOf("unknown").matcher, "anything_else"), true);
});

test("matcher: a matcher no regular expression compiles from is a broken route table, never an empty match set", () => {
  assert.throws(() => matchesTool("(unclosed", "shell"), /gate route table/);
});

test("the state binary the caller names is the operator's own when they publish one, and the plugin's sibling otherwise", () => {
  const published = join(tmpdir(), "published-oso-state");
  const previous = process.env.OSO_STATE_BIN;
  try {
    process.env.OSO_STATE_BIN = published;
    assert.equal(stateBinPath(), published);
    delete process.env.OSO_STATE_BIN;
    assert.equal(stateBinPath(), resolve(dirname(fileURLToPath(import.meta.url)), "..", "bin", "oso-state"));
  } finally {
    restoreEnv("OSO_STATE_BIN", previous);
  }
});

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}
