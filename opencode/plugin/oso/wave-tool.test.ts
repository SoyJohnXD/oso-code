import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fakeChildSessions, noticesOnceDelivered } from "../../test-support/child-sessions.ts";
import type { OsoToolContext, ToolHost } from "./tool.ts";
import { appendWave, setProfile, stateFileFor, wavesFileFor } from "@oso-code/core";
import { waveTool } from "./wave-tool.ts";

const COMMIT_ENV = {
  GIT_AUTHOR_NAME: "Wave Tool Test",
  GIT_AUTHOR_EMAIL: "wave-tool@test.local",
  GIT_COMMITTER_NAME: "Wave Tool Test",
  GIT_COMMITTER_EMAIL: "wave-tool@test.local",
};

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...COMMIT_ENV } });
  assert.equal(result.status, 0, result.stderr ?? "");
  return result.stdout ?? "";
}

interface ToolFixture {
  repoDir: string;
  applierWorktree: string;
  verifierWorktree: string;
}

async function withToolFixture(fn: (fixture: ToolFixture) => Promise<void>): Promise<void> {
  const base = mkdtempSync(join(tmpdir(), "oso-wave-tool-"));
  const repoDir = join(base, "repo");
  mkdirSync(repoDir);
  git(repoDir, "init", "-b", "main");
  git(repoDir, "config", "user.name", "Wave Tool Test");
  git(repoDir, "config", "user.email", "wave-tool@test.local");
  writeFileSync(join(repoDir, "marker.txt"), "fixture\n");
  git(repoDir, "add", "marker.txt");
  git(repoDir, "commit", "-m", "fixture");
  const head = git(repoDir, "rev-parse", "HEAD").trim();
  const applierWorktree = join(base, "wt-applier");
  const verifierWorktree = join(base, "wt-verifier");
  git(repoDir, "worktree", "add", "-b", "oso/tool/a", applierWorktree, head);
  git(repoDir, "worktree", "add", "-b", "oso/tool/b", verifierWorktree, head);
  try {
    await fn({ repoDir, applierWorktree, verifierWorktree });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

function replyingSessions(replyOf: (directory: string) => string) {
  return fakeChildSessions((directory) => ({ outcome: "succeeded", reply: replyOf(directory) }));
}

function hostIn(directory: string, children: ReturnType<typeof fakeChildSessions>): ToolHost {
  return { session: children.api, directoryOf: async () => directory } as unknown as ToolHost;
}

const CALL = { sessionID: "ses-root" } as unknown as OsoToolContext;

function contentOf(result: { content?: unknown }): string {
  return String(result.content);
}

test("oso_wave declares the children the model must name and the two agents it accepts", () => {
  const tool = waveTool(hostIn(process.cwd(), replyingSessions(() => "")));
  const children = (tool.input as { properties: { children: unknown } }).properties.children as {
    type: string;
    items: { required: string[]; properties: Record<string, { type?: string; enum?: string[] }> };
  };
  assert.equal(children.type, "array");
  assert.deepEqual(children.items.required, ["agent", "prompt"]);
  assert.deepEqual(children.items.properties.agent?.enum, ["applier", "verifier"]);
  assert.equal(children.items.properties.applier_proof?.type, "string");
  assert.match(tool.description, /worktree/);
});

function recordWave(repoDir: string, slices: Array<{ slice: string; risk: "low" | "high" }>): void {
  const members = slices.map((member) => ({ ...member, place: "worktree" as const, files: [] }));
  appendWave(wavesFileFor(stateFileFor(repoDir)), { wave: "wave-1", slices: members, session: "ses-root", change: null, start: null, branch: null, checkout: null });
}

async function appliersOpenedFor(fixture: ToolFixture, slice: string): Promise<string[]> {
  const children = replyingSessions(() => "status: done\n");
  await waveTool(hostIn(fixture.repoDir, children)).execute(
    { children: [{ worktree: fixture.applierWorktree, agent: "applier", prompt: "build the slice", slice }] },
    CALL,
  );
  return children.created.map((child) => child.agent ?? "");
}

test("oso_wave opens an applier child on the variant agent of the tier its slice's recorded risk routes to under the strong preset", async () => {
  await withToolFixture(async (fixture) => {
    setProfile(fixture.repoDir, "strong", []);
    recordWave(fixture.repoDir, [{ slice: "s1", risk: "high" }]);
    assert.deepEqual(await appliersOpenedFor(fixture, "s1"), ["oso-applier-strong"]);
  });
});

test("oso_wave opens a low-risk slice's applier on oso-applier and a high-risk one on oso-applier-strong under the normal preset, and a slice with no recorded risk on oso-applier", async () => {
  await withToolFixture(async (fixture) => {
    setProfile(fixture.repoDir, "normal", []);
    recordWave(fixture.repoDir, [{ slice: "s1", risk: "low" }, { slice: "s2", risk: "high" }]);
    assert.deepEqual(await appliersOpenedFor(fixture, "s1"), ["oso-applier"]);
    assert.deepEqual(await appliersOpenedFor(fixture, "s2"), ["oso-applier-strong"]);
    assert.deepEqual(await appliersOpenedFor(fixture, "s9"), ["oso-applier"]);
  });
});

test("oso_wave refuses a slice id on a verifier child, since only an applier child routes by its slice", async () => {
  await withToolFixture(async (fixture) => {
    await assert.rejects(
      () => waveTool(hostIn(fixture.repoDir, replyingSessions(() => "verdict: pass\n"))).execute(
        { children: [{ worktree: fixture.verifierWorktree, agent: "verifier", prompt: "verify", slice: "s1" }] },
        CALL,
      ),
      /oso_wave child 0 names a slice, which only an applier child may/,
    );
  });
});

test("oso_wave hands the three applier_proof blocks to a verifier child under one header and blocks an applier child that names it", async () => {
  await withToolFixture(async (fixture) => {
    const proofBlock = [
      "proof:",
      "  - criterion: the field reaches a verifier child only",
      "scan:",
      "  - cmd: oso-state scan comments SLICE_START  exit: 0  hits: none",
      "decisions_used:",
      "  - C1-D4",
    ].join("\n");
    const children = replyingSessions(() => "verdict: pass\n");
    const result = await waveTool(hostIn(fixture.repoDir, children)).execute(
      {
        children: [
          { worktree: fixture.applierWorktree, agent: "applier", prompt: "build the slice", applier_proof: proofBlock },
          { worktree: fixture.verifierWorktree, agent: "verifier", prompt: "verify the slice", applier_proof: proofBlock },
        ],
      },
      CALL,
    );

    assert.deepEqual(children.turns, [
      { directory: fixture.verifierWorktree, text: `verify the slice\n\n=== applier_proof ===\n${proofBlock}` },
    ]);
    assert.equal(result.metadata?.blocked, 1);
    assert.match(contentOf(result), /\(applier\) — blocked: .*applier_proof/);
  });
});

test("oso_wave runs both children in their own worktrees and delivers each verdict into the calling session", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions((directory) =>
      directory === fixture.applierWorktree
        ? "files: a.ts — the slice\nstatus: done\n"
        : "verdict: pass\n");
    const result = await waveTool(hostIn(fixture.repoDir, children)).execute(
      {
        children: [
          { worktree: fixture.applierWorktree, agent: "applier", prompt: "build the slice" },
          { worktree: fixture.verifierWorktree, agent: "verifier", prompt: "verify the slice" },
        ],
      },
      CALL,
    );

    const worktrees = [fixture.applierWorktree, fixture.verifierWorktree].sort();
    assert.deepEqual(children.created.map((child) => child.directory).sort(), worktrees);
    assert.deepEqual(children.moved.slice().sort(), worktrees);
    assert.deepEqual(children.turns.map((turn) => turn.directory).sort(), worktrees);
    assert.deepEqual(children.created.map((child) => child.agent).sort(), ["oso-applier", "oso-verifier"]);
    assert.deepEqual(children.created.map((child) => child.parentID), ["ses-root", "ses-root"]);
    assert.deepEqual(result.metadata, { title: "wave: 2 children launched", children: 2, blocked: 0, sessions: ["ses-child-1", "ses-child-2"] });
    const reports = (await noticesOnceDelivered(children, 2)).map((notice) => notice.text).join("\n");
    assert.match(reports, /\(applier, session ses-child-\d\) — status: done ===/);
    assert.match(reports, /files: a\.ts — the slice/);
    assert.match(reports, /\(verifier, session ses-child-\d\) — verdict: pass ===/);
  });
});

