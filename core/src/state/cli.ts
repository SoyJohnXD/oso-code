import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { integrationVerifierTierOfWave, readProfileKnobs } from "../install/profile.ts";
import { abstractionScanReport } from "../scan/abstraction-scan.ts";
import { ScanFailure } from "../scan/changed-lines.ts";
import { commentScanReport } from "../scan/comment-scan.ts";
import { ereReads } from "../shell/ere.ts";
import { isSliceId } from "../verdict/grammar.ts";
import {
  APPLIER_OUTCOMES,
  appendApplierDone,
  appendLaunch,
  BLOCKED_STREAK_TO_ESCALATE,
  fileOverlapWarnings,
  fixLaunchRefusal,
  hasBlockedStreak,
  isChildId,
  isEscalatedSinceArming,
  DEFAULT_LAUNCH_ROUTE,
  LAUNCH_EFFORTS,
  LAUNCH_RISKS,
  launchesFileFor,
  launchKnobRefusal,
  launchPathOf,
  newestArmTimeOf,
  overlapCandidates,
  pieceLaunchRefusal,
  readLaunchLog,
} from "../verdict/launch.ts";
import { type IntegrateRequest, integrateWave, integrationReportOf, type IntegrateReport } from "../verdict/integrate.ts";
import { greenReceiptOf, type GreenReceipt, openWindowSliceOf, type PreWriteState } from "../verdict/receipt.ts";
import { committedTreeOf, preCommitHookRefusal, receiptGovernsSlice, thinCommitRefusal, verifySlice } from "../verdict/green-receipt.ts";
import { renderThinFindings, thinFindingsOf } from "../verdict/scope.ts";
import { recheckSlice, verifyRecheckSlice } from "../verdict/recheck.ts";
import {
  appendJsonLine,
  appendMarker,
  newlyArmedSliceOf,
  readVerdicts,
  RISK_HIGH,
  SLICE_MARKS,
  verdictsFileFor,
  VERIFY_GREEN_UNRECEIPTED,
} from "../verdict/record.ts";
import {
  appendLaunchToken,
  appendMemberPlacement,
  appendPlannedFilesWidening,
  appendWave,
  effectiveRiskOf,
  GATE_VERDICTS,
  launchTokenRefusal,
  mainMemberFilesRefusal,
  MEMBER_PLACES,
  NARROWING_CAUSES,
  type NarrowingCause,
  newestWave,
  newestWaveNamed,
  newestWaveOwnedBy,
  placementRefusal,
  plannedFilesWideningRefusal,
  type ProfileKnobs,
  readWaveLog,
  restartedMembersOf,
  SLICE_RISKS,
  type WaveRecord,
  type WaveRestart,
  type WaveSlice,
  waveRestartRefusal,
  waveGatePassed,
  waveStartedFor,
  waveWidthRefusal,
  workspacesDeclaredIn,
} from "../verdict/wave.ts";
import { readUsage, usageFileFor } from "../verdict/usage.ts";
import { recordStrongLaunchReason, strongClassOfReason, strongLaunchesFileFor } from "../verdict/strong-launch.ts";
import { type GreensRead, INTEGRATION_RED, integrationRedsIn, renderReportTable, unreceiptedGreensIn, verdictMetrics } from "../verdict/report.ts";
import { checkoutRootOf, checkoutStateOf } from "../verdict/worktrees.ts";
import * as knownKeys from "./known-keys.ts";
import * as plan from "./plan.ts";
import * as store from "./store.ts";
import * as transitions from "./transitions.ts";
import { watchInFlight } from "./watch.ts";

