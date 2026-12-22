import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CLOSING_SLICE } from "../state/known-keys.ts";
import { approvedSliceText, divergentRepositoryOf, fullBarOf, type HeldPlan, heldPlanOf, sliceFieldCountOf, sliceFieldOf, sliceRepositoryOf } from "../state/plan.ts";
import { currentProcess, type ProcessIdentity } from "../state/process-identity.ts";
import { adoptedFromOf, gitTopLevelOf, isoTimestamp, readFileIfPresent, readValue, resumeHoldRefusal, runsDirectoryOf, sha256Hex, stateFileFor } from "../state/store.ts";
import { FAILING_CHECK, VERIFY_EXCEPTION, verifyCommandsOf } from "../state/verify-line.ts";
import { appendJsonLine } from "./record.ts";

const GREEN_RECEIPT = "green-receipt";
const LAUNCH_FAILED_EXIT = 127;

export type CommandRun = Readonly<{ command: string; exit: number; seconds?: number }>;

export type RunningCommand = Readonly<{ command: string; position: number; total: number; started: string; process: ProcessIdentity }>;

export type GreenReceiptRecord = Readonly<{
  kind: typeof GREEN_RECEIPT;
  slice: string;
  session: string;
  plan_digest: string;
  plan_revision: string;
  commands: readonly CommandRun[];
  exception: string | null;
  tree: string;
  passed: boolean;
  time: string;
  running?: RunningCommand;
}>;

export type ApprovedVerify =
  | Readonly<{ kind: "commands"; commands: readonly string[] }>
  | Readonly<{ kind: "exception"; reason: string }>
  | Readonly<{ kind: "missing"; reason: string }>;

export type VerifyOutcome =
  | Readonly<{ kind: "refused"; reason: string }>
  | Readonly<{ kind: "failed"; runs: readonly CommandRun[] }>
  | Readonly<{ kind: "receipted"; receipt: GreenReceiptRecord }>;

type ApprovedSlice = Readonly<{ digest: string; revision: string; verify: ApprovedVerify }> | Readonly<{ refusal: string }>;

const WORD = /[\p{L}\p{N}]/u;

function receiptsFileFor(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "receipts.jsonl");
}

export function approvedVerifyOf(sliceText: string): ApprovedVerify {
  const field = sliceFieldOf(sliceText, "Verify");
  if (field === undefined) return { kind: "missing", reason: "its approved block has no Verify line" };
  if (sliceFieldCountOf(sliceText, "Verify") > 1) return { kind: "missing", reason: "its approved block has more than one Verify line" };
  return field.startsWith(VERIFY_EXCEPTION) ? exceptionOf(field.slice(VERIFY_EXCEPTION.length).trim()) : verifyCommandsOf(field);
}

function exceptionOf(reason: string): ApprovedVerify {
  if (reason.includes("`")) return { kind: "missing", reason: "its Verify line mixes a Verify-exception with commands" };
  const stated = reason.split(FAILING_CHECK)[0] ?? "";
  return WORD.test(stated) ? { kind: "exception", reason } : { kind: "missing", reason: "its Verify-exception states no reason" };
}

function approvedSliceOf(cwd: string, slice: string): ApprovedSlice {
  const held = heldPlanOf(cwd);
  if (held.kind === "none" || held.approval !== "approved") return { refusal: "no approved plan is held" };
  const integrity = planIntegrityRefusal(held);
  if (integrity !== undefined) return { refusal: integrity };
  if (slice === CLOSING_SLICE) return approvedCloseOf(cwd, held);
  const sliceText = approvedSliceText(held.current, slice);
  if (sliceText === undefined) return { refusal: `the approved plan has no slice ${slice}` };
  const here = gitTopLevelOf(cwd);
  const divergence = divergenceRefusal(held, here);
  if (divergence !== undefined) return { refusal: divergence };
  const repository = here === undefined ? { kind: "unresolved" as const, reason: "git could not read this repository" } : sliceRepositoryOf(held.root, sliceText, here);
  if (repository.kind === "elsewhere") return { refusal: `slice ${slice} belongs to ${repository.repository}; arm, verify and commit it from there` };
  if (repository.kind === "unresolved") return { refusal: `slice ${slice} has no repository oso can resolve: ${repository.reason}` };
  return approvedAs(cwd, held, approvedVerifyOf(sliceText));
}