test("oso_wave reports a child it could not pin as blocked and never as a verdict", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions(() => "status: done\n");
    const result = await waveTool(hostIn(fixture.repoDir, children)).execute(
      {
        children: [
          { worktree: fixture.applierWorktree, agent: "applier", prompt: "build the slice" },
          { worktree: "relative/tree", agent: "verifier", prompt: "verify from a relative path" },
        ],
      },
      CALL,
    );
    assert.deepEqual(children.created.map((child) => child.directory), [fixture.applierWorktree]);
    assert.deepEqual(result.metadata, { title: "wave: 2 children, 1 blocked", children: 2, blocked: 1, sessions: ["ses-child-1"] });
    assert.match(contentOf(result), /\(verifier\) — blocked: relative\/tree is not an absolute path ===/);
  });
});

test("oso_wave refuses a call the model shaped wrongly", async () => {
  const tool = waveTool(hostIn(process.cwd(), replyingSessions(() => "status: done\n")));
  const call = CALL;
  await assert.rejects(() => tool.execute({}, call), /needs a children array/);
  await assert.rejects(() => tool.execute({ children: [] }, call), /needs a children array/);
  await assert.rejects(
    () => tool.execute({ children: [{ worktree: "/wt/a", agent: "reviewer", prompt: "p" }] }, call),
    /needs agent "applier" or "verifier"/,
  );
  await assert.rejects(
    () => tool.execute({ children: [{ agent: "applier", prompt: "p" }] }, call),
    /needs a worktree path/,
  );
  await assert.rejects(
    () => tool.execute({ children: [{ worktree: "/wt/a", agent: "applier" }] }, call),
    /needs a prompt/,
  );
  await assert.rejects(
    () => tool.execute({ children: [{ worktree: "/wt/a", agent: "verifier", prompt: "p", applier_proof: 7 }] }, call),
    /needs applier_proof as the applier's three report blocks/,
  );
});