const USAGE = `usage: oso-state --session <id> set key=value [key=value ...]
       oso-state --session <id> get key
       oso-state --session <id> show
       oso-state --session <id> clear
       oso-state --session <id> resume
       oso-state --session <id> close
       oso-state --session <id> close-slice <n>
       oso-state --session <id> event <type> [detail]
       oso-state --session <id> capture-plan <sha256>
       oso-state --session <id> approve-plan <sha256>
       oso-state --session <id> cancel-plan <sha256>
       oso-state --session <id> amend-plan <slice-id>
       oso-state --session <id> deny-pattern add <pattern>
       oso-state --session <id> watch
       oso-state --session <id> mark <diagnosed|escalated|empty-result> [slice]
       oso-state --session <id> wave start <wave> [--change <name>] [--narrowed <cause>] [--generated <pathspec> ...] <member> [<member> ...]
       oso-state --session <id> wave files <wave> <slice> <file> [<file> ...]
       oso-state --session <id> launch-token <wave> <token> <slice> [<slice> ...]
       oso-state --session <id> gate <wave> <pass|fail> <failing-check|none>
       oso-state --session <id> promote <slice> <reason>
       oso-state --session <id> recheck [slice] [--verify <command> ...]
       oso-state --session <id> verify
       oso-state --session <id> integrate <change> <wave> [--generated <pathspec> ... --regenerate <cmd> --check <cmd>]
       oso-state --session <id> env-report [--park] <text>
       oso-state --session <id> strong-launch <model> <reason>
       oso-state journal <text>
       oso-state journal --path
       oso-state scan comments <ref>
       oso-state scan abstractions <ref>
       oso-state [--session <id>] applier-launch <slice> <model> <effort> <risk> [inline|fresh|continued|piece] [child] [--files <file> ...]
       oso-state [--session <id>] applier-done <slice> <child> <done|blocked|empty>
       oso-state report [--json]

verify runs the armed slice's approved Verify commands (the backticked commands
before failing-check: in the approved plan) under thin execution
(mode=plan execution=thin), each with its own exit status, and records a green
receipt bound to the plan digest and the exact files; any later change makes
the commit refuse until verify runs again. A Verify-exception slice is
receipted without commands and stays visible.

env-report appends an env-report milestone to the run journal and logs an
env-report event with the text, for an environment problem the run cannot fix
(a missing hook script, a failed teardown, a lost state file); --park also
parks the live unattended run in the same locked write, and is refused when no
run is live.

scan reads the working directory's own repository, reports every hit on stdout
and exits 0 whether or not it found any. comments flags the inline comments the
diff since <ref> adds; abstractions flags the exports it adds that fewer than
two use sites reach.

applier-launch records one applier launch of a slice with its model, its effort
(low, medium, high, xhigh, max or default) and its risk (low, high or none), so
report can cross each slice's first verdict with the model that built it. Its
route is inline when the orchestrator writes the slice itself, fresh (the
default) for a new child, continued for a child resumed by its id, which a
continued launch must name, and piece for any separable assignment inside a
slice, allowed only before the slice's first verdict since its wave start and
counted neither as a fix launch nor in the blocked streak. --files names the
files the launch writes; a file another open launch of the armed wave also
names is warned on stderr, never refused. applier-done records the outcome of a
child's report once it was read. Both record the session --session names, or
none without it. Any other argument list is refused with this usage. wave start
and applier-launch are also refused when they break the model profile's knobs.

strong-launch records the reason one main-thread launch under an armed flow
runs on an opus- or fable-class model, or as a fork when <model> is fork; the
next such launch of the session nothing else justifies uses it up. It is
refused for any other model.

report reads this repository's verdict records and prints the armed slice with
its rounds since its arming and since its newest diagnosis, the first-fail
rate, rounds per slice, escalated slices, verdicts by model, applier models by
risk band, launches and first-fail rate by route, the launches since the
newest wave start that no applier-done answers, malformed reports, unreceipted
greens and the slices a recheck-pass closed; --json prints the same fields as
one JSON object.

mark records a diagnosis, an escalation or an empty applier result against the
armed slice, and is refused when no slice is armed; inside a started wave it
takes the id of one of the wave's slices instead.

wave start records a wave's slices with their risk, place and planned files,
and the HEAD and branch of the checkout it runs in as the wave start, and arms
each slice, so its rounds are counted per slice. A member is
<slice>=<low|high>@<main|worktree>[:<file>,...], and a member written without @
is a main member, which names its planned files. It is refused when two main
members plan the same file outside the --generated pathspecs, or a main member
plans a lockfile or the package.json of the repository root or of a declared
workspace; the wave records those pathspecs as its generated outputs. The wave
belongs to --change, or to the state's auto_change, and --narrowed
<conflict-twice|gate-red-twice|chain> records why the wave is narrower than the
graph. Started again for the same change and wave, it keeps the stored record,
its start and its verdicts, and only moves a member from main to a worktree or
adds planned files. wave files appends files to a
main member's planned files, refused when one collides with another main
member's planned files or is a lockfile or the package.json of the root or of
a workspace. launch-token registers the slices one verifier launch covers and is
refused for an id outside the wave, a batch of more than 3 slices or a batch
holding a high-risk slice.
gate records the verdict of a started wave's scripted integration gate with the
check that failed, or none when it passed, and logs a failing one as an
integration red.

promote records that a slice of the armed wave became high risk, with its
reason; the slice is then refused a verify recheck and needs its own verifier
pass.

recheck runs the recheck commands of the armed slice's newest fail verdict in
the main checkout, or in its worktree for a worktree member of a started wave,
and records a recheck-pass only when every one exits 0; it is refused when a
finding carries no recheck, and inside a started wave it takes the id of one of
the wave's slices. With --verify <command>, given once per command, it instead
runs those commands of a low-risk member of the started wave in that member's
checkout and records a verify-recheck-pass only when every one exits 0; it is
refused for a high-risk member, which keeps its own verifier pass.

integrate merges each worktree member's branch oso/<change>/<slice> of a
started wave into the main checkout in the recorded order, then removes their
worktrees and deletes their branches without forcing either; a main member is
never merged and must already be committed. It refuses before merging anything
when git does not hold what the wave recorded, exits 2 on a conflict and 3 on
any other failed merge. --generated, --regenerate and --check come together,
and --generated names exactly the wave's recorded generated outputs: conflicts
confined to them keep this side, pending ones are discarded, the regenerate
command rebuilds them once every branch is in and the check must then pass.

watch polls this session's in-flight delegations and exits 0 once none is left,
or 3 naming each one silent for 60 minutes, in flight for 3 hours or ended
without notice; each is named once across watches.
`;

class UsageError extends Error {}

class RefusedError extends Error {
  readonly verb: string;

  constructor(verb: string, reason: string) {
    super(reason);
    this.verb = verb;
  }
}

export function main(argv: readonly string[]): number {
  try {
    return dispatch(argv);
  } catch (error) {
    return report(error, verbOf(argv));
  }
}

function verbOf(argv: readonly string[]): string {
  const first = argv[0];
  if (first === "journal" || first === "scan" || first === "report" || first === "applier-launch" || first === "applier-done") return first;
  return argv[2] ?? "";
}

function report(error: unknown, verb: string): number {
  if (error instanceof UsageError) {
    process.stderr.write(USAGE);
    return 1;
  }
  if (error instanceof RefusedError) {
    process.stderr.write(`oso-state: ${error.verb} refused: ${error.message}\n`);
    return 1;
  }
  if (error instanceof store.GatesOwnedElsewhereError) {
    process.stderr.write(`oso-state: ${verb} refused: ${error.message}\n`);
    return 1;
  }
  if (error instanceof store.LockTimeoutError) {
    process.stderr.write(`oso-state: ${error.message}\n`);
    return 1;
  }
  if (error instanceof store.JournalAppendError) {
    process.stderr.write(`oso-state: journal: ${error.message}\n`);
    return 1;
  }
  if (error instanceof store.StateFileUnreadableError) {
    process.stderr.write(`oso-state: ${verb}: ${error.message}\n`);
    return 1;
  }
  if (error instanceof plan.PlanApprovalError) {
    process.stderr.write(`oso-state: ${error.message}\n`);
    return 1;
  }
  if (error instanceof plan.PlanFailure) {
    process.stderr.write(`oso-state: plan: ${error.message}\n`);
    return 1;
  }
  if (error instanceof ScanFailure) {
    process.stderr.write(`oso-state: scan: ${error.message}\n`);
    return 1;
  }
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`oso-state: ${message}\n`);
  return 1;
}

