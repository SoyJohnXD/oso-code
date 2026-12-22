import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { runGate, type GateRun } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { runApprovePlan, runCapturePlan, runPresentPlan, runSupersedePlan } from "../../src/state/plan.ts";
import { readValue, sha256Hex, stateFileFor, writeStateValues } from "../../src/state/store.ts";
import { KEYS_CLOSE_REMOVES, setPairRejection } from "../../src/state/known-keys.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";
import { repositoryRoot, withStateSandbox, type StateSandbox } from "../support/state-sandbox.ts";

const SESSION = "notice-session";
const GATE_ENTRY = path.join(repositoryRoot, "core", "src", "bin", "gate.ts");

function planOf(steps: number, repos: readonly string[] = []): string {
  const blocks = Array.from({ length: steps }, (_, index) =>
    [
      `- **S${index + 1} — parte ${index + 1} del \`carrito\`.**`,
      "  Goal: a part works.",
      "  Files: `a.txt`.",
      "  Verify: `true`; failing-check: the part works.",
      "  Depends-on: nothing.",
      ...(repos[index] === undefined ? [] : [`  Repo: ${repos[index]}`]),
      "",
    ].join("\n"),
  );
  return ["# Repaso de cambios", "", "## Pasos", "", ...blocks].join("\n");
}

type Flow = Readonly<{
  repository: string;
  sandbox: StateSandbox;
  publish: (plan: string) => void;
  begin: (step: number | "close", closed: number) => void;
  call: (change?: Readonly<Record<string, unknown>>) => GateRun;
  notice: (change?: Readonly<Record<string, unknown>>) => string | undefined;
}>;

function payloadOf(repository: string, change: Readonly<Record<string, unknown>> = {}): string {
  return JSON.stringify({
    session_id: SESSION,
    cwd: repository,
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_input: { command: "npm test" },
    ...change,
  });
}

function saidBy(run: Readonly<{ stdout: string }>): string | undefined {
  return run.stdout === "" ? undefined : (JSON.parse(run.stdout) as { systemMessage?: string }).systemMessage;
}

function closedUpTo(count: number): string {
  return Array.from({ length: count }, (_, index) => `S${index + 1}@abc`).join(",");
}

function withApprovedPlan<T>(plan: string, use: (flow: Flow) => T): T {
  return withStateSandbox("workspace", (sandbox) => {
    return withHookEnvironment({ HOME: sandbox.home }, () => {
      const repository = sandbox.seedGitRepository("project", { "a.txt": "0\n" });
      const publish = (document: string): void => {
        runCapturePlan(repository, SESSION, sha256Hex(document), document);
        runApprovePlan(repository, SESSION, sha256Hex(document));
      };
      const call = (change?: Readonly<Record<string, unknown>>): GateRun =>
        runGate(["pretooluse"], spawnedEnvelope(payloadOf(repository, change), process.env));
      publish(plan);
      return use({
        repository,
        sandbox,
        publish,
        begin: (step, closed) => {
          const slice = step === "close" ? step : `S${step}`;
          writeStateValues(repository, SESSION, [
            "execution=thin",
            `active_slice=${slice}`,
            `started_slices=${Array.from({ length: closed + 1 }, (_, index) => `S${index + 1}`).join(",")}`,
            `closed_slices=${closedUpTo(closed)}`,
          ]);
        },
        call,
        notice: (change) => saidBy(call(change)),
      });
    });
  });
}