test("oso_wave refuses to run in a directory that is no repository", async () => {
  const outside = mkdtempSync(join(tmpdir(), "oso-wave-tool-outside-"));
  await assert.rejects(
    () => waveTool(hostIn(outside, replyingSessions(() => "status: done\n"))).execute({ children: [{ worktree: "/wt/a", agent: "applier", prompt: "p" }] }, CALL),
    /must run inside a git repository/,
  );
  rmSync(outside, { recursive: true, force: true });
});

test("oso_wave runs from the directory of the calling session's record, not a directory fixed at setup", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions(() => "status: done\n");
    const host = { session: children.api, directoryOf: async (sessionID: string) => (sessionID === "ses-root" ? fixture.repoDir : "/nowhere") } as unknown as ToolHost;
    const result = await waveTool(host).execute({ children: [{ worktree: fixture.applierWorktree, agent: "applier", prompt: "p" }] }, CALL);
    assert.equal(result.metadata?.blocked, 0);
  });
});

const PACKET_FIELDS = { goal: "goal", files: "files", slice_start: "abc123", criteria: "criterion", decision_block: "decision" };
const PROOF = "proof:\n  - criterion: c\nscan:\n  - cmd: x  exit: 0  hits: none\ndecisions_used:\n  - D1";

test("oso_wave refuses a call with more children than the cap before any session exists", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions(() => "status: done\n");
    const child = { worktree: fixture.applierWorktree, agent: "applier", prompt: "p" };
    await assert.rejects(
      () => waveTool(hostIn(fixture.repoDir, children)).execute({ children: [child, child, child, child, child] }, CALL),
      /at most 4 children/,
    );
    assert.deepEqual(children.created, []);
  });
});