function dispatch(argv: readonly string[]): number {
  const first = argv[0];
  if (first === "journal") return runJournal(argv.slice(1));
  if (first === "scan") return dispatchScan(argv.slice(1));
  if (first === "report") return runReport(argv.slice(1));
  if (first === "applier-launch") return runApplierLaunch(null, argv.slice(1));
  if (first === "applier-done") return runApplierDone(null, argv.slice(1));
  if (first !== "--session") throw new UsageError();

  const sessionId = sanitizeSession(argv[1] ?? "");
  if (sessionId === "") throw new UsageError();
  const action = argv[2] ?? "";
  const remaining = argv.slice(3);

  switch (action) {
    case "set":
      return runSet(sessionId, remaining);
    case "get":
      return runGet(remaining);
    case "show":
      return runShow();
    case "clear":
      return runClear(sessionId);
    case "resume":
      return runResume(sessionId);
    case "close":
      return runClose(sessionId);
    case "close-slice":
      return runCloseSlice(sessionId, remaining);
    case "event":
      return runEvent(sessionId, remaining);
    case "journal":
      return runJournal(remaining);
    case "env-report":
      return runEnvReport(sessionId, remaining);
    case "capture-plan":
      return runCapturePlan(sessionId, remaining);
    case "approve-plan":
      return runApprovePlan(sessionId, remaining);
    case "cancel-plan":
      return runCancelPlan(sessionId, remaining);
    case "amend-plan":
      return runAmendPlan(sessionId, remaining);
    case "deny-pattern":
      return runDenyPattern(sessionId, remaining);
    case "watch":
      return runWatch(sessionId, remaining);
    case "mark":
      return runMark(sessionId, remaining);
    case "wave":
      return runWave(sessionId, remaining);
    case "launch-token":
      return runLaunchToken(sessionId, remaining);
    case "gate":
      return runGate(sessionId, remaining);
    case "promote":
      return runPromote(sessionId, remaining);
    case "verify":
      return runVerify(sessionId, remaining);
    case "recheck":
      return runRecheck(sessionId, remaining);
    case "integrate":
      return runIntegrate(sessionId, remaining);
    case "applier-launch":
      return runApplierLaunch(sessionId, remaining);
    case "applier-done":
      return runApplierDone(sessionId, remaining);
    case "strong-launch":
      return runStrongLaunch(sessionId, remaining);
    case "scan":
      return dispatchScan(remaining);
    case "report":
      return runReport(remaining);
    default:
      throw new UsageError();
  }
}

function dispatchScan(remaining: readonly string[]): number {
  const [subject, ref, ...rest] = remaining;
  if (rest.length > 0 || ref === undefined || ref === "") throw new UsageError();
  if (subject === "comments") return writeScan(commentScanReport(process.cwd(), ref));
  if (subject === "abstractions") return writeScan(abstractionScanReport(process.cwd(), ref));
  throw new UsageError();
}

function writeScan(report: string): number {
  process.stdout.write(report);
  return 0;
}

function runSet(sessionId: string, pairs: readonly string[]): number {
  if (pairs.length < 1) throw new UsageError();
  const rejection = knownKeys.setPairRejection(pairs);
  if (rejection !== undefined) throw new RefusedError("set", rejection);
  const stateFile = store.stateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    const owner = store.foreignGateOwner(stateFile, sessionId);
    if (owner !== undefined && knownKeys.pairsTouchAGateKey(pairs)) throw new store.GatesOwnedElsewhereError(owner);
    const written = new Map(pairs.map(store.splitPair));
    refuseAutoWithoutAChange(stateFile, written);
    const preWriteSlice = store.readValue(stateFile, "active_slice") ?? "none";
    const openWindow = openWindowSliceOf(store.readFileIfPresent(stateFile, "skip") ?? "");
    const receipt = receiptOfGreen(stateFile, "set", { slice: preWriteSlice, openWindow }, written);
    const content = store.writeStatePairs(stateFile, pairs, owner ?? sessionId);
    store.syncLiveAutoMarker(stateFile, content);
    store.logSet(sessionId, pairs);
    logUnreceiptedGreen(sessionId, receipt);
    markArming(stateFile, sessionId, newlyArmedSliceOf(preWriteSlice, written), content);
    process.stdout.write(content);
    return 0;
  });
}

function refuseAutoWithoutAChange(stateFile: string, written: ReadonlyMap<string, string>): void {
  if (written.get("auto") !== "running") return;
  const change = written.get("auto_change") ?? store.readValue(stateFile, "auto_change") ?? "";
  if (change === "") {
    throw new RefusedError("set", "auto=running needs auto_change, set already or in the same call (auto_change=<change-slug>)");
  }
}

function receiptOfGreen(
  stateFile: string,
  verb: string,
  preWrite: PreWriteState,
  written: ReadonlyMap<string, string>,
): GreenReceipt {
  const receipt = greenReceiptOf({ verdictsFile: verdictsFileFor(stateFile), wavesFile: store.wavesFileFor(stateFile) }, preWrite, written);
  if (receipt.kind === "refused") throw new RefusedError(verb, receipt.reason);
  return receipt;
}

function logUnreceiptedGreen(sessionId: string, receipt: GreenReceipt): void {
  if (receipt.kind !== "unreceipted") return;
  store.logEvent({ event: VERIFY_GREEN_UNRECEIPTED, session: sessionId, command: receipt.slice });
}

function markArming(stateFile: string, sessionId: string, slice: string | undefined, content: string): void {
  if (slice === undefined) return;
  const change = store.recordedStateValue(content, "auto_change");
  appendMarker(verdictsFileFor(stateFile), { kind: "arm", slice, session: sessionId, change });
}

function runMark(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length < 1 || remaining.length > 2) throw new UsageError();
  const [word, waveSlice] = remaining as [string, string | undefined];
  const mark = SLICE_MARKS.find((value) => value === word);
  if (mark === undefined) throw new RefusedError("mark", `${word} is not one of ${SLICE_MARKS.join(", ")}`);
  const stateFile = store.stateFileFor(process.cwd());
  const slice = waveSlice === undefined ? activeSliceIn(stateFile) : memberOfArmedWave(stateFile, `mark ${mark}`, waveSlice).slice;
  if (slice === null) throw new RefusedError(`mark ${mark}`, "no slice is armed");
  const change = store.recordedStateValue(store.readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  appendMarker(verdictsFileFor(stateFile), { kind: mark, slice, session: sessionId, change });
  return 0;
}

function memberOfArmedWave(stateFile: string, verb: string, slice: string): WaveSlice {
  const member = newestWave(readWaveLog(store.wavesFileFor(stateFile)))?.slices.find((candidate) => candidate.slice === slice);
  if (member === undefined) throw new RefusedError(verb, `slice ${slice} is not in the armed wave`);
  return member;
}

