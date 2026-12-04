import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  launchWave,
  messageOf,
  pinnedSessionTransport,
  type SessionTransport,
  type WaveChildReport,
  type WaveChildStart,
  type WaveRequest,
} from "./wave.ts";

const COMMIT_ENV = {
  GIT_AUTHOR_NAME: "Wave Test",
  GIT_AUTHOR_EMAIL: "wave@test.local",
  GIT_COMMITTER_NAME: "Wave Test",
  GIT_COMMITTER_EMAIL: "wave@test.local",
};

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...COMMIT_ENV },
  });
  assert.equal(result.status, 0, result.stderr ?? "");
  return result.stdout ?? "";
}

function fixtureRepo(): string {
  const repoDir = mkdtempSync(join(tmpdir(), "oso-wave-repo-"));
  git(repoDir, "init", "-b", "main");
  git(repoDir, "config", "user.name", "Wave Test");
  git(repoDir, "config", "user.email", "wave@test.local");
  writeFileSync(join(repoDir, "marker.txt"), "fixture\n");
  git(repoDir, "add", "marker.txt");
  git(repoDir, "commit", "-m", "fixture");
  return repoDir;
}

interface WorktreeRequest {
  repoDir: string;
  root: string;
  name: string;
  branch: string;
}

function addWorktree(request: WorktreeRequest): string {
  const path = join(request.root, request.name);
  const head = git(request.repoDir, "rev-parse", "HEAD").trim();
  git(request.repoDir, "worktree", "add", "-b", request.branch, path, head);
  return path;
}

interface WavePair {
  repoDir: string;
  applierWorktree: string;
  verifierWorktree: string;
}

async function withWavePair(fn: (pair: WavePair) => void | Promise<void>): Promise<void> {
  const repoDir = fixtureRepo();
  const worktreeRoot = mkdtempSync(join(tmpdir(), "oso-wave-worktrees-"));
  try {
    await fn({
      repoDir,
      applierWorktree: addWorktree({ repoDir, root: worktreeRoot, name: "child-a", branch: "oso/wave/a" }),
      verifierWorktree: addWorktree({ repoDir, root: worktreeRoot, name: "child-b", branch: "oso/wave/b" }),
    });
  } finally {
    rmSync(worktreeRoot, { recursive: true, force: true });
    rmSync(repoDir, { recursive: true, force: true });
  }
}

type WaveOutcome = WaveChildStart | WaveChildReport;