test("oso_wave refuses a batch of four packets, a repeated slice id and a bad packet before any session exists", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions(() => "token: t\n");
    const tool = waveTool(hostIn(fixture.repoDir, children));
    const packet = (slice: string) => ({ slice, worktree: fixture.applierWorktree, ...PACKET_FIELDS, applier_proof: PROOF });
    const batch = (packets: unknown[]) => ({ children: [{ agent: "verifier", prompt: "verify\nTOKEN: t", packets }] });
    await assert.rejects(() => tool.execute(batch(["s1", "s2", "s3", "s4"].map(packet)), CALL), /at most 3/);
    await assert.rejects(() => tool.execute(batch([packet("s1"), packet("s1")]), CALL), /slice id s1 in more than one packet/);
    await assert.rejects(() => tool.execute(batch([{ ...packet("s1"), slice: "../s1" }]), CALL), /needs a slice id/);
    await assert.rejects(() => tool.execute(batch([{ slice: "s1", worktree: fixture.applierWorktree, ...PACKET_FIELDS }]), CALL), /needs applier_proof/);
    for (const field of ["goal", "files", "slice_start", "criteria", "decision_block"]) {
      const { [field]: _omitted, ...rest } = packet("s1") as Record<string, unknown>;
      await assert.rejects(() => tool.execute(batch([rest]), CALL), new RegExp(`needs ${field}`));
    }
    const invalid = await tool.execute(batch([packet("s1"), { ...packet("s2"), worktree: "relative/s2" }]), CALL);
    assert.equal(invalid.metadata?.blocked, 1);
    assert.match(contentOf(invalid), /relative\/s2 is not an absolute path/);
    assert.deepEqual(children.created, []);
  });
});

test("oso_wave runs a batch verifier of three packets in one session pinned to the project directory", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions(() => "token: t\n");
    const worktrees = [fixture.applierWorktree, fixture.verifierWorktree];
    const result = await waveTool(hostIn(fixture.repoDir, children)).execute(
      {
        children: [{
          agent: "verifier",
          prompt: "verify the batch\nTOKEN: t",
          packets: [
            { slice: "s1", goal: "goal-s1", files: "files-s1", worktree: worktrees[0], slice_start: "start-s1", criteria: "criteria-s1", decision_block: "decision-s1", applier_proof: "proof-one" },
            { slice: "s2", goal: "goal-s2", files: "files-s2", worktree: worktrees[1], slice_start: "start-s2", criteria: "criteria-s2", decision_block: "decision-s2", applier_proof: "proof-two" },
            { slice: "s3", goal: "goal-s3", files: "files-s3", worktree: worktrees[0], slice_start: "start-s3", criteria: "criteria-s3", decision_block: "decision-s3", applier_proof: "proof-three" },
          ],
        }],
      },
      CALL,
    );
    assert.deepEqual(children.created.map((child) => child.directory), [fixture.repoDir]);
    assert.equal(children.turns.length, 1);
    assert.equal(children.turns[0]?.directory, fixture.repoDir);
    assert.equal(
      children.turns[0]?.text,
      [
        "verify the batch\nTOKEN: t",
        `=== slice packet: s1 ===\nGOAL:\ngoal-s1\n\nEXPECTED FILES:\nfiles-s1\n\nWORKTREE PATH: ${worktrees[0]}\n\nSLICE START: start-s1\n\nCRITERIA:\ncriteria-s1\n\nDECISION BLOCK:\ndecision-s1\n\n=== applier_proof ===\nproof-one`,
        `=== slice packet: s2 ===\nGOAL:\ngoal-s2\n\nEXPECTED FILES:\nfiles-s2\n\nWORKTREE PATH: ${worktrees[1]}\n\nSLICE START: start-s2\n\nCRITERIA:\ncriteria-s2\n\nDECISION BLOCK:\ndecision-s2\n\n=== applier_proof ===\nproof-two`,
        `=== slice packet: s3 ===\nGOAL:\ngoal-s3\n\nEXPECTED FILES:\nfiles-s3\n\nWORKTREE PATH: ${worktrees[0]}\n\nSLICE START: start-s3\n\nCRITERIA:\ncriteria-s3\n\nDECISION BLOCK:\ndecision-s3\n\n=== applier_proof ===\nproof-three`,
      ].join("\n\n"),
    );
    assert.equal(result.metadata?.blocked, 0);
  });
});

