import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { approvedSliceText, heldPlanOf, sliceFieldOf } from "../state/plan.ts";
import { isoTimestamp, readFileIfPresent, runsDirectoryOf, sha256Hex } from "../state/store.ts";
import { appendJsonLine } from "./record.ts";

const GREEN_RECEIPT = "green-receipt";
const LAUNCH_FAILED_EXIT = 127;

export type CommandRun = Readonly<{ command: string; exit: number }>;

export type GreenReceiptRecord = Readonly<{
  kind: typeof GREEN_RECEIPT;
  slice: string;
  session: string;
  plan_digest: string;
  commands: readonly CommandRun[];
  exception: string | null;
  tree: string;
  passed: boolean;
  time: string;
}>;

export type ApprovedVerify =
  | Readonly<{ kind: "commands"; commands: readonly string[] }>
  | Readonly<{ kind: "exception"; reason: string }>
  | Readonly<{ kind: "missing"; reason: string }>;

export type VerifyOutcome =
  | Readonly<{ kind: "refused"; reason: string }>
  | Readonly<{ kind: "failed"; runs: readonly CommandRun[] }>
  | Readonly<{ kind: "receipted"; receipt: GreenReceiptRecord }>;

type ApprovedSlice = Readonly<{ digest: string; verify: ApprovedVerify }> | Readonly<{ refusal: string }>;

