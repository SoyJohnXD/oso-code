import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { repositoryIdentityFor, sha256Hex } from "../../src/state/store.ts";
import { STATE_ROOT_THESE_TESTS_SPELL, type StateSandbox } from "./state-sandbox.ts";

export const WAVE_SESSION = "test-session";
export const WAVE_CHANGE = "alpha";

export type WaveMemberSeed = Readonly<{ slice: string; place: "main" | "worktree"; files?: readonly string[]; risk?: "low" | "high" }>;

export type WaveSeed = Readonly<{
  members: readonly WaveMemberSeed[];
  generated?: readonly string[];
  passed?: readonly string[];
  rechecked?: readonly string[];
  committed?: Readonly<Record<string, string>>;
  recordedBranch?: string | null;
  recordedCheckout?: string;
}>;

export type WaveRepository = Readonly<{
  main: string;
  worktreeOf: (slice: string) => string;
  setState: (content: string) => void;
}>;

export function windowStateOf(slice: string): string {
  return `mode=plan\nactive_slice=wave-1\nverify_green=true\ngreen_slice=${slice}\nsession=${WAVE_SESSION}\n`;
}

export const INTEGRATION_STATE = `mode=plan\nactive_slice=wave-1\nverify_green=false\nsession=${WAVE_SESSION}\n`;

export function git(directory: string, ...argv: string[]): string {
  const run = spawnSync("git", ["-C", directory, ...argv], { encoding: "utf8" });
  assert.equal(run.status, 0, `git ${argv.join(" ")} in ${directory}: ${run.stderr}`);
  return run.stdout.trimEnd();
}

export function writeFiles(directory: string, files: Readonly<Record<string, string>>): void {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    writeFileSync(path.join(directory, file), content);
  }
}

export function seedWaveRepository(sandbox: StateSandbox, seed: WaveSeed): WaveRepository {
  const main = sandbox.seedGitRepository("project", seed.committed ?? {});
  const worktreeOf = (slice: string) => path.join(sandbox.home, "worktrees", slice);
  for (const { slice } of seed.members.filter((member) => member.place === "worktree")) {
    git(main, "worktree", "add", "-q", "-b", `oso/${WAVE_CHANGE}/${slice}`, worktreeOf(slice));
  }
  const key = sha256Hex(repositoryIdentityFor(main));
  const runs = `${STATE_ROOT_THESE_TESTS_SPELL}/runs/${key}`;
  const wave = {
    kind: "wave",
    wave: "wave-1",
    slices: seed.members.map(({ slice, place, files = [], risk = "low" }) => ({ slice, risk, place, files })),
    generated: seed.generated ?? [],
    session: WAVE_SESSION,
    change: WAVE_CHANGE,
    start: git(main, "rev-parse", "HEAD"),
    branch: seed.recordedBranch === undefined ? git(main, "symbolic-ref", "--short", "HEAD") : seed.recordedBranch,
    checkout: seed.recordedCheckout,
    time: "2026-12-01T10:00:00Z",
  };
  const verdicts = [
    ...seed.members.map(({ slice }) => ({ kind: "arm", slice, session: WAVE_SESSION, change: WAVE_CHANGE, wave: "wave-1", time: "2026-12-01T10:00:01Z" })),
    ...(seed.passed ?? []).map((slice) => passRecordOf(slice)),
    ...(seed.rechecked ?? []).map((slice) => verifyRecheckRecordOf(slice)),
  ];
  sandbox.seed({
    [`${runs}/waves.jsonl`]: `${JSON.stringify(wave)}\n`,
    [`${runs}/verdicts.jsonl`]: verdicts.map((line) => `${JSON.stringify(line)}\n`).join(""),
  });
  const setState = (content: string) => sandbox.seed({ [`${STATE_ROOT_THESE_TESTS_SPELL}/${key}.state`]: content });
  return { main, worktreeOf, setState };
}

function passRecordOf(slice: string): Record<string, unknown> {
  return {
    time: "2026-12-01T10:05:00Z",
    host: "claude",
    session: WAVE_SESSION,
    change: WAVE_CHANGE,
    slice,
    attempt: 1,
    role: "verifier",
    model: "opus",
    verdict: "pass",
    verdict_shape: "valid",
    escalated: false,
  };
}

function verifyRecheckRecordOf(slice: string): Record<string, unknown> {
  return {
    kind: "verify-recheck-pass",
    slice,
    session: WAVE_SESSION,
    change: WAVE_CHANGE,
    commands: [{ command: "true", exit: 0 }],
    time: "2026-12-01T10:05:00Z",
  };
}