test("oso_wave heads a batch child with one verdict per slice, so a failed slice is never hidden", async () => {
  await withToolFixture(async (fixture) => {
    const reply = "token: t\nslice: s1\nverdict: fail\nslice: s3\nverdict: pass\n";
    const children = replyingSessions(() => reply);
    const packet = (slice: string) => ({ slice, worktree: fixture.applierWorktree, ...PACKET_FIELDS, applier_proof: PROOF });
    const result = await waveTool(hostIn(fixture.repoDir, children)).execute(
      { children: [{ agent: "verifier", prompt: "verify\nTOKEN: t", packets: [packet("s1"), packet("s3")] }] },
      CALL,
    );
    assert.equal(result.metadata?.blocked, 0);
    const [report] = await noticesOnceDelivered(children, 1);
    assert.match(report?.text ?? "", /verdict: s1 fail, s3 pass ===/);
  });
});

function heldHost(directory: string, children: ReturnType<typeof fakeChildSessions>): { host: ToolHost; finish: () => void } {
  let finish = (): void => {};
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let opened = 0;
  const wait = async () => {
    opened += 1;
    if (opened > children.created.length) {
      await finished;
    }
  };
  return { host: { session: { ...children.api, wait }, directoryOf: async () => directory } as unknown as ToolHost, finish };
}

test("oso_wave returns each child's session id before the child finishes, and the rail delivers its report into the calling session", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions(() => "files: a.ts — the slice\nstatus: done\n");
    const { host, finish } = heldHost(fixture.repoDir, children);
    const result = await waveTool(host).execute(
      { children: [{ worktree: fixture.applierWorktree, agent: "applier", prompt: "build the slice" }] },
      CALL,
    );
    assert.match(contentOf(result), /\(applier, session ses-child-1\) — launched/);
    assert.deepEqual(result.metadata, { title: "wave: 1 child launched", children: 1, blocked: 0, sessions: ["ses-child-1"] });
    assert.deepEqual(children.notices, []);

    finish();
    const [notice] = await noticesOnceDelivered(children, 1);
    assert.equal(notice?.sessionID, "ses-root");
    assert.equal(notice?.delivery, "queue");
    assert.match(notice?.text ?? "", /\(applier, session ses-child-1\) — status: done ===\nfiles: a\.ts — the slice/);
  });
});

test("a session child continues that child session in place, and an unknown session comes back blocked without opening one", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions(() => "status: done\n");
    const tool = waveTool(hostIn(fixture.repoDir, children));
    await tool.execute({ children: [{ worktree: fixture.applierWorktree, agent: "applier", prompt: "build the slice" }] }, CALL);
    await noticesOnceDelivered(children, 1);

    const continued = await tool.execute({ children: [{ session: "ses-child-1", agent: "applier", prompt: "fix the finding" }] }, CALL);
    assert.match(contentOf(continued), /\(applier, session ses-child-1\) — launched/);
    assert.deepEqual(children.turns, [
      { directory: fixture.applierWorktree, text: "build the slice" },
      { directory: fixture.applierWorktree, text: "fix the finding" },
    ]);
    await noticesOnceDelivered(children, 2);

    const unknown = await tool.execute({ children: [{ session: "ses-gone", agent: "applier", prompt: "fix the finding" }] }, CALL);
    assert.equal(unknown.metadata?.blocked, 1);
    assert.match(contentOf(unknown), /\(applier, session ses-gone\) — blocked: session ses-gone cannot be continued: no session record for ses-gone/);
    assert.equal(children.created.length, 1);
    assert.equal(children.turns.length, 2);
  });
});

test("a session child of another parent or another agent is blocked and never prompted", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions(() => "status: done\n");
    const tool = waveTool(hostIn(fixture.repoDir, children));
    await tool.execute({ children: [{ worktree: fixture.applierWorktree, agent: "applier", prompt: "build" }] }, CALL);
    const foreign = await tool.execute(
      { children: [{ session: "ses-child-1", agent: "applier", prompt: "p" }] },
      { sessionID: "ses-other-root" } as unknown as OsoToolContext,
    );
    assert.match(contentOf(foreign), /blocked: session ses-child-1 is not a child of this session/);
    const misnamed = await tool.execute({ children: [{ session: "ses-child-1", agent: "verifier", prompt: "p" }] }, CALL);
    assert.match(contentOf(misnamed), /blocked: session ses-child-1 runs oso-applier, not a verifier/);
    assert.equal(children.turns.length, 1);
  });
});