const BACKTICKED = /`([^`]*)`/gu;
const FAILING_CHECK = /failing-check:/iu;
const VERIFY_EXCEPTION = "Verify-exception:";

function receiptsFileFor(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "receipts.jsonl");
}

export function approvedVerifyOf(sliceText: string): ApprovedVerify {
  const field = sliceFieldOf(sliceText, "Verify");
  if (field === undefined) return { kind: "missing", reason: "its approved block has no Verify line" };
  if (field.startsWith(VERIFY_EXCEPTION)) {
    const reason = field.slice(VERIFY_EXCEPTION.length).trim();
    return reason === "" ? { kind: "missing", reason: "its Verify-exception states no reason" } : { kind: "exception", reason };
  }
  const named = field.split(FAILING_CHECK)[0] ?? "";
  if (named.includes(VERIFY_EXCEPTION)) return { kind: "missing", reason: "its Verify line mixes commands with a Verify-exception" };
  const commands = [...named.matchAll(BACKTICKED)].map((match) => match[1]!.trim());
  if (commands.some((command) => command === "")) return { kind: "missing", reason: "its Verify line names an empty command" };
  if (commands.length === 0) return { kind: "missing", reason: "its Verify line names no command in backticks before failing-check:" };
  return { kind: "commands", commands };
}

function approvedSliceOf(cwd: string, slice: string): ApprovedSlice {
  const held = heldPlanOf(cwd);
  if (held.kind === "none" || held.approval !== "approved") return { refusal: "no approved plan is held" };
  if (sha256Hex(held.document) !== held.digest) return { refusal: "the approved plan snapshot no longer hashes to its approved digest" };
  const sliceText = approvedSliceText(held.document, slice);
  if (sliceText === undefined) return { refusal: `the approved plan has no slice ${slice}` };
  return { digest: held.digest, verify: approvedVerifyOf(sliceText) };
}

export function workingTreeOf(cwd: string): string | undefined {
  const indexPath = gitOutput(cwd, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  if (indexPath === undefined) return undefined;
  const scratch = mkdtempSync(path.join(tmpdir(), "oso-receipt-"));
  try {
    const scratchIndex = path.join(scratch, "index");
    if (existsSync(indexPath)) copyIndexKeepingItsTime(indexPath, scratchIndex);
    const env = { ...process.env, GIT_INDEX_FILE: scratchIndex };
    if (gitOutput(cwd, ["add", "-A"], env) === undefined) return undefined;
    return gitOutput(cwd, ["write-tree"], env);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function copyIndexKeepingItsTime(indexPath: string, scratchIndex: string): void {
  copyFileSync(indexPath, scratchIndex);
  const { atime, mtime } = statSync(indexPath);
  utimesSync(scratchIndex, atime, mtime);
}

export function stagedTreeOf(cwd: string): string | undefined {
  return gitOutput(cwd, ["write-tree"]);
}

export function committedTreeOf(cwd: string): string | undefined {
  return gitOutput(cwd, ["rev-parse", "HEAD^{tree}"]);
}

function gitOutput(cwd: string, argv: readonly string[], env: NodeJS.ProcessEnv = process.env): string | undefined {
  const run = spawnSync("git", ["-C", cwd, ...argv], { encoding: "utf8", env });
  return run.status === 0 ? run.stdout.trim() : undefined;
}

function exitOf(command: string, cwd: string): number {
  const bash = process.env["CLAUDE_CODE_GIT_BASH_PATH"] || "bash";
  const run = spawnSync(bash, ["-o", "pipefail", "-c", command], { cwd, stdio: ["ignore", 2, 2] });
  if (run.error !== undefined) {
    process.stderr.write(`oso-state: verify could not launch ${bash}: ${run.error.message}\n`);
    return LAUNCH_FAILED_EXIT;
  }
  return run.status ?? LAUNCH_FAILED_EXIT;
}

export type VerifyRequest = Readonly<{ cwd: string; stateFile: string; session: string; slice: string }>;

export function verifySlice({ cwd, stateFile, session, slice }: VerifyRequest): VerifyOutcome {
  const approved = approvedSliceOf(cwd, slice);
  if ("refusal" in approved) return { kind: "refused", reason: approved.refusal };
  const { digest, verify } = approved;
  if (verify.kind === "missing") return { kind: "refused", reason: `slice ${slice} cannot be receipted: ${verify.reason}` };
  const top = gitOutput(cwd, ["rev-parse", "--show-toplevel"]);
  const before = top === undefined ? undefined : workingTreeOf(top);
  if (top === undefined || before === undefined) return { kind: "refused", reason: "git could not read the working tree" };
  const runs = verify.kind === "commands" ? verify.commands.map((command) => ({ command, exit: exitOf(command, top) })) : [];
  const after = workingTreeOf(top);
  const passed = runs.every(({ exit }) => exit === 0) && after === before;
  const receipt: GreenReceiptRecord = {
    kind: GREEN_RECEIPT,
    slice,
    session,
    plan_digest: digest,
    commands: runs,
    exception: verify.kind === "exception" ? verify.reason : null,
    tree: after ?? before,
    passed,
    time: isoTimestamp(),
  };
  if (!appendJsonLine(receiptsFileFor(stateFile), session, () => receipt)) {
    return { kind: "refused", reason: "the green receipt could not be written" };
  }
  if (runs.some(({ exit }) => exit !== 0)) return { kind: "failed", runs };
  if (!passed) return { kind: "refused", reason: "the Verify commands changed the working tree; run verify again on the settled files" };
  return { kind: "receipted", receipt };
}

function newestReceiptOf(stateFile: string, session: string, slice: string): GreenReceiptRecord | undefined {
  const content = readFileIfPresent(receiptsFileFor(stateFile), "skip") ?? "";
  return content
    .split("\n")
    .flatMap((line) => parsedReceipt(line) ?? [])
    .filter((receipt) => receipt.session === session && receipt.slice === slice)
    .at(-1);
}

function parsedReceipt(line: string): GreenReceiptRecord | undefined {
  if (line.trim() === "") return undefined;
  try {
    const value = JSON.parse(line) as Partial<GreenReceiptRecord>;
    return value.kind === GREEN_RECEIPT && typeof value.slice === "string" && typeof value.session === "string" ? (value as GreenReceiptRecord) : undefined;
  } catch {
    return undefined;
  }
}

export function verifyExceptionsOf(stateFile: string): readonly Readonly<{ slice: string; reason: string }>[] {
  const content = readFileIfPresent(receiptsFileFor(stateFile), "skip") ?? "";
  const reasons = new Map<string, string>();
  for (const receipt of content.split("\n").flatMap((line) => parsedReceipt(line) ?? [])) {
    if (receipt.passed === true && typeof receipt.exception === "string") reasons.set(receipt.slice, receipt.exception);
  }
  return [...reasons].map(([slice, reason]) => ({ slice, reason }));
}

function receiptMismatch(receipt: GreenReceiptRecord, approved: ApprovedSlice): string | undefined {
  if (receipt.passed !== true || typeof receipt.tree !== "string" || !Array.isArray(receipt.commands)) return "its newest verify did not pass";
  if ("refusal" in approved) return approved.refusal;
  if (receipt.plan_digest !== approved.digest) return "it names another plan than the approved one";
  const { verify } = approved;
  const expected = verify.kind === "commands" ? verify.commands : [];
  const ran = receipt.commands.map(({ command }) => command);
  if (ran.length !== expected.length || ran.some((command, index) => command !== expected[index])) return "it ran other commands than the approved Verify";
  if (receipt.commands.some(({ exit }) => exit !== 0)) return "one of its commands did not exit 0";
  if ((verify.kind === "exception" ? verify.reason : null) !== receipt.exception) return "its Verify-exception differs from the approved one";
  return undefined;
}

export type ThinCommitPlace = Readonly<{ stateFile: string; session: string; slice: string | undefined; tree: string | undefined }>;

export function thinCommitRefusal(cwd: string, { stateFile, session, slice, tree }: ThinCommitPlace): string | undefined {
  if (slice === undefined) return "no slice is armed; arm the slice and run oso-state verify before committing";
  const receipt = newestReceiptOf(stateFile, session, slice);
  if (receipt === undefined) return `slice ${slice} has no green receipt; run oso-state verify`;
  const mismatch = receiptMismatch(receipt, approvedSliceOf(cwd, slice));
  if (mismatch !== undefined) return `slice ${slice}'s green receipt is not valid: ${mismatch}; run oso-state verify`;
  if (tree === undefined) return "git could not read the files this commit would record";
  if (tree !== receipt.tree) return `files changed after slice ${slice}'s green receipt; run oso-state verify again on the final files`;
  return undefined;
}