async function waveOutcomes(request: Omit<WaveRequest, "rail">): Promise<WaveOutcome[]> {
  const reports: WaveChildReport[] = [];
  const starts = await launchWave({
    ...request,
    rail: {
      expect: () => {},
      deliver: async (report) => {
        reports.push(report);
      },
    },
  });
  const launched = starts.filter((start) => start.outcome === "launched").length;
  for (let tick = 0; reports.length < launched; tick += 1) {
    assert.ok(tick < 1_000, `${launched} reports were expected and ${reports.length} arrived`);
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  return starts.map((start) => reports.find((report) => report.sessionID === start.sessionID) ?? start);
}

function withoutReader(transport: Omit<SessionTransport, "find">): SessionTransport {
  return { ...transport, find: async ({ sessionID }) => {
    throw new Error(`no session record for ${sessionID}`);
  } };
}

interface TransportLog {
  created: Array<{ directory: string; title: string; parentSessionID: string; hostAgent: string }>;
  prompted: Array<{ sessionID: string; directory: string; hostAgent: string; prompt: string }>;
  order: string[];
}

function recordingTransport(
  reply: (entry: { sessionID: string; hostAgent: string }) => Promise<string>,
  createDelayMs: (directory: string) => number = () => 0,
): { transport: SessionTransport; log: TransportLog } {
  const log: TransportLog = { created: [], prompted: [], order: [] };
  const opened = new Map<string, { directory: string; hostAgent: string }>();
  const transport: SessionTransport = {
    create: async (request) => {
      const delay = createDelayMs(request.directory);
      if (delay > 0) {
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
      log.created.push(request);
      log.order.push(`create:${request.directory}`);
      const id = `ses-${log.created.length}`;
      opened.set(id, { directory: request.directory, hostAgent: request.hostAgent });
      return { id, directory: request.directory };
    },
    find: async ({ sessionID }) => {
      const child = opened.get(sessionID);
      if (child === undefined) {
        throw new Error(`no session record for ${sessionID}`);
      }
      return { id: sessionID, directory: child.directory, parentSessionID: "ses-root", hostAgent: child.hostAgent };
    },
    send: async (request) => {
      const child = opened.get(request.sessionID) ?? { directory: "", hostAgent: "" };
      log.prompted.push({ ...request, ...child });
      log.order.push(`prompt:${request.sessionID}`);
    },
    awaitReply: async ({ sessionID }) => reply({ sessionID, hostAgent: opened.get(sessionID)?.hostAgent ?? "" }),
    interrupt: async (request) => {
      log.order.push(`interrupt:${request.sessionID}`);
    },
  };
  return { transport, log };
}

function resultFor(results: readonly WaveOutcome[], worktree: string): WaveOutcome {
  const found = results.find((result) => result.worktree === worktree);
  assert.ok(found, `no result for ${worktree}`);
  return found;
}

function promptSentTo(log: TransportLog, worktree: string): string {
  const sent = log.prompted.find((entry) => entry.directory === worktree);
  assert.ok(sent, `no prompt was sent to ${worktree}`);
  return sent.prompt;
}

test("an applier and a verifier each run in a session pinned to their own worktree", async () => {
  await withWavePair(async (pair) => {
    const { transport, log } = recordingTransport(async ({ hostAgent }) =>
      hostAgent === "oso-applier" ? "files: a.ts\nstatus: done\n" : "verdict: pass\n");
    const results = await waveOutcomes({
      launches: [
        { worktree: pair.applierWorktree, agent: "applier", hostAgent: "oso-applier", prompt: "build slice a" },
        { worktree: pair.verifierWorktree, agent: "verifier", hostAgent: "oso-verifier", prompt: "verify slice a" },
      ],
      transport,
      projectDirectory: pair.repoDir,
      parentSessionID: "ses-root",
      timeoutMs: 5_000,
    });

    assert.deepEqual(log.created.map((entry) => entry.directory).sort(), [pair.applierWorktree, pair.verifierWorktree].sort());
    assert.deepEqual(log.prompted.map((entry) => entry.directory).sort(), [pair.applierWorktree, pair.verifierWorktree].sort());
    assert.deepEqual(log.prompted.map((entry) => entry.hostAgent).sort(), ["oso-applier", "oso-verifier"]);
    assert.deepEqual(log.created.map((entry) => entry.parentSessionID), ["ses-root", "ses-root"]);

    const applier = resultFor(results, pair.applierWorktree);
    assert.equal(applier.outcome, "reported");
    assert.equal(applier.outcome === "reported" && applier.verdict.status, "done");
    const verifier = resultFor(results, pair.verifierWorktree);
    assert.equal(verifier.outcome === "reported" && verifier.verdict.verdict, "pass");
    assert.equal(verifier.outcome === "reported" && verifier.raw, "verdict: pass\n");
  });
});

test("the verifier child's prompt carries the three-block package under one header and no other line of the applier's report", async () => {
  await withWavePair(async (pair) => {
    const proofBlock = [
      "proof:",
      "  - criterion: the verifier child is handed the block",
      "    probe: read the prompt the wave sent that child",
      "    observed: the block arrived under one header",
      "scan:",
      "  - cmd: oso-state scan comments SLICE_START  exit: 0  hits: none",
      "decisions_used:",
      "  - C1-D4",
    ].join("\n");
    const applierReport = ["status: done", "files: wave.ts — the seam", proofBlock, "findings: none — the assignment carried none"].join("\n");
    const { transport, log } = recordingTransport(async ({ hostAgent }) =>
      hostAgent === "oso-applier" ? applierReport : "verdict: pass\n");

    await waveOutcomes({
      launches: [
        { worktree: pair.applierWorktree, agent: "applier", hostAgent: "oso-applier", prompt: "build slice a" },
        { worktree: pair.verifierWorktree, agent: "verifier", hostAgent: "oso-verifier", prompt: "verify slice a", applierProof: proofBlock },
      ],
      transport,
      projectDirectory: pair.repoDir,
      parentSessionID: "ses-root",
      timeoutMs: 5_000,
    });

    const verifierPrompt = promptSentTo(log, pair.verifierWorktree);
    assert.equal(verifierPrompt, `verify slice a\n\n=== applier_proof ===\n${proofBlock}`);
    assert.deepEqual(applierReport.split("\n").filter((line) => verifierPrompt.includes(line)), proofBlock.split("\n"));
    assert.equal(promptSentTo(log, pair.applierWorktree), "build slice a");
  });
});

test("an applier child handed applier_proof is blocked by the field's name before its session opens, and its verifier sibling still reports", async () => {
  await withWavePair(async (pair) => {
    const proofBlock = "proof:\n  - criterion: the field reaches a verifier child only";
    const { transport, log } = recordingTransport(async () => "verdict: pass\n");
    const results = await waveOutcomes({
      launches: [
        { worktree: pair.applierWorktree, agent: "applier", hostAgent: "oso-applier", prompt: "build slice a", applierProof: proofBlock },
        { worktree: pair.verifierWorktree, agent: "verifier", hostAgent: "oso-verifier", prompt: "verify slice a", applierProof: proofBlock },
      ],
      transport,
      projectDirectory: pair.repoDir,
      parentSessionID: "ses-root",
      timeoutMs: 5_000,
    });

    const refused = resultFor(results, pair.applierWorktree);
    assert.equal(refused.outcome, "blocked");
    assert.match(refused.outcome === "blocked" ? refused.reason : "", /applier_proof/);
    assert.deepEqual(log.created.map((entry) => entry.directory), [pair.verifierWorktree]);
    assert.deepEqual(log.prompted.map((entry) => entry.directory), [pair.verifierWorktree]);
    assert.equal(resultFor(results, pair.verifierWorktree).outcome, "reported");
  });
});

test("the readiness barrier opens every child session before any child is prompted", async () => {
  await withWavePair(async (pair) => {
    const { transport, log } = recordingTransport(
      async () => "status: done\n",
      (directory) => (directory === pair.applierWorktree ? 30 : 0),
    );
    await waveOutcomes({
      launches: [
        { worktree: pair.applierWorktree, agent: "applier", hostAgent: "oso-applier", prompt: "slow" },
        { worktree: pair.verifierWorktree, agent: "verifier", hostAgent: "oso-verifier", prompt: "fast" },
      ],
      transport,
      projectDirectory: pair.repoDir,
      parentSessionID: "ses-root",
      timeoutMs: 5_000,
    });
    const lastCreate = log.order.map((entry) => entry.startsWith("create:")).lastIndexOf(true);
    const firstPrompt = log.order.findIndex((entry) => entry.startsWith("prompt:"));
    assert.ok(lastCreate >= 0, `no create recorded: ${log.order.join(", ")}`);
    assert.ok(firstPrompt > lastCreate, `a prompt preceded a create: ${log.order.join(", ")}`);
  });
});

test("a path that is not a worktree of this project is blocked before any session is opened", async () => {
  await withWavePair(async (pair) => {
    const strangerRepo = fixtureRepo();
    const strangerRoot = mkdtempSync(join(tmpdir(), "oso-wave-stranger-"));
    const strangerWorktree = addWorktree(
      { repoDir: strangerRepo, root: strangerRoot, name: "child-x", branch: "oso/wave/x" },
    );
    const { transport, log } = recordingTransport(async () => "status: done\n");
    const results = await waveOutcomes({
      launches: [
        { worktree: pair.repoDir, agent: "applier", hostAgent: "oso-applier", prompt: "the main checkout is not a worktree" },
        { worktree: strangerWorktree, agent: "applier", hostAgent: "oso-applier", prompt: "another repository" },
        { worktree: "relative/path", agent: "verifier", hostAgent: "oso-verifier", prompt: "not absolute" },
      ],
      transport,
      projectDirectory: pair.repoDir,
      parentSessionID: "ses-root",
      timeoutMs: 5_000,
    });
    rmSync(strangerRoot, { recursive: true, force: true });
    rmSync(strangerRepo, { recursive: true, force: true });

    assert.deepEqual(log.created, []);
    assert.deepEqual(log.prompted, []);
    assert.equal(results.every((result) => result.outcome === "blocked"), true);
    assert.match(results[0]!.outcome === "blocked" ? results[0]!.reason : "", /is the main checkout, which an applier child may run in only as the single applier child of a call/);
    assert.match(results[1]!.outcome === "blocked" ? results[1]!.reason : "", /belongs to .*, not to this project/);
    assert.match(results[2]!.outcome === "blocked" ? results[2]!.reason : "", /is not an absolute path/);
  });
});

test("a host that opens the child somewhere else is blocked instead of prompted", async () => {
  await withWavePair(async (pair) => {
    const prompted: string[] = [];
    const transport = withoutReader({
      create: async (request) => ({ id: "ses-drifted", directory: `${request.directory}-elsewhere` }),
      send: async (request) => {
        prompted.push(request.sessionID);
      },
      awaitReply: async () => "status: done\n",
      interrupt: async () => {},
    });
    const results = await waveOutcomes({
      launches: [{ worktree: pair.applierWorktree, agent: "applier", hostAgent: "oso-applier", prompt: "build" }],
      transport,
      projectDirectory: pair.repoDir,
      parentSessionID: "ses-root",
      timeoutMs: 5_000,
    });
    assert.deepEqual(prompted, []);
    assert.equal(results[0]!.outcome, "blocked");
    assert.match(
      results[0]!.outcome === "blocked" ? results[0]!.reason : "",
      /the host pinned the child session to .*-elsewhere, not to /,
    );
  });
});

test("a child that outlives its bound is aborted and comes back blocked, never as a verdict", async () => {
  await withWavePair(async (pair) => {
    const interrupted: Array<{ sessionID: string }> = [];
    const transport = withoutReader({
      create: async (request) => ({ id: "ses-runaway", directory: request.directory }),
      send: async () => {},
      awaitReply: () => new Promise<string>(() => {}),
      interrupt: async (request) => {
        interrupted.push(request);
      },
    });
    const results = await waveOutcomes({
      launches: [{ worktree: pair.applierWorktree, agent: "applier", hostAgent: "oso-applier", prompt: "never replies" }],
      transport,
      projectDirectory: pair.repoDir,
      parentSessionID: "ses-root",
      timeoutMs: 40,
    });
    assert.equal(results[0]!.outcome, "blocked");
    assert.equal("verdict" in results[0]!, false);
    assert.match(results[0]!.outcome === "blocked" ? results[0]!.reason : "", /the child turn did not complete: the 40ms bound expired/);
    assert.deepEqual(interrupted, [{ sessionID: "ses-runaway" }]);
  });
});

test("a child whose abort also fails names both failures and never loses the cause", async () => {
  await withWavePair(async (pair) => {
    const transport = withoutReader({
      create: async (request) => ({ id: "ses-stuck", directory: request.directory }),
      send: async () => {},
      awaitReply: async () => {
        throw new Error("the child turn exploded");
      },
      interrupt: async () => {
        throw new Error("abort refused");
      },
    });
    const results = await waveOutcomes({
      launches: [{ worktree: pair.applierWorktree, agent: "applier", hostAgent: "oso-applier", prompt: "explodes" }],
      transport,
      projectDirectory: pair.repoDir,
      parentSessionID: "ses-root",
      timeoutMs: 5_000,
    });
    const reason = results[0]!.outcome === "blocked" ? results[0]!.reason : "";
    assert.match(reason, /the child turn exploded/);
    assert.match(reason, /the child session was left running: abort refused/);
  });
});

test("a blocked child leaves its siblings reporting intact", async () => {
  await withWavePair(async (pair) => {
    const transport = withoutReader({
      create: async (request) => {
        if (request.directory === pair.verifierWorktree) {
          throw new Error("the host refused the session");
        }
        return { id: "ses-a", directory: request.directory };
      },
      send: async () => {},
      awaitReply: async () => "status: done\n",
      interrupt: async () => {},
    });
    const results = await waveOutcomes({
      launches: [
        { worktree: pair.applierWorktree, agent: "applier", hostAgent: "oso-applier", prompt: "build" },
        { worktree: pair.verifierWorktree, agent: "verifier", hostAgent: "oso-verifier", prompt: "verify" },
      ],
      transport,
      projectDirectory: pair.repoDir,
      parentSessionID: "ses-root",
      timeoutMs: 5_000,
    });
    assert.equal(resultFor(results, pair.applierWorktree).outcome, "reported");
    const blocked = resultFor(results, pair.verifierWorktree);
    assert.equal(blocked.outcome, "blocked");
    assert.match(
      blocked.outcome === "blocked" ? blocked.reason : "",
      /the child session could not be created: the host refused the session/,
    );
  });
});

test("a child that reports without a verdict line is never read as a verdict", async () => {
  await withWavePair(async (pair) => {
    const { transport } = recordingTransport(async () => "I finished the work.\n");
    const results = await waveOutcomes({
      launches: [{ worktree: pair.applierWorktree, agent: "applier", hostAgent: "oso-applier", prompt: "build" }],
      transport,
      projectDirectory: pair.repoDir,
      parentSessionID: "ses-root",
      timeoutMs: 5_000,
    });
    const only = results[0]!;
    assert.equal(only.outcome, "reported");
    assert.equal(only.outcome === "reported" && only.verdict.status, undefined);
    assert.equal(only.outcome === "reported" && only.verdict.verdict, undefined);
  });
});

function childSessionHost(messagesOf: () => unknown[], calls: Array<Record<string, unknown>> = []) {
  return {
    create: async (input: Record<string, unknown>) => {
      calls.push({ call: "create", ...input });
      return { id: "ses-host" };
    },
    move: async (input: Record<string, unknown>) => {
      calls.push({ call: "move", ...input });
    },
    wait: async (input: Record<string, unknown>) => {
      calls.push({ call: "wait", ...input });
    },
    get: async () => ({ id: "ses-host", parentID: "ses-root", agent: "oso-applier", location: { directory: "/wt/a" } }),
    prompt: async (input: Record<string, unknown>) => {
      calls.push({ call: "prompt", ...input });
    },
    context: async () => messagesOf(),
    interrupt: async (input: Record<string, unknown>) => {
      calls.push({ call: "interrupt", ...input });
      return { interrupted: true };
    },
  } as unknown as Parameters<typeof pinnedSessionTransport>[0];
}

const FINISHED_TURN = [
  { type: "user", text: "build" },
  { type: "assistant", content: [{ type: "reasoning", text: "thinking" }, { type: "text", text: "status: done" }] },
  { type: "idle", outcome: "succeeded" },
];

test("pinnedSessionTransport opens the child under its parent, moves it to the worktree, and reads the pinned directory back", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const transport = pinnedSessionTransport(childSessionHost(() => FINISHED_TURN, calls));

  const created = await transport.create({ directory: "/wt/a", title: "oso-applier in /wt/a", parentSessionID: "ses-root", hostAgent: "oso-applier" });
  assert.deepEqual(created, { id: "ses-host", directory: "/wt/a" });
  await transport.send({ sessionID: "ses-host", prompt: "build" });
  assert.equal(await transport.awaitReply({ sessionID: "ses-host" }), "status: done");
  await transport.interrupt({ sessionID: "ses-host" });

  assert.deepEqual(calls, [
    { call: "create", location: { directory: "/wt/a" }, title: "oso-applier in /wt/a", agent: "oso-applier", parentID: "ses-root" },
    { call: "move", sessionID: "ses-host", directory: "/wt/a" },
    { call: "wait", sessionID: "ses-host" },
    { call: "prompt", sessionID: "ses-host", text: "build" },
    { call: "wait", sessionID: "ses-host" },
    { call: "interrupt", sessionID: "ses-host" },
  ]);
});

test("pinnedSessionTransport reads an existing child's parent, agent and pinned directory back", async () => {
  const transport = pinnedSessionTransport(childSessionHost(() => []));
  assert.deepEqual(
    await transport.find({ sessionID: "ses-host" }),
    { id: "ses-host", directory: "/wt/a", parentSessionID: "ses-root", hostAgent: "oso-applier" },
  );
});

test("pinnedSessionTransport omits a parent id the wave never supplied", async () => {
  const calls: Array<Record<string, unknown>> = [];
  await pinnedSessionTransport(childSessionHost(() => [], calls)).create({ directory: "/wt/a", title: "t", parentSessionID: "", hostAgent: "oso-applier" });
  assert.equal(calls[0]?.parentID, undefined);
});

test("a turn that ended failed fails loud and keeps the host's cause", async () => {
  const failed = [{ type: "user", text: "p" }, { type: "idle", outcome: "failed", error: { message: "Agent not found" } }];
  await assert.rejects(
    () => pinnedSessionTransport(childSessionHost(() => failed)).awaitReply({ sessionID: "ses" }),
    /the child turn ended failed: Agent not found/,
  );
});

test("a turn the host never closed fails loud instead of parsing the previous turn's reply", async () => {
  const unfinished = [...FINISHED_TURN, { type: "user", text: "again" }];
  await assert.rejects(
    () => pinnedSessionTransport(childSessionHost(() => unfinished)).awaitReply({ sessionID: "ses" }),
    /no end of turn/,
  );
});

test("a closed turn with no assistant reply fails loud instead of parsing to an empty verdict", async () => {
  const silent = [{ type: "user", text: "p" }, { type: "idle", outcome: "succeeded" }];
  await assert.rejects(
    () => pinnedSessionTransport(childSessionHost(() => silent)).awaitReply({ sessionID: "ses" }),
    /no assistant reply/,
  );
});

test("messageOf names an error, a string and a host error record without losing the cause", () => {
  assert.equal(messageOf(new Error("boom")), "boom");
  assert.equal(messageOf("plain"), "plain");
  assert.equal(messageOf({ message: "server said no" }), "server said no");
  assert.equal(messageOf({ data: { message: "unknown project" }, name: "BadRequestError" }), "unknown project");
  assert.equal(messageOf({ name: "NotFoundError" }), "NotFoundError");
  assert.match(messageOf({}), /an unnamed failure/);
});