test("oso_wave refuses a session child that also names a worktree, packets or a slice", async () => {
  const tool = waveTool(hostIn(process.cwd(), replyingSessions(() => "status: done\n")));
  await assert.rejects(
    () => tool.execute({ children: [{ session: "ses-a", worktree: "/wt/a", agent: "applier", prompt: "p" }] }, CALL),
    /oso_wave child 0 continues session ses-a, so it names no worktree, packets or slice/,
  );
  await assert.rejects(
    () => tool.execute({ children: [{ session: "", agent: "applier", prompt: "p" }] }, CALL),
    /oso_wave child 0 needs a session id/,
  );
});

test("a single applier child runs in the main checkout, while a call of two appliers there refuses both", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions(() => "status: done\n");
    const tool = waveTool(hostIn(fixture.repoDir, children));
    const single = await tool.execute({ children: [{ worktree: fixture.repoDir, agent: "applier", prompt: "integration fix" }] }, CALL);
    assert.equal(single.metadata?.blocked, 0);
    assert.deepEqual(children.created.map((child) => child.directory), [fixture.repoDir]);

    const pair = await tool.execute(
      {
        children: [
          { worktree: fixture.repoDir, agent: "applier", prompt: "one" },
          { worktree: fixture.repoDir, agent: "applier", prompt: "two" },
        ],
      },
      CALL,
    );
    assert.equal(pair.metadata?.blocked, 2);
    assert.match(contentOf(pair), /is the main checkout, which an applier child may run in only as the single applier child of a call/);
    assert.equal(children.created.length, 1);
  });
});

test("a solo verifier child runs in the main checkout", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions(() => "verdict: pass\n");
    const result = await waveTool(hostIn(fixture.repoDir, children)).execute(
      { children: [{ worktree: fixture.repoDir, agent: "verifier", prompt: "verify the shared member" }] },
      CALL,
    );
    assert.equal(result.metadata?.blocked, 0);
    assert.deepEqual(children.created.map((child) => child.directory), [fixture.repoDir]);
  });
});

test("a batch verifier whose packets name the main checkout runs", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions(() => "token: t\n");
    const packet = (slice: string) => ({ slice, worktree: fixture.repoDir, ...PACKET_FIELDS, applier_proof: PROOF });
    const result = await waveTool(hostIn(fixture.repoDir, children)).execute(
      { children: [{ agent: "verifier", prompt: "verify the shared batch\nTOKEN: t", packets: [packet("s1"), packet("s2")] }] },
      CALL,
    );
    assert.equal(result.metadata?.blocked, 0);
    assert.deepEqual(children.created.map((child) => child.directory), [fixture.repoDir]);
  });
});

test("an applier and a verifier both in the main checkout run in one call", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions(() => "status: done\n");
    const result = await waveTool(hostIn(fixture.repoDir, children)).execute(
      {
        children: [
          { worktree: fixture.repoDir, agent: "applier", prompt: "integration fix" },
          { worktree: fixture.repoDir, agent: "verifier", prompt: "verify the shared member" },
        ],
      },
      CALL,
    );
    assert.equal(result.metadata?.blocked, 0);
    assert.deepEqual(children.created.map((child) => child.directory), [fixture.repoDir, fixture.repoDir]);
  });
});

test("a continued applier and a continued verifier both in the main checkout run in one call", async () => {
  await withToolFixture(async (fixture) => {
    const children = replyingSessions(() => "status: done\n");
    const tool = waveTool(hostIn(fixture.repoDir, children));
    await tool.execute({ children: [{ worktree: fixture.repoDir, agent: "applier", prompt: "build" }] }, CALL);
    await tool.execute({ children: [{ worktree: fixture.repoDir, agent: "verifier", prompt: "verify" }] }, CALL);
    await noticesOnceDelivered(children, 2);
    const continued = await tool.execute(
      {
        children: [
          { session: "ses-child-1", agent: "applier", prompt: "fix the finding" },
          { session: "ses-child-2", agent: "verifier", prompt: "verify the fix" },
        ],
      },
      CALL,
    );
    assert.equal(continued.metadata?.blocked, 0);
    assert.equal(children.created.length, 2);
  });
});