function runPromote(sessionId: string, remaining: readonly string[]): number {
  const [slice, reason, ...rest] = remaining;
  if (rest.length > 0 || slice === undefined || reason === undefined || reason.trim() === "") throw new UsageError();
  const stateFile = store.stateFileFor(process.cwd());
  memberOfArmedWave(stateFile, "promote", slice);
  const change = store.recordedStateValue(store.readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  if (!appendMarker(verdictsFileFor(stateFile), { kind: RISK_HIGH, slice, session: sessionId, change, reason })) {
    throw new RefusedError("promote", "the promotion could not be written");
  }
  return 0;
}

function runVerify(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length > 0) throw new UsageError();
  const stateFile = store.stateFileFor(process.cwd());
  if (store.readValue(stateFile, "mode") !== "plan" || store.readValue(stateFile, "execution") !== "thin") {
    throw new RefusedError("verify", "verify receipts a slice of plan mode's thin execution; set mode=plan execution=thin first");
  }
  store.refuseGateWritesByAForeignSession(stateFile, sessionId);
  const slice = activeSliceIn(stateFile);
  if (slice === null) throw new RefusedError("verify", "no slice is armed");
  const unhooked = preCommitHookRefusal(process.cwd());
  if (unhooked !== undefined) throw new RefusedError("verify", unhooked);
  const outcome = verifySlice({ cwd: process.cwd(), stateFile, session: sessionId, slice });
  if (outcome.kind === "refused") throw new RefusedError("verify", outcome.reason);
  const report = outcome.kind === "failed" ? outcome.runs : outcome.receipt.commands;
  process.stdout.write(report.map(({ command, exit }) => `oso-state: verify ${slice}: ${command} exited ${exit}\n`).join(""));
  if (outcome.kind === "failed") return 1;
  const exception = outcome.receipt.exception;
  process.stdout.write(exception === null ? `oso-state: verify ${slice}: green receipt recorded for tree ${outcome.receipt.tree}\n` : `oso-state: verify ${slice}: Verify-exception receipted (${exception}) for tree ${outcome.receipt.tree}\n`);
  return 0;
}

function runRecheck(sessionId: string, remaining: readonly string[]): number {
  const { waveSlice, verify } = recheckArgumentsOf(remaining);
  const stateFile = store.stateFileFor(process.cwd());
  const member = waveSlice === undefined ? undefined : memberOfArmedWave(stateFile, "recheck", waveSlice);
  const slice = member?.slice ?? activeSliceIn(stateFile);
  if (slice === null) throw new RefusedError("recheck", "no slice is armed");
  const change = store.recordedStateValue(store.readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  const request = {
    cwd: process.cwd(),
    verdictsFile: verdictsFileFor(stateFile),
    session: sessionId,
    change,
    slice,
    place: member?.place ?? "main",
    run: newestWave(readWaveLog(store.wavesFileFor(stateFile))),
  };
  if (verify.length > 0 && member === undefined) {
    throw new RefusedError("recheck", `--verify rechecks a member of the started wave, and ${slice} is none: name the member as recheck <slice> --verify <command>`);
  }
  const wave = request.run;
  const risk = wave === undefined || member === undefined ? undefined : effectiveRiskOf(wave, slice, readVerdicts(request.verdictsFile).entries);
  const outcome = member !== undefined && risk !== undefined && verify.length > 0 ? verifyRecheckSlice({ ...request, risk, commands: verify }) : recheckSlice(request);
  if (outcome.kind === "refused") throw new RefusedError("recheck", outcome.reason);
  if (outcome.kind === "failed") {
    process.stderr.write(outcome.failures.map((failure) => `oso-state: recheck ${slice}: ${failure}\n`).join(""));
    return 1;
  }
  const recorded = verify.length > 0 ? "verify-recheck-pass" : "recheck-pass";
  process.stdout.write(`oso-state: recheck ${slice}: ${outcome.commands} commands exited 0, ${recorded} recorded\n`);
  return 0;
}

function recheckArgumentsOf(remaining: readonly string[]): Readonly<{ waveSlice: string | undefined; verify: readonly string[] }> {
  const waveSlice = remaining[0]?.startsWith("--") === false ? remaining[0] : undefined;
  const flags = waveSlice === undefined ? remaining : remaining.slice(1);
  const verify: string[] = [];
  for (let index = 0; index < flags.length; index += 2) {
    const command = flags[index + 1];
    if (flags[index] !== "--verify" || command === undefined || command.trim() === "") throw new UsageError();
    verify.push(command);
  }
  return { waveSlice, verify };
}

function runIntegrate(sessionId: string, remaining: readonly string[]): number {
  const outcome = integrateWave(integrateRequestOf(remaining));
  if (outcome.kind === "refused") throw new RefusedError("integrate", outcome.reason);
  if (outcome.kind === "conflict") store.logEvent({ event: "merge-conflict", session: sessionId, command: outcome.at.branch });
  process.stdout.write(integrationReportOf(outcome));
  return INTEGRATE_EXIT_CODES[outcome.kind];
}

const INTEGRATE_EXIT_CODES: Readonly<Record<IntegrateReport["kind"], number>> = { done: 0, conflict: 2, failed: 3 };

function integrateRequestOf(remaining: readonly string[]): IntegrateRequest {
  const [change, wave, ...flags] = remaining;
  if (change === undefined || wave === undefined || change.startsWith("--") || wave.startsWith("--")) throw new UsageError();
  const { generated, regenerate, check } = integrateFlagsOf(flags);
  const cwd = process.cwd();
  const request = { cwd, wavesFile: store.wavesFileFor(store.stateFileFor(cwd)), change, wave };
  if (generated.length > 0 && regenerate !== undefined && check !== undefined) {
    return { ...request, regeneration: { generated, regenerate, check } };
  }
  if (generated.length > 0 || regenerate !== undefined || check !== undefined) {
    throw new RefusedError("integrate", "--generated, --regenerate and --check come together, or none of them");
  }
  return { ...request, regeneration: null };
}

function integrateFlagsOf(flags: readonly string[]): Readonly<{ generated: readonly string[]; regenerate: string | undefined; check: string | undefined }> {
  const generated: string[] = [];
  let regenerate: string | undefined;
  let check: string | undefined;
  for (let index = 0; index < flags.length; index += 2) {
    const [flag, value] = [flags[index], flags[index + 1]];
    if (value === undefined) throw new UsageError();
    if (flag === "--generated") generated.push(value);
    else if (flag === "--regenerate" && regenerate === undefined) regenerate = value;
    else if (flag === "--check" && check === undefined) check = value;
    else throw new UsageError();
  }
  return { generated, regenerate, check };
}

function runWave(sessionId: string, remaining: readonly string[]): number {
  const [subverb, wave, ...rest] = remaining;
  if (wave === undefined) throw new UsageError();
  if (subverb === "files") return runWaveFiles(sessionId, wave, rest);
  if (subverb !== "start") throw new UsageError();
  const startArguments = waveStartArgumentsOf(rest);
  const stateFile = store.stateFileFor(process.cwd());
  const knobs = readProfileKnobs(stateFile);
  const workspaces = workspacesDeclaredIn(checkoutRootOf(process.cwd()) ?? process.cwd());
  const start = waveStartOf(wave, startArguments, knobs, workspaces);
  if ("refusal" in start) throw new RefusedError("wave start", start.refusal);
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    const change = startArguments.change ?? store.recordedStateValue(store.readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
    const wavesFile = store.wavesFileFor(stateFile);
    const log = readWaveLog(wavesFile);
    const owner = { change, session: sessionId };
    const stored = waveStartedFor(log, wave, owner);
    if (stored !== undefined) return restartWave(sessionId, wavesFile, stored, { ...start, ...startArguments }, workspaces);
    const newest = newestWaveOwnedBy(log, owner);
    if (newest !== undefined && !waveGatePassed(log, newest)) {
      throw new RefusedError("wave start", `${newest.wave} has no gate pass; record it with oso-state gate ${newest.wave} pass none before the next wave starts`);
    }
    const checkout = checkoutStateOf(process.cwd());
    const { generated, narrowed } = startArguments;
    if (!appendWave(wavesFile, { wave, slices: start.members, generated, session: sessionId, change, ...checkout, knobs, narrowed })) {
      throw new RefusedError("wave start", "the wave record could not be written");
    }
    for (const { slice } of start.members) {
      appendMarker(verdictsFileFor(stateFile), { kind: "arm", slice, session: sessionId, change, wave });
    }
    return 0;
  });
}