type HeldDocument = Extract<HeldPlan, { kind: "held" }>;

function approvedCloseOf(cwd: string, held: HeldDocument): ApprovedSlice {
  const divergence = divergenceRefusal(held, gitTopLevelOf(cwd));
  if (divergence !== undefined) return { refusal: divergence };
  const bar = fullBarOf(held, cwd);
  if (bar.kind === "absent") return { refusal: `the close has no recorded bar here: ${bar.reason}; run the project's checks yourself and close on verify_green` };
  return approvedAs(cwd, held, bar);
}

function approvedAs(cwd: string, held: HeldDocument, verify: ApprovedVerify): ApprovedSlice {
  return { digest: held.identity, revision: readValue(stateFileFor(cwd), "plan_revision") ?? "0", verify };
}

function divergenceRefusal(held: HeldDocument, here: string | undefined): string | undefined {
  const divergent = here === undefined ? undefined : divergentRepositoryOf(held, here);
  if (divergent === undefined) return undefined;
  return `${divergent} holds another version of this plan than this repository; publish the same plan in both before verifying or committing`;
}

function planIntegrityRefusal(held: HeldDocument): string | undefined {
  if (sha256Hex(held.document) !== held.digest) return "the approved plan snapshot no longer hashes to its approved digest";
  if (held.currentDigest === undefined || sha256Hex(held.current) !== held.currentDigest) {
    return "the operational plan changed outside an approval or an amendment; publish it again through the amendment lane";
  }
  return undefined;
}

const OSO_PRE_COMMIT = /precommit\.js|git-hooks\/pre-commit/u;

export function preCommitHookRefusal(cwd: string): string | undefined {
  const hook = gitOutput(cwd, ["rev-parse", "--path-format=absolute", "--git-path", "hooks/pre-commit"]);
  const text = hook === undefined ? undefined : readFileIfPresent(hook, "skip");
  if (hook !== undefined && text !== undefined && OSO_PRE_COMMIT.test(text) && isExecutableHook(hook)) return undefined;
  return "oso's git pre-commit hook does not run in this repository, so a thin commit could record files its receipt never covered; wire it with `git config core.hooksPath <oso plugin>/git-hooks`, or call that pre-commit from the hook you already have";
}

function isExecutableHook(hook: string): boolean {
  return process.platform === "win32" || (statSync(hook).mode & 0o111) !== 0;
}

export function receiptGovernsSlice(cwd: string, slice: string | undefined): boolean {
  if (slice === undefined) return true;
  const held = heldPlanOf(cwd);
  if (held.kind === "none" || held.approval !== "approved" || planIntegrityRefusal(held) !== undefined) return true;
  if (slice === CLOSING_SLICE) return fullBarOf(held, cwd).kind === "commands";
  return approvedSliceText(held.current, slice) !== undefined;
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
  const { atimeNs, mtimeNs } = statSync(indexPath, { bigint: true });
  utimesSync(scratchIndex, wholeSecondsOf(atimeNs), wholeSecondsOf(mtimeNs));
}

function wholeSecondsOf(nanoseconds: bigint): number {
  return Number(nanoseconds / 1_000_000_000n);
}

function checkoutRootOf(cwd: string): string | undefined {
  return gitOutput(cwd, ["rev-parse", "--show-toplevel"]);
}

export function stagedTreeOf(cwd: string): string | undefined {
  return gitOutput(cwd, ["write-tree"]);
}

export function committedTreeOf(cwd: string): string | undefined {
  return gitOutput(cwd, ["rev-parse", "HEAD^{tree}"]);
}

export function filesBetween(cwd: string, before: string, after: string): readonly string[] | undefined {
  return rawGitOutput(cwd, ["diff-tree", "-r", "--name-only", "-z", before, after])?.split("\0").filter((entry) => entry !== "");
}

function gitOutput(cwd: string, argv: readonly string[], env: NodeJS.ProcessEnv = process.env): string | undefined {
  return rawGitOutput(cwd, argv, env)?.trim();
}

