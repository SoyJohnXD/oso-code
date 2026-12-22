import path from "node:path";
import { runGate } from "../../src/gates/dispatch.ts";
import { spawnedEnvelope } from "../../src/hosts/spawned.ts";
import { runApprovePlan, runCapturePlan } from "../../src/state/plan.ts";
import { repositoryIdentityFor, sha256Hex } from "../../src/state/store.ts";
import { withHookEnvironment } from "./gate-fixture.ts";
import { git } from "./repository-files.ts";
import { repositoryRoot, STATE_ROOT_THESE_TESTS_SPELL, type StateSandbox, type StateSubject, withStateSandbox } from "./state-sandbox.ts";

export const SESSION = "receipt-session";
export const OSO_GIT_HOOKS = path.join(repositoryRoot, "plugin", "git-hooks");

export const OSO_STATE: StateSubject = {
  name: "core/src/bin/oso-state.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "oso-state.ts")],
};

const PRE_COMMIT_HOOK: StateSubject = {
  name: "node core/src/bin/precommit.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "precommit.ts")],
};

export const COUNTER_HOLDS_ONE = "`grep -q 1 counter.txt`; failing-check: the counter holds 1.";

export function planWithVerify(verify: string, files = "`counter.txt`"): string {
  return [
    "# Repaso de cambios",
    "",
    "## Slices",
    "",
    "- **S1 — the counter.**",
    "  Goal: the counter counts.",
    `  Files: ${files}.`,
    `  Verify: ${verify}`,
    "  Depends-on: nothing.",
    "",
  ].join("\n");
}

export type Project = Readonly<{
  repository: string;
  sandbox: StateSandbox;
  verify: (options?: { session?: string; cwd?: string }) => Readonly<{ exit: number; stdout: string; stderr: string }>;
  commit: (commandLine?: string) => string;
  hook: () => Readonly<{ exit: number; stderr: string }>;
  oso: (...argv: string[]) => Readonly<{ exit: number; stdout: string; stderr: string }>;
  runsFile: (name: string) => string;
  snapshotFile: () => string;
}>;

export function withThinSlice<T>(plan: string, use: (project: Project) => T): T {
  return withStateSandbox("workspace", (sandbox) =>
    withHookEnvironment({ HOME: sandbox.home }, () => {
      const repository = sandbox.seedGitRepository("project", { "counter.txt": "0\n" });
      git(repository, "config", "core.hooksPath", OSO_GIT_HOOKS);
      const digest = sha256Hex(plan);
      runCapturePlan(repository, SESSION, digest, plan);
      runApprovePlan(repository, SESSION, digest);
      const key = sha256Hex(repositoryIdentityFor(repository));
      const stateFile = `${STATE_ROOT_THESE_TESTS_SPELL}/${key}.state`;
      const held = sandbox.read(stateFile);
      const content = held.kind === "file" ? held.content : "";
      const kept = content.replace(/^(mode|active_slice|verify_green|session)=.*\n/gmu, "");
      sandbox.seed({ [stateFile]: `${kept}mode=plan\nactive_slice=S1\nverify_green=false\nexecution=thin\nsession=${SESSION}\n` });
      const oso = (...argv: string[]) => sandbox.run(OSO_STATE, argv, { cwd: repository });
      return use({
        repository,
        sandbox,
        oso,
        verify: ({ session = SESSION, cwd = repository } = {}) => sandbox.run(OSO_STATE, ["--session", session, "verify"], { cwd }),
        commit: (commandLine = "git add -A && git commit -m unit") => commitVerdict(repository, commandLine),
        hook: () => sandbox.run(PRE_COMMIT_HOOK, [], { env: { CLAUDE_CODE_SESSION_ID: SESSION }, cwd: repository }),
        runsFile: (name) => path.join(sandbox.home, STATE_ROOT_THESE_TESTS_SPELL, "runs", key, name),
        snapshotFile: () => path.join(sandbox.home, STATE_ROOT_THESE_TESTS_SPELL, "plans", key, `approved-${digest}.md`),
      });
    }),
  );
}

function commitVerdict(repository: string, commandLine: string): string {
  const payload = JSON.stringify({
    session_id: SESSION,
    cwd: repository,
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_input: { command: commandLine },
  });
  return runGate(["pretooluse"], spawnedEnvelope(payload, process.env)).verdict.kind;
}