function restartWave(
  sessionId: string,
  wavesFile: string,
  stored: WaveRecord,
  requested: WaveRestart,
  workspaces: readonly string[],
): number {
  const refusal = waveRestartRefusal(stored, requested, workspaces);
  if (refusal !== undefined) throw new RefusedError("wave start", refusal);
  const restarted = restartedMembersOf(stored, requested.members);
  for (const member of restarted) {
    const recorded = stored.slices.find(({ slice }) => slice === member.slice)!;
    const added = member.files.filter((file) => !recorded.files.includes(file));
    if (member.place !== recorded.place && !appendMemberPlacement(wavesFile, { wave: stored.wave, change: stored.change, slice: member.slice, place: member.place, session: sessionId })) {
      throw new RefusedError("wave start", "the member placement could not be written");
    }
    if (added.length > 0 && !appendPlannedFilesWidening(wavesFile, { wave: stored.wave, change: stored.change, slice: member.slice, files: added, session: sessionId })) {
      throw new RefusedError("wave start", "the widened planned files could not be written");
    }
  }
  return 0;
}

function runWaveFiles(sessionId: string, wave: string, remaining: readonly string[]): number {
  const [slice, ...listed] = remaining;
  if (slice === undefined || listed.length === 0 || listed.includes("")) throw new UsageError();
  const files = listed.map((file) => path.posix.normalize(file));
  const stateFile = store.stateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    const wavesFile = store.wavesFileFor(stateFile);
    const started = newestWaveNamed(readWaveLog(wavesFile), wave);
    if (started === undefined) throw new RefusedError("wave files", `no ${wave} was started`);
    const refusal = plannedFilesWideningRefusal(started, slice, files, workspacesDeclaredIn(checkoutRootOf(process.cwd()) ?? process.cwd()));
    if (refusal !== undefined) throw new RefusedError("wave files", refusal);
    if (!appendPlannedFilesWidening(wavesFile, { wave, change: started.change, slice, files, session: sessionId })) {
      throw new RefusedError("wave files", "the widened planned files could not be written");
    }
    return 0;
  });
}

type WaveStartArguments = Readonly<{
  generated: readonly string[];
  pairs: readonly string[];
  change: string | null;
  narrowed: NarrowingCause | null;
}>;

function waveStartArgumentsOf(rest: readonly string[]): WaveStartArguments {
  const generated: string[] = [];
  const pairs: string[] = [];
  let change: string | null = null;
  let narrowed: NarrowingCause | null = null;
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index]!;
    if (!argument.startsWith("--")) {
      pairs.push(argument);
      continue;
    }
    const value = rest[index + 1];
    if (value === undefined) throw new UsageError();
    if (argument === "--generated") generated.push(value);
    else if (argument === "--change" && change === null) change = value;
    else if (argument === "--narrowed" && narrowed === null) narrowed = narrowingCauseOf(value);
    else throw new UsageError();
    index += 1;
  }
  return { generated, pairs, change, narrowed };
}

function narrowingCauseOf(value: string): NarrowingCause {
  const cause = NARROWING_CAUSES.find((candidate) => candidate === value);
  if (cause === undefined) throw new RefusedError("wave start", `${value} is not a narrowing cause: ${NARROWING_CAUSES.join(", ")}`);
  return cause;
}

const WAVE_MEMBER_SHAPE = "<slice>=<low|high>[@<main|worktree>[:<file>,...]]";

function waveStartOf(
  wave: string,
  { generated, pairs, change }: WaveStartArguments,
  knobs: ProfileKnobs,
  workspaces: readonly string[],
): Readonly<{ members: readonly WaveSlice[] }> | Readonly<{ refusal: string }> {
  if (!store.isNameToken(wave)) return { refusal: `${wave} is not a wave name` };
  if (change !== null && !store.isNameToken(change)) return { refusal: `${change} is not a change name` };
  if (pairs.length === 0) return { refusal: `a wave lists at least one ${WAVE_MEMBER_SHAPE}` };
  const parsed = pairs.map(waveMemberOf);
  const malformed = pairs[parsed.indexOf(undefined)];
  if (malformed !== undefined) return { refusal: `${malformed} is not ${WAVE_MEMBER_SHAPE}` };
  const members = parsed.flatMap((member) => member ?? []);
  const repeated = members.find(({ slice }, index) => members.findIndex((other) => other.slice === slice) !== index);
  if (repeated !== undefined) return { refusal: `slice ${repeated.slice} is listed twice` };
  const refusal = waveWidthRefusal(members.length, knobs) ?? mainMemberFilesRefusal(members) ?? placementRefusal(members, generated, workspaces);
  return refusal === undefined ? { members } : { refusal };
}