function rawGitOutput(cwd: string, argv: readonly string[], env: NodeJS.ProcessEnv = process.env): string | undefined {
  const run = spawnSync("git", ["-C", cwd, ...argv], { encoding: "utf8", env });
  return run.status === 0 ? run.stdout : undefined;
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

export type VerifyRequest = Readonly<{ cwd: string; stateFile: string; session: string; slice: string; announce: (running: RunningCommand) => void }>;

export function verifySlice({ cwd, stateFile, session, slice, announce }: VerifyRequest): VerifyOutcome {
  const approved = approvedSliceOf(cwd, slice);
  if ("refusal" in approved) return { kind: "refused", reason: approved.refusal };
  const { digest, revision, verify } = approved;
  if (verify.kind === "missing") return { kind: "refused", reason: `slice ${slice} cannot be receipted: ${verify.reason}` };
  const commands = verify.kind === "commands" ? verify.commands : [];
  const runner = currentProcess();
  const runningAt = (index: number): RunningCommand | undefined => {
    const command = commands[index];
    return command === undefined ? undefined : { command, position: index + 1, total: commands.length, started: isoTimestamp(), process: runner };
  };
  const recordAttempt = (runs: readonly CommandRun[], tree: string, running: RunningCommand | undefined): boolean => {
    const attempt: GreenReceiptRecord = { kind: GREEN_RECEIPT, slice, session, plan_digest: digest, plan_revision: revision, commands: runs, exception: null, tree, passed: false, time: isoTimestamp(), ...(running !== undefined && { running }) };
    return appendJsonLine(receiptsFileFor(stateFile), session, () => attempt);
  };
  if (!recordAttempt([], "", runningAt(0))) {
    return { kind: "refused", reason: "the attempt could not be recorded, so nothing ran and no receipt changed" };
  }
  const top = checkoutRootOf(cwd);
  const before = top === undefined ? undefined : workingTreeOf(top);
  if (top === undefined || before === undefined) return { kind: "refused", reason: "git could not read the working tree" };
  const runs: CommandRun[] = [];
  for (const [index, command] of commands.entries()) {
    const running = runningAt(index);
    if (running !== undefined) announce(running);
    if (index > 0 && !recordAttempt(runs, before, running)) return { kind: "refused", reason: `${command} could not be recorded, so it did not run` };
    const startedAt = performance.now();
    const exit = exitOf(command, top);
    runs.push({ command, exit, seconds: Math.round((performance.now() - startedAt) / 1000) });
  }
  const after = workingTreeOf(top);
  const passed = runs.every(({ exit }) => exit === 0) && after === before;
  const receipt: GreenReceiptRecord = {
    kind: GREEN_RECEIPT,
    slice,
    session,
    plan_digest: digest,
    plan_revision: revision,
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

type NewestReceipt = Readonly<{ kind: "none" }> | Readonly<{ kind: "unreadable" }> | Readonly<{ kind: "found"; receipt: GreenReceiptRecord }>;

function newestReceiptOf(stateFile: string, slice: string, writtenHere: (session: string) => boolean): NewestReceipt {
  const content = readFileIfPresent(receiptsFileFor(stateFile), "skip") ?? "";
  let newest: NewestReceipt = { kind: "none" };
  for (const line of content.split("\n")) {
    if (line.trim() === "") continue;
    const receipt = parsedReceipt(line);
    if (receipt === undefined) newest = newest.kind === "none" ? newest : { kind: "unreadable" };
    else if (writtenHere(receipt.session) && receipt.slice === slice) newest = { kind: "found", receipt };
  }
  return newest;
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

export function receiptsOfPlan(stateFile: string, planDigest: string): readonly GreenReceiptRecord[] {
  return receiptsIn(stateFile).filter((receipt) => receipt.plan_digest === planDigest);
}

export function receiptsIn(stateFile: string): readonly GreenReceiptRecord[] {
  const content = readFileIfPresent(receiptsFileFor(stateFile), "skip") ?? "";
  return content.split("\n").flatMap((line) => parsedReceipt(line) ?? []).map(withReadableCommands);
}

function withReadableCommands(receipt: GreenReceiptRecord): GreenReceiptRecord {
  return { ...receipt, commands: Array.isArray(receipt.commands) ? receipt.commands.filter(isCommandRun) : [] };
}

export function verifyExceptionsOf(stateFile: string, planDigest: string): readonly Readonly<{ slice: string; reason: string }>[] {
  const reasons = new Map<string, string>();
  for (const receipt of receiptsOfPlan(stateFile, planDigest)) {
    if (receipt.passed === true && typeof receipt.exception === "string") reasons.set(receipt.slice, receipt.exception);
    else reasons.delete(receipt.slice);
  }
  return [...reasons].map(([slice, reason]) => ({ slice, reason }));
}

function isCommandRun(value: unknown): value is CommandRun {
  if (typeof value !== "object" || value === null) return false;
  const { command, exit } = value as Partial<CommandRun>;
  return typeof command === "string" && typeof exit === "number";
}

function receiptMismatch(receipt: GreenReceiptRecord, approved: ApprovedSlice): string | undefined {
  if (receipt.passed !== true || typeof receipt.tree !== "string" || receipt.tree === "") return "its newest verify did not pass";
  if (!Array.isArray(receipt.commands) || !receipt.commands.every(isCommandRun)) return "its command records are malformed";
  if (receipt.exception !== null && typeof receipt.exception !== "string") return "its Verify-exception record is malformed";
  if ("refusal" in approved) return approved.refusal;
  if (receipt.plan_digest !== approved.digest) return "it names another plan than the approved one";
  if (receipt.plan_revision !== approved.revision) return "it was recorded under an earlier version of the plan";
  const { verify } = approved;
  if (verify.kind === "missing") return `the approved slice cannot be receipted: ${verify.reason}`;
  const expected = verify.kind === "commands" ? verify.commands : [];
  const ran = receipt.commands.map(({ command }) => command);
  if (ran.length !== expected.length || ran.some((command, index) => command !== expected[index])) return "it ran other commands than the approved Verify";
  if (receipt.commands.some(({ exit }) => exit !== 0)) return "one of its commands did not exit 0";
  if ((verify.kind === "exception" ? verify.reason : null) !== receipt.exception) return "its Verify-exception differs from the approved one";
  return undefined;
}

type JudgedReceipt = Exclude<NewestReceipt, { kind: "found" }> | Readonly<{ kind: "valid"; tree: string }> | Readonly<{ kind: "invalid"; receipt: GreenReceiptRecord; reason: string }>;

function judgedReceiptOf(cwd: string, slice: string, newest: NewestReceipt): JudgedReceipt {
  if (newest.kind !== "found") return newest;
  const { receipt } = newest;
  const reason = receiptMismatch(receipt, approvedSliceOf(cwd, slice));
  return reason === undefined ? { kind: "valid", tree: receipt.tree } : { kind: "invalid", receipt: withReadableCommands(receipt), reason };
}

export function closingReceiptOf(cwd: string, stateFile: string): JudgedReceipt {
  return judgedReceiptOf(cwd, CLOSING_SLICE, newestReceiptOf(stateFile, CLOSING_SLICE, () => true));
}

export type ThinCommitPlace = Readonly<{ stateFile: string; session: string; slice: string | undefined; tree: string | undefined }>;

export function thinCommitRefusal(cwd: string, { stateFile, session, slice, tree }: ThinCommitPlace): string | undefined {
  if (slice === undefined) return "no slice is armed; arm the slice and run oso-state verify before committing";
  const step = slice === CLOSING_SLICE ? "the close" : `slice ${slice}`;
  const held = resumeHoldRefusal(stateFile);
  if (held !== undefined) return held;
  const sessions = [session, ...adoptedFromOf(readFileIfPresent(stateFile, "skip") ?? "")];
  const newest = judgedReceiptOf(cwd, slice, newestReceiptOf(stateFile, slice, (writer) => sessions.includes(writer)));
  if (newest.kind === "none") return `${step} has no green receipt; run oso-state verify`;
  if (newest.kind === "unreadable") return `a receipt record after ${step}'s newest one is unreadable; run oso-state verify`;
  if (newest.kind === "invalid") return `${step}'s green receipt is not valid: ${newest.reason}; run oso-state verify`;
  if (tree === undefined) return "git could not read the files this commit would record";
  if (tree !== newest.tree) return `files changed after ${step}'s green receipt; run oso-state verify again on the final files`;
  return undefined;
}