describe("the operator is told once that a step began", () => {
  test("eight steps give eight titles, each once, and one line for the final review", () => {
    withApprovedPlan(planOf(8), ({ begin, notice }) => {
      const said: (string | undefined)[] = [];
      for (let step = 1; step <= 8; step += 1) {
        begin(step, step - 1);
        said.push(notice(), notice());
      }
      begin("close", 8);
      said.push(notice(), notice());
      const spoken = said.filter((line) => line !== undefined);
      assert.deepEqual(spoken, [
        "Paso 1 de 8: parte 1 del carrito",
        ...Array.from({ length: 7 }, (_, index) => `Paso ${index + 1} listo. Paso ${index + 2} de 8: parte ${index + 2} del carrito`),
        "Los 8 pasos están listos. Empieza la revisión final.",
      ]);
    });
  });

  test("a final review begun with an open step does not call the steps done", () => {
    withApprovedPlan(planOf(3), ({ begin, notice }) => {
      begin("close", 2);
      assert.equal(notice(), "Empieza la revisión final.");
    });
  });

  test("a plan across repositories tells the close of a step that ran in another one, and names the one under final review", () => {
    withStateSandbox("workspace", (sandbox) =>
      withHookEnvironment({ HOME: sandbox.home }, () => {
        const tienda = sandbox.seedGitRepository("work/tienda", { "a.txt": "0\n" });
        const pagos = sandbox.seedGitRepository("work/pagos", { "a.txt": "0\n" });
        const document = planOf(3, [".", "../pagos", "."]);
        for (const repository of [tienda, pagos]) {
          runCapturePlan(repository, SESSION, sha256Hex(document), document, tienda);
          runApprovePlan(repository, SESSION, sha256Hex(document));
        }
        const said = (repository: string, ...pairs: string[]): string | undefined => {
          writeStateValues(repository, SESSION, ["execution=thin", ...pairs]);
          return saidBy(runGate(["pretooluse"], spawnedEnvelope(payloadOf(tienda), process.env)));
        };
        assert.deepEqual(
          [
            said(tienda, "active_slice=S1"),
            said(tienda, "active_slice=none", "closed_slices=S1@abc"),
            said(pagos, "active_slice=S2"),
            said(pagos, "active_slice=none", "closed_slices=S2@def"),
            said(tienda, "active_slice=S3"),
            said(tienda, "active_slice=close", "closed_slices=S1@abc,S3@fed"),
            said(pagos, "active_slice=close"),
          ],
          [
            "Paso 1 de 3: parte 1 del carrito",
            undefined,
            "Paso 1 listo. Paso 2 de 3: parte 2 del carrito",
            undefined,
            "Paso 2 listo. Paso 3 de 3: parte 3 del carrito",
            "Empieza la revisión final de tienda.",
            "Empieza la revisión final de pagos.",
          ],
        );
      }),
    );
  });

  test("a session opened in another folder is told about the plan it holds elsewhere", () => {
    withApprovedPlan(planOf(2), ({ begin, notice, sandbox }) => {
      begin(1, 0);
      assert.equal(notice({ cwd: sandbox.cwd }), "Paso 1 de 2: parte 1 del carrito");
      assert.equal(notice(), undefined);
    });
  });

  test("two calls at once announce the step a single time", () => {
    const outs = withApprovedPlan(planOf(2), ({ begin, repository, sandbox }) => {
      begin(1, 0);
      const script = `
        const { spawn } = require("node:child_process");
        const run = () => new Promise((done) => {
          const child = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", ${JSON.stringify(GATE_ENTRY)}, "pretooluse"], { stdio: ["pipe", "pipe", "inherit"] });
          let out = ""; child.stdout.on("data", (part) => { out += part; }); child.on("close", () => done(out));
          child.stdin.end(${JSON.stringify(payloadOf(repository))});
        });
        Promise.all([run(), run()]).then((outs) => process.stdout.write(JSON.stringify(outs)));
      `;
      const run = sandbox.run({ name: "two gates at once", command: [process.execPath, "-e", script] }, [], { cwd: repository });
      assert.equal(run.exit, 0, run.stderr);
      return JSON.parse(run.stdout) as string[];
    });
    assert.equal(outs.filter((out) => out !== "").length, 1);
  });

  test("a resumed session and a republished plan stay quiet on the current step, and the next one carries the new total", () => {
    withApprovedPlan(planOf(3), ({ begin, notice, publish }) => {
      begin(1, 0);
      assert.equal(notice(), "Paso 1 de 3: parte 1 del carrito");
      publish(planOf(4));
      begin(1, 0);
      assert.equal(notice(), undefined);
      begin(2, 1);
      assert.equal(notice(), "Paso 1 listo. Paso 2 de 4: parte 2 del carrito");
    });
  });

  test("a plan that replaces the approved one with no step begun announces its first step, and one with a step begun repeats nothing", () => {
    withApprovedPlan(planOf(2), ({ begin, notice, repository }) => {
      const supersede = (document: string): void => {
        writeStateValues(repository, SESSION, ["active_slice=none"]);
        runPresentPlan(repository, SESSION, sha256Hex(document), document, "turn-1");
        runSupersedePlan(repository, SESSION, sha256Hex(document));
      };
      begin(1, 0);
      assert.equal(notice(), "Paso 1 de 2: parte 1 del carrito");
      supersede(planOf(3));
      begin(1, 0);
      assert.equal(notice(), undefined);
      writeStateValues(repository, SESSION, ["started_slices="]);
      supersede(planOf(4));
      begin(1, 0);
      assert.equal(notice(), "Paso 1 de 4: parte 1 del carrito");
    });
  });

  test("a closed step the republished plan no longer carries is not named", () => {
    withApprovedPlan(planOf(3), ({ begin, notice, publish }) => {
      begin(1, 0);
      assert.equal(notice(), "Paso 1 de 3: parte 1 del carrito");
      begin(2, 1);
      publish(planOf(3).replace(/- \*\*S1[\s\S]*?(?=- \*\*S2)/u, ""));
      begin(2, 1);
      assert.equal(notice(), "Paso 1 de 2: parte 2 del carrito");
    });
  });

  test("a plan opened from a parent folder that works in one repository says its steps are done", () => {
    withStateSandbox("workspace", (sandbox) =>
      withHookEnvironment({ HOME: sandbox.home }, () => {
        const tienda = sandbox.seedGitRepository("work/tienda", { "a.txt": "0\n" });
        const document = planOf(2, ["tienda", "tienda"]);
        runCapturePlan(tienda, SESSION, sha256Hex(document), document, path.dirname(tienda));
        runApprovePlan(tienda, SESSION, sha256Hex(document));
        writeStateValues(tienda, SESSION, ["execution=thin", "active_slice=close", "closed_slices=S1@abc,S2@def"]);
        const run = runGate(["pretooluse"], spawnedEnvelope(payloadOf(path.dirname(tienda)), process.env));
        assert.equal(saidBy(run), "Los 2 pasos están listos. Empieza la revisión final.");
      }),
    );
  });

  test("a new plan with no step begun announces its own first step", () => {
    withApprovedPlan(planOf(2), ({ begin, notice, publish, repository }) => {
      begin(1, 0);
      assert.notEqual(notice(), undefined);
      writeStateValues(repository, SESSION, ["started_slices=", "closed_slices="]);
      publish(planOf(5));
      begin(1, 0);
      assert.equal(notice(), "Paso 1 de 5: parte 1 del carrito");
    });
  });
});