function waveMemberOf(pair: string): WaveSlice | undefined {
  const [riskPair = "", placement] = pair.split(/@(.*)/s);
  const eq = riskPair.lastIndexOf("=");
  const slice = riskPair.slice(0, eq);
  const risk = SLICE_RISKS.find((value) => value === riskPair.slice(eq + 1));
  if (eq < 1 || risk === undefined || !isSliceId(slice)) return undefined;
  if (placement === undefined) return { slice, risk, place: "main", files: [] };
  const placed = memberPlacementOf(placement);
  return placed === undefined ? undefined : { slice, risk, ...placed };
}

function memberPlacementOf(placement: string): Pick<WaveSlice, "place" | "files"> | undefined {
  const [word, fileList] = placement.split(/:(.*)/s);
  const place = MEMBER_PLACES.find((value) => value === word);
  if (place === undefined) return undefined;
  if (fileList === undefined) return { place, files: [] };
  const files = fileList.split(",");
  return files.includes("") ? undefined : { place, files: files.map((file) => path.posix.normalize(file)) };
}

function runLaunchToken(sessionId: string, remaining: readonly string[]): number {
  const [wave, token, ...slices] = remaining;
  if (wave === undefined || token === undefined) throw new UsageError();
  if (!isSliceId(token)) throw new RefusedError("launch-token", `${token} is not a token name`);
  const stateFile = store.stateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    const wavesFile = store.wavesFileFor(stateFile);
    const log = readWaveLog(wavesFile);
    const armed = newestWaveNamed(log, wave);
    if (armed === undefined) throw new RefusedError("launch-token", `no ${wave} was started`);
    const refusal = launchTokenRefusal(log, armed, token, slices);
    if (refusal !== undefined) throw new RefusedError("launch-token", refusal);
    if (!appendLaunchToken(wavesFile, { wave, token, slices, session: sessionId })) {
      throw new RefusedError("launch-token", "the token could not be written");
    }
    return 0;
  });
}

function runGate(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length !== 3) throw new UsageError();
  const [wave, word, check] = remaining as [string, string, string];
  const verdict = GATE_VERDICTS.find((value) => value === word);
  if (verdict === undefined) throw new RefusedError("gate", `${word} is not pass or fail`);
  if (verdict === "pass" && check !== NO_FAILING_CHECK) {
    throw new RefusedError("gate", `a passing gate names no failing check, only ${NO_FAILING_CHECK}`);
  }
  if (verdict === "fail" && (check === NO_FAILING_CHECK || check === "")) {
    throw new RefusedError("gate", "a failing gate names the check that failed");
  }
  const failingCheck = verdict === "fail" ? check : null;
  const stateFile = store.stateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    const wavesFile = store.wavesFileFor(stateFile);
    if (newestWaveNamed(readWaveLog(wavesFile), wave) === undefined) throw new RefusedError("gate", `no ${wave} was started`);
    const written = appendJsonLine(wavesFile, sessionId, () => ({
      kind: "gate",
      wave,
      verdict,
      check: failingCheck,
      session: sessionId,
      time: store.isoTimestamp(),
    }));
    if (!written) {
      throw new RefusedError("gate", "the gate verdict could not be written");
    }
    if (failingCheck !== null) store.logEvent({ event: INTEGRATION_RED, session: sessionId, command: failingCheck });
    return 0;
  });
}

const NO_FAILING_CHECK = "none";

