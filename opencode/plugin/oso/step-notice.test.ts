import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { mock, test } from "node:test";
import { runApprovePlan, runCapturePlan, sha256Hex } from "@oso-code/core";
import entry from "../oso-code.ts";
import { fakeHostContext, type FakeHostContext, type FakeHostOptions } from "../../test-support/host-context.ts";
import { seedRailFixture, underRailFixtureHome } from "../../test-support/rail-fixture.ts";
import { armStateUnder } from "../../test-support/state-fixture.ts";
import { deriveRootId } from "./identity.ts";

const MAIN = "ses-main";
const CHILD = "ses-child";
const OTHER = "ses-other";

const PLAN = ["## Pasos", "", ...["el carrito", "el pago"].map((title, index) =>
  `- **S${index + 1} — ${title}.**\n  Goal: it works.\n  Files: \`a.txt\`.\n  Verify: \`true\`; failing-check: it works.\n  Depends-on: nothing.\n`)].join("\n");

type Flow = Readonly<{
  host: FakeHostContext;
  arm: (...pairs: string[]) => void;
  call: (sessionID?: string, command?: string) => Promise<void>;
}>;

function sent(text: string): unknown {
  return { sessionID: MAIN, text, description: text, resume: false, delivery: "steer" };
}

async function withApprovedPlan(use: (flow: Flow) => Promise<void>, { parentFolder = false, ...options }: Partial<FakeHostOptions> & { parentFolder?: boolean } = {}): Promise<void> {
  const fixture = seedRailFixture("oso-step-notice");
  try {
    await underRailFixtureHome(fixture, async () => {
      const opened = parentFolder ? fixture.base : fixture.repo;
      const owner = deriveRootId(opened);
      runCapturePlan(fixture.repo, owner, sha256Hex(PLAN), PLAN);
      runApprovePlan(fixture.repo, owner, sha256Hex(PLAN));
      const host = fakeHostContext({
        directory: opened,
        defaultSessionDirectory: opened,
        parentSessions: { [CHILD]: MAIN },
        ...options,
      });
      await entry.setup(host.context);
      const arm = (...pairs: string[]): void => armStateUnder(fixture.home, fixture.repo, owner, pairs);
      arm("mode=plan", "active_slice=S1", "verify_green=false", "started_slices=S1", `host_session=${MAIN}`);
      await use({
        host,
        arm,
        call: (sessionID = MAIN, command = "npm test") =>
          host.hook("tool", "execute.before")({ tool: "shell", sessionID, agent: "build", messageID: "msg-1", id: "call-1", input: { command } }),
      });
    });
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
}

test("each step is shown once inside the turn in flight, and so is the final review", async () => {
  await withApprovedPlan(async ({ host, arm, call }) => {
    await call();
    await call();
    arm("active_slice=S2", "started_slices=S1,S2", "closed_slices=S1@abc");
    await call();
    await call();
    arm("active_slice=close", "closed_slices=S1@abc,S2@def");
    await call();
    await call();
    assert.deepEqual(host.notices(), [
      sent("Paso 1 de 2: el carrito"),
      sent("Paso 1 listo. Paso 2 de 2: el pago"),
      sent("Los 2 pasos están listos. Empieza la revisión final."),
    ]);
    assert.deepEqual(host.prompts(), []);
  });
});

test("a child session and a session that does not hold the plan show nothing and leave the notice to the main one", async () => {
  await withApprovedPlan(async ({ host, call }) => {
    await call(CHILD);
    await call(OTHER);
    assert.deepEqual(host.notices(), []);
    await call();
    assert.deepEqual(host.notices(), [sent("Paso 1 de 2: el carrito")]);
  });
});

test("an unattended run shows nothing", async () => {
  await withApprovedPlan(async ({ host, arm, call }) => {
    arm("auto=running");
    await call();
    assert.deepEqual(host.notices(), []);
  });
});

test("a refused call shows nothing and leaves the notice to the next one", async () => {
  await withApprovedPlan(async ({ host, call }) => {
    await assert.rejects(call(MAIN, "git commit -m x"), /oso-code/);
    assert.deepEqual(host.notices(), []);
    await call();
    assert.deepEqual(host.notices(), [sent("Paso 1 de 2: el carrito")]);
  });
});

test("a notice the host refuses is traced and the tool runs anyway", async () => {
  await withApprovedPlan(async ({ call }) => {
    const traced = mock.method(console, "error", () => {});
    try {
      await call();
      assert.deepEqual(traced.mock.calls.map((entry) => entry.arguments), [["oso-code: [advisory] step-notice: the host is gone"]]);
    } finally {
      traced.mock.restore();
    }
  }, { refuseNotices: new Error("the host is gone") });
});

test("two sessions opened in the plan's parent folder share an identity, and only the one that holds the plan is told", async () => {
  await withApprovedPlan(async ({ host, call }) => {
    await call(OTHER);
    assert.deepEqual(host.notices(), []);
    await call();
    assert.deepEqual(host.notices(), [sent("Paso 1 de 2: el carrito")]);
  }, { parentFolder: true });
});