describe("a notice never stands in the way of the work or of a gate", () => {
  test("a denied call keeps its denial whole and the notice waits for the next call", () => {
    withApprovedPlan(planOf(2), ({ begin, call, notice }) => {
      begin(1, 0);
      const denied = call({ tool_input: { command: "git commit -m x" } });
      assert.equal(denied.verdict.kind, "deny");
      assert.match(denied.stdout, /"permissionDecision":"deny"/);
      assert.doesNotMatch(denied.stdout, /systemMessage/);
      assert.equal(notice(), "Paso 1 de 2: parte 1 del carrito");
    });
  });

  test("an unreadable plan lets the call through with no notice and names the cause on stderr", () => {
    withApprovedPlan(planOf(2), ({ begin, call, repository }) => {
      begin(1, 0);
      const current = readValue(stateFileFor(repository), "plan_current_file") ?? "";
      writeStateValues(repository, SESSION, [`plan_current_file=${current}.gone`]);
      const run = call();
      assert.deepEqual({ kind: run.verdict.kind, exit: run.exit, stdout: run.stdout }, { kind: "allow", exit: 0, stdout: "" });
      assert.match(run.stderr, /cause: plan state does not name its operational plan/);
    });
  });

  test("an unattended run, another session and a subagent get no notice", () => {
    withApprovedPlan(planOf(2), ({ begin, notice, repository }) => {
      begin(1, 0);
      assert.equal(notice({ session_id: "another-session" }), undefined);
      assert.equal(notice({ agent_id: "a1", agent_type: "oso-applier" }), undefined);
      writeStateValues(repository, SESSION, ["auto=running", "auto_change=x"]);
      assert.equal(notice(), undefined);
      writeStateValues(repository, SESSION, ["auto=done"]);
      assert.equal(notice(), "Paso 1 de 2: parte 1 del carrito");
    });
  });

  test("an unattended run in one repository silences the plan the session holds in another", () => {
    withApprovedPlan(planOf(2), ({ begin, notice, sandbox }) => {
      begin(1, 0);
      writeStateValues(sandbox.seedGitRepository("pagos"), SESSION, ["mode=plan", "auto=running", "auto_change=x"]);
      assert.equal(notice(), undefined);
    });
  });

  test("the notice is the same with and without the variables T3 sets", () => {
    const environments: readonly Readonly<Record<string, string>>[] = [{}, { T3CODE_THREAD_ID: "t", T3CODE_CLI_PATH: "/usr/bin/t3" }];
    const said = environments.map((variables) =>
      withApprovedPlan(planOf(2), ({ begin, notice }) => {
        begin(1, 0);
        return withHookEnvironment({ HOME: process.env["HOME"] ?? "", ...variables }, () => notice());
      }),
    );
    assert.deepEqual(said, ["Paso 1 de 2: parte 1 del carrito", "Paso 1 de 2: parte 1 del carrito"]);
  });

  test("the announced step is no key set accepts, and closing the plan drops it", () => {
    assert.match(setPairRejection(["announced_step=S1"]) ?? "", /not a known key/);
    assert.ok(KEYS_CLOSE_REMOVES.includes("announced_step"));
  });
});