function runApplierLaunch(session: string | null, remaining: readonly string[]): number {
  const { positional, files } = launchArgumentsOf(remaining);
  const [slice, model, effort, risk, route = DEFAULT_LAUNCH_ROUTE, child, ...rest] = positional;
  if (rest.length > 0 || slice === undefined || model === undefined || effort === undefined || risk === undefined) {
    throw new UsageError();
  }
  const knownEffort = LAUNCH_EFFORTS.find((value) => value === effort);
  const knownRisk = LAUNCH_RISKS.find((value) => value === risk);
  const launchPath = launchPathOf(route, child);
  if (!isSliceId(slice) || !store.isModelToken(model) || knownEffort === undefined || knownRisk === undefined || launchPath === undefined) {
    throw new UsageError();
  }
  const stateFile = store.stateFileFor(process.cwd());
  const refusal = launchKnobRefusal({ slice, risk: knownRisk, ...launchPath }, readProfileKnobs(stateFile));
  if (refusal !== undefined) throw new RefusedError("applier-launch", refusal);
  const log = readLaunchLog(launchesFileFor(stateFile));
  const entries = readVerdicts(verdictsFileFor(stateFile)).entries;
  const wave = newestWave(readWaveLog(store.wavesFileFor(stateFile)));
  const sinceWave = wave === undefined ? Number.NEGATIVE_INFINITY : Date.parse(wave.time);
  const routeRefusal =
    launchPath.route === "piece" ? pieceLaunchRefusal(entries, slice, sinceWave) : fixLaunchRefusal(log, entries, slice);
  if (routeRefusal !== undefined) throw new RefusedError("applier-launch", routeRefusal);
  const change = store.recordedStateValue(store.readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  const launch = { slice, model, effort: knownEffort, risk: knownRisk, files, change, session, ...launchPath };
  if (wave !== undefined) {
    const warnings = fileOverlapWarnings(overlapCandidates(log, sinceWave), wave, files);
    process.stderr.write(warnings.map((warning) => `oso-state: applier-launch ${slice}: ${warning}\n`).join(""));
  }
  if (!appendLaunch(launchesFileFor(stateFile), launch)) {
    throw new RefusedError("applier-launch", "the launch could not be written");
  }
  return 0;
}

function launchArgumentsOf(remaining: readonly string[]): Readonly<{ positional: readonly string[]; files: readonly string[] }> {
  const flagAt = remaining.indexOf("--files");
  if (flagAt === -1) return { positional: remaining, files: [] };
  const files = remaining.slice(flagAt + 1);
  if (files.length === 0 || files.some((file) => file.startsWith("--") || file === "")) throw new UsageError();
  return { positional: remaining.slice(0, flagAt), files };
}

function runApplierDone(session: string | null, remaining: readonly string[]): number {
  const [slice, child, outcome, ...rest] = remaining;
  if (rest.length > 0 || slice === undefined || child === undefined || !isSliceId(slice) || !isChildId(child)) {
    throw new UsageError();
  }
  const knownOutcome = APPLIER_OUTCOMES.find((value) => value === outcome);
  if (knownOutcome === undefined) throw new UsageError();
  const stateFile = store.stateFileFor(process.cwd());
  const change = store.recordedStateValue(store.readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  const done = { slice, child, outcome: knownOutcome, change, session };
  if (!appendApplierDone(launchesFileFor(stateFile), done)) {
    throw new RefusedError("applier-done", "the report outcome could not be written");
  }
  escalateOnBlockedStreak(stateFile, slice, change, session);
  return 0;
}

function runStrongLaunch(sessionId: string, remaining: readonly string[]): number {
  const [model, reason, ...rest] = remaining;
  if (rest.length > 0 || model === undefined || reason === undefined || reason.trim() === "" || !store.isModelToken(model)) {
    throw new UsageError();
  }
  if (strongClassOfReason(model) === undefined) {
    throw new RefusedError("strong-launch", `${model} is neither an opus- or fable-class model nor fork, so a launch on it needs no reason`);
  }
  const stateFile = store.stateFileFor(process.cwd());
  if (!recordStrongLaunchReason(strongLaunchesFileFor(stateFile), { session: sessionId, model, reason })) {
    throw new RefusedError("strong-launch", "the reason could not be written");
  }
  return 0;
}

function escalateOnBlockedStreak(stateFile: string, slice: string, change: string | null, session: string | null): void {
  const entries = readVerdicts(verdictsFileFor(stateFile)).entries;
  const streak = hasBlockedStreak(readLaunchLog(launchesFileFor(stateFile)), newestArmTimeOf(entries, slice), slice);
  if (!streak || isEscalatedSinceArming(entries, slice)) return;
  if (!appendMarker(verdictsFileFor(stateFile), { kind: "escalated", slice, session: session ?? "", change })) {
    throw new RefusedError("applier-done", "the escalation could not be written");
  }
  process.stdout.write(`oso-state: slice ${slice} escalated after ${BLOCKED_STREAK_TO_ESCALATE} consecutive blocked reports\n`);
}

function runReport(remaining: readonly string[]): number {
  const [flag, ...rest] = remaining;
  if (rest.length > 0 || (flag !== undefined && flag !== "--json")) throw new UsageError();
  const stateFile = store.stateFileFor(process.cwd());
  const log = readLaunchLog(launchesFileFor(stateFile));
  const wave = newestWave(readWaveLog(store.wavesFileFor(stateFile))) ?? null;
  const launchesRead = {
    log,
    wave,
    integrationVerifierTier: wave === null ? null : integrationVerifierTierOfWave(process.cwd(), wave, log),
  };
  const metrics = verdictMetrics(
    readVerdicts(verdictsFileFor(stateFile)),
    readGreens(),
    activeSliceIn(stateFile),
    launchesRead,
    readUsage(usageFileFor(stateFile)),
  );
  const thin = thinFindingsOf(stateFile, approvedPlanDigestOf(process.cwd()));
  const anyThin = thin.verify_exceptions.length > 0 || thin.out_of_plan.length > 0;
  if (flag === "--json") process.stdout.write(`${JSON.stringify(anyThin ? { ...metrics, thin } : metrics)}\n`);
  else process.stdout.write(renderReportTable(metrics) + renderThinFindings(thin));
  return 0;
}

function approvedPlanDigestOf(cwd: string): string | undefined {
  try {
    const held = plan.heldPlanOf(cwd);
    return held.kind !== "none" && held.approval === "approved" ? held.digest : undefined;
  } catch {
    return undefined;
  }
}

function activeSliceIn(stateFile: string): string | null {
  const slice = store.readValue(stateFile, "active_slice");
  return slice === undefined || slice === "" || slice === "none" ? null : slice;
}

function readGreens(): GreensRead {
  const eventsLog = store.eventsLogFile();
  const read = store.readStateFile(eventsLog);
  if (read.kind === "absent") return { kind: "omitted", reason: `no events log at ${eventsLog}` };
  if (read.kind === "unreadable") return { kind: "omitted", reason: `cannot read ${eventsLog}: ${read.cause}` };
  return { kind: "read", greens: unreceiptedGreensIn(read.content), integrationReds: integrationRedsIn(read.content) };
}

function runWatch(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length > 0) throw new UsageError();
  const end = watchInFlight(store.stateFileFor(process.cwd()), sessionId);
  process.stdout.write(end.lines.map((line) => `${line}\n`).join(""));
  return end.exitCode;
}

function runGet(remaining: readonly string[]): number {
  if (remaining.length !== 1) throw new UsageError();
  const key = remaining[0] as string;
  const stateFile = store.stateFileFor(process.cwd());
  const value = store.readValue(stateFile, key);
  if (value !== undefined) process.stdout.write(`${value}\n`);
  return 0;
}

function runShow(): number {
  const stateFile = store.stateFileFor(process.cwd());
  const read = store.readStateFile(stateFile);
  if (read.kind === "absent") {
    process.stdout.write(`no state at ${stateFile}\n`);
    return 0;
  }
  if (read.kind === "unreadable") throw new store.StateFileUnreadableError(stateFile, read.cause);
  process.stdout.write(read.content);
  return 0;
}

function runClear(sessionId: string): number {
  const stateFile = store.stateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    store.clearStateFile(stateFile);
    store.clearLiveAutoMarker(stateFile);
    store.logEvent({ event: "clear", session: sessionId });
    return 0;
  });
}

function runResume(sessionId: string): number {
  const stateFile = store.stateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    liveRunContent(stateFile, "resume", "take over");
    store.writeStatePairs(stateFile, [], sessionId);
    store.logEvent({ event: "resume", session: sessionId });
    return 0;
  });
}

function liveRunContent(stateFile: string, verb: string, purpose: string): string {
  const read = store.readStateFile(stateFile);
  if (read.kind === "unreadable") throw new store.StateFileUnreadableError(stateFile, read.cause);
  if (read.kind === "absent" || !store.isLiveAuto(read.content)) {
    throw new RefusedError(verb, `this repository holds no live unattended run to ${purpose}`);
  }
  return read.content;
}

function runClose(sessionId: string): number {
  const stateFile = store.stateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    const read = store.readStateFile(stateFile);
    if (read.kind === "absent") return 0;
    if (read.kind === "unreadable") throw new store.StateFileUnreadableError(stateFile, read.cause);
    const owner = store.foreignOwner(read.content, sessionId);
    if (owner !== undefined) throw new RefusedError("close", `the state is owned by session ${owner}, not ${sessionId}`);
    store.removeStateKeys(stateFile, read.content, knownKeys.KEYS_CLOSE_REMOVES);
    store.logEvent({ event: "close", session: sessionId });
    return 0;
  });
}

function runCloseSlice(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length !== 1) throw new UsageError();
  const sliceId = remaining[0] as string;
  const stateFile = store.stateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    const activeSlice = store.readValue(stateFile, "active_slice") ?? "none";
    if (activeSlice !== sliceId) {
      throw new RefusedError(`close-slice ${sliceId}`, `active_slice is ${activeSlice}, not ${sliceId}`);
    }
    store.refuseGateWritesByAForeignSession(stateFile, sessionId);
    const thin = store.readValue(stateFile, "mode") === "plan" && store.readValue(stateFile, "execution") === "thin";
    if (thin && receiptGovernsSlice(process.cwd(), sliceId)) refuseClosingAnUncommittedThinSlice(stateFile, sessionId, sliceId);
    const patch = transitions.closeSlice();
    const receipt = receiptOfGreen(stateFile, `close-slice ${sliceId}`, { slice: sliceId, openWindow: undefined }, new Map(Object.entries(patch)));
    store.writeStatePairs(
      stateFile,
      Object.entries(patch).map(([key, value]) => `${key}=${value}`),
      sessionId,
    );
    store.logEvent({ event: "close-slice", session: sessionId, command: sliceId });
    if (!thin) logUnreceiptedGreen(sessionId, receipt);
    return 0;
  });
}

function refuseClosingAnUncommittedThinSlice(stateFile: string, sessionId: string, sliceId: string): void {
  const refusal = thinCommitRefusal(process.cwd(), { stateFile, session: sessionId, slice: sliceId, tree: committedTreeOf(process.cwd()) });
  if (refusal !== undefined) throw new RefusedError(`close-slice ${sliceId}`, `a thin slice closes once its receipted files are committed: ${refusal}`);
}

function runDenyPattern(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length !== 2 || remaining[0] !== "add") throw new UsageError();
  const pattern = remaining[1] as string;
  if (ereReads(pattern, "") === "untranslatable") {
    throw new RefusedError("deny-pattern add", `this pattern is past what the production boundary can read: ${pattern}`);
  }
  const stateFile = store.stateFileFor(process.cwd());
  const patternsFile = store.denyPatternsFileFor(stateFile);
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    const read = store.readStateFile(patternsFile);
    if (read.kind === "unreadable") throw new store.StateFileUnreadableError(patternsFile, read.cause);
    const existing = read.kind === "ok" ? read.content.split("\n").filter((line) => line !== "") : [];
    if (existing.includes(pattern)) {
      process.stdout.write(`oso-state: deny-pattern already present in ${patternsFile}\n`);
      return 0;
    }
    const content = [...existing, pattern].map((line) => `${line}\n`).join("");
    store.writeFileAtomically(path.dirname(patternsFile), patternsFile, content, ".patterns.");
    store.logEvent({ event: "deny-pattern-add", session: sessionId, command: pattern });
    process.stdout.write(`oso-state: wrote ${patternsFile}\n`);
    return 0;
  });
}

function runEvent(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length < 1 || remaining.length > 2) throw new UsageError();
  const type = remaining[0] as string;
  const detail = remaining[1] ?? "";
  store.logEvent({ event: type, session: sessionId, command: detail });
  return 0;
}

function runJournal(remaining: readonly string[]): number {
  if (remaining.length !== 1) throw new UsageError();
  const text = remaining[0] as string;
  if (text === "") throw new UsageError();
  const journalFile = store.journalFileFor(process.cwd());
  if (store.readStateFile(store.stateFileFor(process.cwd())).kind === "absent") {
    store.logEvent({ event: "journal-state-missing", session: "", command: journalFile });
  }
  if (text === "--path") {
    process.stdout.write(`${journalFile}\n`);
    return 0;
  }
  store.appendJournal(journalFile, text);
  return 0;
}

function runEnvReport(sessionId: string, remaining: readonly string[]): number {
  const park = remaining.includes("--park");
  const texts = remaining.filter((argument) => argument !== "--park");
  const [text, ...extra] = texts;
  if (text === undefined || text === "" || extra.length > 0 || remaining.length - texts.length > 1) throw new UsageError();
  const stateFile = store.stateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    if (park) parkLiveRun(stateFile, sessionId);
    store.appendJournal(store.journalFileFor(process.cwd()), `env-report: ${text}`);
    store.logEvent({ event: "env-report", session: sessionId, command: text });
    return 0;
  });
}

function parkLiveRun(stateFile: string, sessionId: string): void {
  const owner = store.foreignOwner(liveRunContent(stateFile, "env-report", "park"), sessionId);
  const pairs = ["auto=parked"];
  const content = store.writeStatePairs(stateFile, pairs, owner ?? sessionId);
  store.syncLiveAutoMarker(stateFile, content);
  store.logSet(sessionId, pairs);
}

function runCapturePlan(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length !== 1) throw new UsageError();
  const digest = remaining[0] as string;
  return plan.runCapturePlan(process.cwd(), sessionId, digest, readStdin());
}

function runApprovePlan(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length !== 1) throw new UsageError();
  const digest = remaining[0] as string;
  return plan.runApprovePlan(process.cwd(), sessionId, digest);
}

function runCancelPlan(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length !== 1) throw new UsageError();
  const digest = remaining[0] as string;
  return plan.runCancelPlan(process.cwd(), sessionId, digest);
}

function runAmendPlan(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length !== 1) throw new UsageError();
  const sliceId = remaining[0] as string;
  return plan.runAmendPlan(process.cwd(), sessionId, sliceId, readStdin());
}

function readStdin(): string {
  return readFileSync(0, "utf8");
}

function sanitizeSession(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9-]/g, "");
}
