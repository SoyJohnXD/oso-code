import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { readProfileKnobs } from "../install/profile.ts";
import { abstractionScanReport } from "../scan/abstraction-scan.ts";
import { ScanFailure } from "../scan/changed-lines.ts";
import { commentScanReport } from "../scan/comment-scan.ts";
import { ereReads } from "../shell/ere.ts";
import {
  APPLIER_OUTCOMES,
  appendApplierDone,
  appendLaunch,
  BLOCKED_STREAK_TO_ESCALATE,
  fixLaunchRefusal,
  hasBlockedStreak,
  isChildId,
  isEscalatedSinceArming,
  isSliceId,
  DEFAULT_LAUNCH_ROUTE,
  LAUNCH_EFFORTS,
  LAUNCH_RISKS,
  launchesFileFor,
  launchKnobRefusal,
  launchPathOf,
  launchWindowStartOf,
  newestArmTimeOf,
  readLaunchLog,
} from "../verdict/launch.ts";
import { acceptHeldChanges, changedPathsVsHead, holdIfChangedSinceCheckpoint } from "../verdict/checkpoint.ts";
import { announceIfDetached, followVerify, liveVerifyRefusal } from "../verdict/followed-verify.ts";
import { renderVerifyStatus, startNoticeOf, verifyStatusOf } from "../verdict/verify-status.ts";
import { committedTreeOf, preCommitHookRefusal, receiptGovernsSlice, stagedTreeOf, thinCommitRefusal, verifySlice } from "../verdict/green-receipt.ts";
import { closingEvidenceOf, renderClosingEvidence } from "../verdict/full-bar-report.ts";
import { readinessOf } from "../verdict/readiness.ts";
import { renderThinFindings, thinFindingsOf } from "../verdict/scope.ts";
import { appendMarker, newlyArmedSliceOf, switchedSliceOf, readVerdicts, SLICE_MARKS, verdictsFileFor } from "../verdict/record.ts";
import { readUsage, usageFileFor } from "../verdict/usage.ts";
import { recordStrongLaunchReason, strongClassOfReason, strongLaunchesFileFor } from "../verdict/strong-launch.ts";
import { renderReportTable, verdictMetrics } from "../verdict/report.ts";
import { recordLeft, recordReview, recordSettled, renderReviewReports, renderReviewStanding, reviewStandingOf } from "../verdict/review.ts";
import * as knownKeys from "./known-keys.ts";
import * as plan from "./plan.ts";
import { checkPlanReport, planDeltaReport, runCancelDelta } from "./plan-delta.ts";
import { decidedReportOf, renderDecidedReport } from "./decided-report.ts";
import { adoptState, recordTakeover } from "./adopt.ts";
import { closedSlicesOf, closedValueWith, headCommitOf, isAncestorOfHead, startedSlicesOf, startedValueWith, startedValueWithout } from "./slice-ledger.ts";
import * as store from "./store.ts";
import * as transitions from "./transitions.ts";
import { watchInFlight } from "./watch.ts";

const USAGE = `usage: oso-state --session <id> set key=value [key=value ...]
       oso-state --session <id> get key
       oso-state --session <id> show
       oso-state --session <id> clear [--force]
       oso-state --session <id> resume [--owner-gone]
       oso-state --session <id> close
       oso-state --session <id> close-slice <n>
       oso-state --session <id> reopen-slice <n>
       oso-state --session <id> accept-changes
       oso-state --session <id> adopt [--from <session>] [--owner-gone]
       oso-state --session <id> check-plan <file>
       oso-state --session <id> plan-delta <file>
       oso-state --session <id> cancel-delta
       oso-state --session <id> event <type> [detail]
       oso-state --session <id> capture-plan <sha256> [--root <planning repository>]
       oso-state --session <id> approve-plan <sha256>
       oso-state --session <id> cancel-plan <sha256>
       oso-state --session <id> amend-plan <slice-id>
       oso-state --session <id> child-plan <sha256> [--from <planning repository>]
       oso-state --session <id> restore-plan <sha256> [--root <planning repository>]
       oso-state --session <id> deny-pattern add <pattern>
       oso-state --session <id> watch
       oso-state --session <id> mark <diagnosed|escalated|empty-result>
       oso-state --session <id> verify [--follow]
       oso-state --session <id> ready
       oso-state --session <id> review record
       oso-state --session <id> review left <finding and why it stays open>
       oso-state --session <id> review settled <the same text>
       oso-state --session <id> env-report [--park] <text>
       oso-state --session <id> strong-launch <model> <reason>
       oso-state --session <id> --repo <path> <any verb above>
       oso-state journal <text>
       oso-state journal --path
       oso-state scan comments <ref>
       oso-state scan abstractions <ref>
       oso-state [--session <id>] applier-launch <slice> <model> <effort> <risk> [inline|fresh|continued] [child]
       oso-state [--session <id>] applier-done <slice> <child> <done|blocked|empty>
       oso-state report [--json|--reviews]

verify runs the armed slice's approved Verify commands (the backticked commands
before failing-check: in the approved plan) under thin execution
(mode=plan execution=thin), each with its own exit status, and records a green
receipt bound to the plan digest and the exact files; any later change makes
the commit refuse until verify runs again. A Verify-exception slice is
receipted without commands and stays visible. With active_slice=close it runs
the plan's "Full bar:" line for this repository instead, and the closing commit
needs that receipt; a plan with no such line closes on verify_green.
verify says before each command which one starts and how long it took the last
time it passed here, and records how long each one takes.
--follow runs the same verify apart from this process and waits for it: when the
wait is cut, the run goes on, and the same command waits for it again instead of
starting another. It starts nothing when the slice is already green on the same
files. A second verify is refused while one runs in the same worktree.

review record stores the final reviewer's report, read whole from stdin, with
the files it reviewed; a report without its Debt Sweep and Conformance verdicts
is refused by name, a blocked one is stored and never counted as a round. review
left notes one finding that stays open, and why; it is shown until review settled
names it with the same text. All need an approved plan, and none ever blocks a
commit or a close.

check-plan reads a plan document before the operator approves it and writes
nothing: it refuses what publishing would refuse, and prints how many decided
rows (the table headed | Id | Decided | Destination |) go to each destination.
A row without a destination, sent to a slice the plan lacks, repeated, skipped
in the numbering or dropped since the plan held here is refused by name.
So is a "Full bar:" line that is empty, repeated for a repository or not all
backticked commands; a repository the plan changes without one gets a notice.
A "Close-only:" line names the full bar's commands that test the whole system,
or none with its reason; a plan with a full bar and no such line is refused, and
so is a low-risk slice that runs one of them before the last slice of its
repository. A plan approved without the line is still amended without it.

--repo runs the verb in the git repository <path> names, as if started there.
A folder that is no git repository is never armed: there, set of mode,
active_slice, verify_green, execution or auto, capture-plan, approve-plan,
amend-plan, child-plan, restore-plan, verify and close-slice are refused; run
them for each repository with --repo <path>.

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
(low, medium, high, xhigh, max or default) and its risk (low, high or none). Its
route is inline when the orchestrator writes the slice itself, fresh (the
default) for a new child, and continued for a child resumed by its id, which a
continued launch must name. applier-done records the outcome of a child's
report once it was read. Both record the session --session names, or none
without it. Any other argument list is refused with this usage. applier-launch
is also refused when it breaks the model profile's knobs.

strong-launch records the reason one main-thread launch under an armed flow
runs on an opus- or fable-class model, or as a fork when <model> is fork; the
next such launch of the session nothing else justifies uses it up. It is
refused for any other model.

report reads this repository's slice records and prints the armed slice, the
escalated slices, launches by route, tokens by model and by role, the
inline-written share and the launches since the armed slice's arming that no
applier-done answers; --json prints the same fields as one JSON object. A plan
with decided rows adds each row, its destination and whether every slice it goes
to is closed, read in that slice's own repository. An approved plan adds whether
its full bar passed on the current files, and each command that failed and then
passed on the same files; then the final review: what was left open, each round
with its verdicts and its important and minor findings, and the files changed
after the last one, or not recorded when nobody stored a report. --reviews
prints the stored reports whole. It also names the newest verify: the command it
is running, its place, the time so far and the last time; that it was cut short;
or how long each command took and on which files.

mark records a diagnosis, an escalation or an empty applier result against the
armed slice, and is refused when no slice is armed.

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
  return argv[verbIndexOf(argv)] ?? "";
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
  if (
    error instanceof store.GatesOwnedElsewhereError ||
    error instanceof store.FolderNeverArmedError ||
    error instanceof store.StateClaimedByAnotherWorktreeError ||
    error instanceof store.ParkedPlanOfAnotherSessionError
  ) {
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
  const verbAt = verbIndexOf(argv);
  if (argv[2] === REPO_FLAG) enterRepository(argv[3], argv[verbAt]);
  const action = argv[verbAt] ?? "";
  const remaining = argv.slice(verbAt + 1);

  switch (action) {
    case "set":
      return runSet(sessionId, remaining);
    case "get":
      return runGet(remaining);
    case "show":
      return runShow();
    case "clear":
      return runClear(sessionId, remaining);
    case "resume":
      return runResume(sessionId, remaining);
    case "close":
      return runClose(sessionId);
    case "close-slice":
      return runCloseSlice(sessionId, remaining);
    case "reopen-slice":
      return runReopenSlice(sessionId, remaining);
    case "accept-changes":
      return runAcceptChanges(sessionId, remaining);
    case "adopt":
      return runAdopt(sessionId, remaining);
    case "check-plan":
      return runCheckPlan(remaining);
    case "plan-delta":
      return runPlanDelta(sessionId, remaining);
    case "cancel-delta":
      return runCancelDeltaVerb(sessionId, remaining);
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
    case "child-plan":
      return runChildPlan(sessionId, remaining);
    case "restore-plan": {
      const [digest, root] = digestWithOptional(remaining, "--root");
      return plan.runRestorePlan(process.cwd(), sessionId, digest, root);
    }
    case "deny-pattern":
      return runDenyPattern(sessionId, remaining);
    case "watch":
      return runWatch(sessionId, remaining);
    case "mark":
      return runMark(sessionId, remaining);
    case "verify":
      return runVerify(sessionId, remaining);
    case "review":
      return runReview(sessionId, remaining);
    case "ready":
      return runReady(remaining);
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

const REPO_FLAG = "--repo";

function verbIndexOf(argv: readonly string[]): number {
  return argv[2] === REPO_FLAG ? 4 : 2;
}

function enterRepository(named: string | undefined, verb: string | undefined): void {
  if (named === undefined || named === "") throw new UsageError();
  const repository = path.resolve(named);
  if (!store.isInsideGitRepository(repository)) throw new RefusedError(verb ?? REPO_FLAG, `${REPO_FLAG} ${named} is no git repository`);
  process.chdir(repository);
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
  if (knownKeys.pairsArm(pairs)) store.refuseArmingOutsideARepository(process.cwd());
  const stateFile = store.stateFileFor(process.cwd());
  if (knownKeys.pairsArm(pairs)) {
    store.refuseAStateClaimedByAnotherWorktree(stateFile, process.cwd());
    store.refuseAParkedPlanOfAnotherSession(stateFile, sessionId);
  }
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    const owner = store.foreignGateOwner(stateFile, sessionId);
    if (owner !== undefined && knownKeys.pairsTouchAGateKey(pairs)) throw new store.GatesOwnedElsewhereError(owner);
    store.refuseADisplacedSession(stateFile, sessionId);
    const written = new Map(pairs.map(store.splitPair));
    refuseAutoWithoutAChange(stateFile, written);
    const preWriteSlice = store.readValue(stateFile, "active_slice") ?? "none";
    const armed = newlyArmedSliceOf(preWriteSlice, written);
    const switched = switchedSliceOf(preWriteSlice, written);
    const tracking = switched === undefined ? [] : trackedArmingOf(stateFile, written, switched);
    const content = store.writeStatePairs(stateFile, [...pairs, ...runRepositoryPairOf(written), ...tracking], owner ?? sessionId);
    store.syncLiveAutoMarker(stateFile, content);
    store.logSet(sessionId, pairs);
    markArming(stateFile, sessionId, armed, content);
    process.stdout.write(content);
    return 0;
  });
}

function thinExecutionOf(stateFile: string, written: ReadonlyMap<string, string>): boolean {
  return (written.get("execution") ?? store.readValue(stateFile, "execution")) === "thin";
}

function trackedArmingOf(stateFile: string, written: ReadonlyMap<string, string>, slice: string): readonly string[] {
  if (slice === knownKeys.CLOSING_SLICE || !thinExecutionOf(stateFile, written)) return [];
  const closed = closedSlicesOf(stateFile);
  if (closed.some((entry) => plan.namesTheSameSlice(entry.slice, slice))) {
    throw new RefusedError("set", `slice ${slice} is closed; a closed slice is never armed again`);
  }
  const lost = closed.find((entry) => entry.sha !== "" && !isAncestorOfHead(process.cwd(), entry.sha));
  if (lost !== undefined) {
    throw new RefusedError("set", `slice ${lost.slice} was closed at ${lost.sha}, which is no longer in this branch; explain the difference before arming another slice`);
  }
  return [`started_slices=${startedValueWith(stateFile, slice)}`];
}

function runRepositoryPairOf(written: ReadonlyMap<string, string>): readonly string[] {
  if (written.get("auto") !== "running" || written.has("repo_path")) return [];
  const repository = store.gitTopLevelOf(process.cwd());
  return repository === undefined ? [] : [`repo_path=${repository}`];
}

function refuseAutoWithoutAChange(stateFile: string, written: ReadonlyMap<string, string>): void {
  if (written.get("auto") !== "running") return;
  const change = written.get("auto_change") ?? store.readValue(stateFile, "auto_change") ?? "";
  if (change === "") {
    throw new RefusedError("set", "auto=running needs auto_change, set already or in the same call (auto_change=<change-slug>)");
  }
}

function markArming(stateFile: string, sessionId: string, slice: string | undefined, content: string): void {
  if (slice === undefined) return;
  const change = store.recordedStateValue(content, "auto_change");
  appendMarker(verdictsFileFor(stateFile), { kind: "arm", slice, session: sessionId, change });
}

function runMark(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length !== 1) throw new UsageError();
  const word = remaining[0] as string;
  const mark = SLICE_MARKS.find((value) => value === word);
  if (mark === undefined) throw new RefusedError("mark", `${word} is not one of ${SLICE_MARKS.join(", ")}`);
  const stateFile = store.stateFileFor(process.cwd());
  const slice = activeSliceIn(stateFile);
  if (slice === null) throw new RefusedError(`mark ${mark}`, "no slice is armed");
  const change = store.recordedStateValue(store.readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  appendMarker(verdictsFileFor(stateFile), { kind: mark, slice, session: sessionId, change });
  return 0;
}

function runVerify(sessionId: string, remaining: readonly string[]): number {
  const [flag, ...rest] = remaining;
  if (rest.length > 0 || (flag !== undefined && flag !== "--follow")) throw new UsageError();
  const stateFile = store.armableStateFileFor(process.cwd());
  if (store.readValue(stateFile, "mode") !== "plan" || store.readValue(stateFile, "execution") !== "thin") {
    throw new RefusedError("verify", "verify receipts a slice of plan mode's thin execution; set mode=plan execution=thin first");
  }
  store.refuseGateWritesByAForeignSession(stateFile, sessionId);
  const slice = activeSliceIn(stateFile);
  if (slice === null) throw new RefusedError("verify", "no slice is armed");
  const held = store.resumeHoldRefusal(stateFile);
  if (held !== undefined) throw new RefusedError("verify", held);
  const stagedTree = stagedTreeOf(process.cwd());
  if (stagedTree !== undefined && committedTreeOf(process.cwd()) !== undefined && stagedTree !== committedTreeOf(process.cwd())) {
    throw new RefusedError("verify", "the git index holds staged changes (git add); verify records the working files, so ask the operator to commit or unstage what they staged first");
  }
  const unhooked = preCommitHookRefusal(process.cwd());
  if (unhooked !== undefined) throw new RefusedError("verify", unhooked);
  if (flag === "--follow") {
    const end = followVerify({ cwd: process.cwd(), stateFile, session: sessionId, slice });
    if (end.kind === "refused") throw new RefusedError("verify", end.reason);
    return end.exit;
  }
  const live = liveVerifyRefusal(stateFile);
  if (live !== undefined) throw new RefusedError("verify", live);
  announceIfDetached(slice);
  const outcome = verifySlice({
    cwd: process.cwd(),
    stateFile,
    session: sessionId,
    slice,
    announce: (running) => process.stderr.write(startNoticeOf(stateFile, slice, running)),
  });
  if (outcome.kind === "refused") throw new RefusedError("verify", outcome.reason);
  const report = outcome.kind === "failed" ? outcome.runs : outcome.receipt.commands;
  process.stdout.write(report.map(({ command, exit }) => `oso-state: verify ${slice}: ${command} exited ${exit}\n`).join(""));
  if (outcome.kind === "failed") return 1;
  const exception = outcome.receipt.exception;
  process.stdout.write(exception === null ? `oso-state: verify ${slice}: green receipt recorded for tree ${outcome.receipt.tree}\n` : `oso-state: verify ${slice}: Verify-exception receipted (${exception}) for tree ${outcome.receipt.tree}\n`);
  const changed = changedPathsVsHead(process.cwd());
  if (changed === undefined) process.stdout.write(`oso-state: verify ${slice}: the files changed against HEAD could not be listed; review git status before committing\n`);
  else if (changed.length > 0) process.stdout.write(`oso-state: verify ${slice}: files changed against HEAD, review each before committing and stop at any change you did not make:\n${changed.map((file) => `  ${file}\n`).join("")}`);
  return 0;
}

function runReady(remaining: readonly string[]): number {
  if (remaining.length > 0) throw new UsageError();
  const readiness = readinessOf(process.cwd());
  if (readiness.kind === "refused") {
    process.stderr.write(readiness.reasons.map((reason) => `oso-state: ready refused: ${reason}\n`).join(""));
    return 1;
  }
  process.stdout.write(`oso-state: ready: ${readiness.root} is clean, oso's git hook runs there, base ${readiness.base}\n`);
  return 0;
}

function runApplierLaunch(session: string | null, remaining: readonly string[]): number {
  const [slice, model, effort, risk, route = DEFAULT_LAUNCH_ROUTE, child, ...rest] = remaining;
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
  const refusal = launchKnobRefusal({ slice, risk: knownRisk, ...launchPath }, readProfileKnobs(process.cwd()));
  if (refusal !== undefined) throw new RefusedError("applier-launch", refusal);
  const log = readLaunchLog(launchesFileFor(stateFile));
  const capRefusal = fixLaunchRefusal(log, readVerdicts(verdictsFileFor(stateFile)).entries, slice);
  if (capRefusal !== undefined) throw new RefusedError("applier-launch", capRefusal);
  const change = store.recordedStateValue(store.readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  const launch = { slice, model, effort: knownEffort, risk: knownRisk, change, session, ...launchPath };
  if (!appendLaunch(launchesFileFor(stateFile), launch)) {
    throw new RefusedError("applier-launch", "the launch could not be written");
  }
  return 0;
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
  if (rest.length > 0 || (flag !== undefined && flag !== "--json" && flag !== "--reviews")) throw new UsageError();
  const stateFile = store.stateFileFor(process.cwd());
  const planDigest = approvedPlanDigestOf(process.cwd());
  if (flag === "--reviews") {
    process.stdout.write(renderReviewReports(stateFile, planDigest));
    return 0;
  }
  const verdicts = readVerdicts(verdictsFileFor(stateFile));
  const activeSlice = activeSliceIn(stateFile);
  const launchesRead = { log: readLaunchLog(launchesFileFor(stateFile)), windowStart: launchWindowStartOf(verdicts.entries, activeSlice) };
  const metrics = verdictMetrics(verdicts, activeSlice, launchesRead, readUsage(usageFileFor(stateFile)));
  const thin = thinFindingsOf(stateFile, planDigest);
  const closing = closingEvidenceOf(process.cwd(), stateFile, planDigest);
  const review = planDigest === undefined ? undefined : reviewStandingOf(process.cwd(), stateFile, planDigest);
  const anyThin = thin.verify_exceptions.length > 0 || thin.out_of_plan.length > 0;
  const progress = sliceProgressOf(stateFile);
  const withProgress = progress === undefined ? metrics : { ...metrics, closed_slices: progress.closed, planned_slices: progress.planned };
  const decided = decidedReportOf(process.cwd());
  const verify = verifyStatusOf(stateFile, planDigest);
  const fields = { ...withProgress, ...(verify !== undefined && { verify }), ...(anyThin && { thin }), ...(closing !== undefined && { closing }), ...(review !== undefined && { review }), ...(decided.kind !== "none" && { decided }) };
  if (flag === "--json") process.stdout.write(`${JSON.stringify(fields)}\n`);
  else process.stdout.write(renderSliceProgress(progress) + renderVerifyStatus(verify) + renderReportTable(metrics) + renderThinFindings(thin) + renderClosingEvidence(closing) + renderReviewStanding(review) + renderDecidedReport(decided));
  return 0;
}

function runReview(sessionId: string, remaining: readonly string[]): number {
  const [subject, finding, ...rest] = remaining;
  const recording = subject === "record" && finding === undefined;
  const recordFinding = subject === "left" ? recordLeft : subject === "settled" ? recordSettled : undefined;
  const text = rest.length > 0 ? "" : (finding ?? "").trim().replace(/\s+/gu, " ");
  if (!recording && (recordFinding === undefined || text === "")) throw new UsageError();
  const planDigest = approvedPlanDigestOf(process.cwd());
  if (planDigest === undefined) throw new RefusedError("review", "no approved plan is held here, so there is nothing to store the review against");
  const place = { cwd: process.cwd(), stateFile: store.stateFileFor(process.cwd()), session: sessionId, planDigest };
  if (recordFinding !== undefined) {
    const refusal = recordFinding(place, text);
    if (refusal !== undefined) throw new RefusedError(`review ${subject}`, refusal);
    return 0;
  }
  const recorded = recordReview(place, readStdin());
  if ("refusal" in recorded) throw new RefusedError("review record", recorded.refusal);
  process.stdout.write(`oso-state: review stored; rounds counted for this plan: ${recorded.round}\n`);
  return 0;
}

function sliceProgressOf(stateFile: string): Readonly<{ closed: number; planned: number }> | undefined {
  const closed = closedSlicesOf(stateFile).length;
  if (closed === 0 && startedSlicesOf(stateFile).length === 0) return undefined;
  return { closed, planned: plannedSlicesOf() };
}

function plannedSlicesOf(): number {
  try {
    return plan.plannedSliceCountOf(process.cwd());
  } catch (error) {
    if (error instanceof plan.PlanFailure) return 0;
    throw error;
  }
}

function renderSliceProgress(progress: Readonly<{ closed: number; planned: number }> | undefined): string {
  if (progress === undefined) return "";
  return `closed slices  ${progress.closed} of ${progress.planned === 0 ? "?" : progress.planned}\n`;
}

function approvedPlanDigestOf(cwd: string): string | undefined {
  try {
    const held = plan.heldPlanOf(cwd);
    return held.kind !== "none" && held.approval === "approved" ? held.identity : undefined;
  } catch {
    return undefined;
  }
}

function activeSliceIn(stateFile: string): string | null {
  const slice = store.readValue(stateFile, "active_slice");
  return slice === undefined || slice === "" || slice === "none" ? null : slice;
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

function runClear(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length > 1 || (remaining[0] !== undefined && remaining[0] !== "--force")) throw new UsageError();
  const stateFile = store.stateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    const owner = store.foreignGateOwner(stateFile, sessionId);
    if (owner !== undefined && remaining[0] !== "--force") {
      throw new RefusedError(
        "clear",
        `the state belongs to session ${owner}; \`oso-state --session <id> adopt\` takes its plan over, and clear with --force drops it only after the operator confirms that session no longer runs`,
      );
    }
    store.clearStateFile(stateFile);
    store.clearLiveAutoMarker(stateFile);
    store.logEvent({ event: "clear", session: sessionId });
    return 0;
  });
}

function runResume(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length > 1 || (remaining[0] !== undefined && remaining[0] !== "--owner-gone")) throw new UsageError();
  const ownerGone = remaining[0] === "--owner-gone";
  const stateFile = store.stateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  const taken: string[] = [];
  store.withLock(stateFile, sessionId, () => {
    const content = liveRunContent(stateFile, "resume", "take over");
    const previous = store.stateValue(content, "session");
    if (previous !== sessionId && store.stateValue(content, "owner_ended") !== "true" && !ownerGone) {
      throw new RefusedError(
        "resume",
        `session ${previous} may still be running this unattended run and did not end; if the operator confirms it is gone, resume with --owner-gone`,
      );
    }
    if (previous !== sessionId) {
      for (const sibling of store.stateFilesOfSession(previous).filter((one) => one !== stateFile)) {
        store.withLock(sibling, sessionId, () => {
          const read = store.readStateFile(sibling);
          if (read.kind === "ok" && store.stateValue(read.content, "session") === previous) {
            takeOverState(sibling, read.content, sessionId);
            taken.push(sibling);
          }
        });
      }
    }
    takeOverState(stateFile, content, sessionId);
    taken.push(stateFile);
  });
  for (const file of taken) holdIfChangedSinceCheckpoint(file, sessionId, store.readValue(file, "repo_path") || process.cwd());
  return 0;
}

function takeOverState(stateFile: string, content: string, sessionId: string): void {
  const previous = store.stateValue(content, "session");
  if (previous !== sessionId) recordTakeover(stateFile, content, sessionId, previous);
  else {
    const approval = store.stateValue(content, "plan_approval");
    store.writeStatePairs(stateFile, approval === "approved" || approval === "pending" ? [`plan_approval_session=${sessionId}`] : [], sessionId, ["owner_ended"]);
  }
  store.logEvent({ event: "resume", session: sessionId, command: stateFile });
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
  const stateFile = store.armableStateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    const activeSlice = store.readValue(stateFile, "active_slice") ?? "none";
    if (activeSlice !== sliceId) {
      throw new RefusedError(`close-slice ${sliceId}`, `active_slice is ${activeSlice}, not ${sliceId}`);
    }
    store.refuseGateWritesByAForeignSession(stateFile, sessionId);
    const held = store.resumeHoldRefusal(stateFile);
    if (held !== undefined) throw new RefusedError(`close-slice ${sliceId}`, held);
    const thin = store.readValue(stateFile, "mode") === "plan" && store.readValue(stateFile, "execution") === "thin";
    if (thin && receiptGovernsSlice(process.cwd(), sliceId)) refuseClosingAnUncommittedThinSlice(stateFile, sessionId, sliceId);
    const patch = transitions.closeSlice();
    const head = headCommitOf(process.cwd());
    if (thin && head === "") throw new RefusedError(`close-slice ${sliceId}`, "this repository has no commit to record the slice against");
    const closedRecord = thin ? [`closed_slices=${closedValueWith(stateFile, sliceId, head)}`] : [];
    store.writeStatePairs(
      stateFile,
      [...Object.entries(patch).map(([key, value]) => `${key}=${value}`), ...closedRecord],
      sessionId,
    );
    store.logEvent({ event: "close-slice", session: sessionId, command: sliceId });
    return 0;
  });
}

function runReopenSlice(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length !== 1) throw new UsageError();
  const sliceId = remaining[0] as string;
  const stateFile = store.armableStateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    store.refuseGateWritesByAForeignSession(stateFile, sessionId);
    if (closedSlicesOf(stateFile).some((entry) => plan.namesTheSameSlice(entry.slice, sliceId))) {
      throw new RefusedError(`reopen-slice ${sliceId}`, "a closed slice is never reopened; add a new slice instead");
    }
    const started = startedSlicesOf(stateFile).find((entry) => plan.namesTheSameSlice(entry, sliceId));
    if (started === undefined) throw new RefusedError(`reopen-slice ${sliceId}`, "that slice was never started, so nothing needs reopening");
    const revision = store.readValue(stateFile, "plan_revision") ?? "";
    if (!/^[0-9]+$/.test(revision)) throw new RefusedError(`reopen-slice ${sliceId}`, "no plan is held");
    const disarm = store.readValue(stateFile, "active_slice") === started ? ["active_slice=none"] : [];
    store.writeStatePairs(stateFile, [`started_slices=${startedValueWithout(stateFile, started)}`, `plan_revision=${Number(revision) + 1}`, "verify_green=false", ...disarm], sessionId);
    store.logEvent({ event: "slice-reopened", session: sessionId, command: sliceId });
    return 0;
  });
}

function runAcceptChanges(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length > 0) throw new UsageError();
  const stateFile = store.armableStateFileFor(process.cwd());
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    store.refuseGateWritesByAForeignSession(stateFile, sessionId);
    if (acceptHeldChanges(stateFile, sessionId, process.cwd()) === "nothing-held") {
      throw new RefusedError("accept-changes", "no changes are held");
    }
    return 0;
  });
}

function runCheckPlan(remaining: readonly string[]): number {
  if (remaining.length !== 1) throw new UsageError();
  const { rows, notices } = checkPlanReport(process.cwd(), remaining[0] as string);
  process.stdout.write(`oso-state: check-plan: ${rows}`);
  process.stderr.write(notices.map((notice) => `oso-state: check-plan: ${notice}\n`).join(""));
  return 0;
}

function runPlanDelta(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length !== 1) throw new UsageError();
  process.stdout.write(planDeltaReport(process.cwd(), sessionId, remaining[0] as string));
  return 0;
}

function runCancelDeltaVerb(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length > 0) throw new UsageError();
  return runCancelDelta(process.cwd(), sessionId);
}

function runAdopt(sessionId: string, remaining: readonly string[]): number {
  let from: string | undefined;
  let ownerGone = false;
  for (let index = 0; index < remaining.length; index += 1) {
    const argument = remaining[index];
    if (argument === "--owner-gone" && !ownerGone) ownerGone = true;
    else if (argument === "--from" && from === undefined && remaining[index + 1] !== undefined) from = sanitizeSession(remaining[(index += 1)] as string);
    else throw new UsageError();
  }
  if (from === "") throw new UsageError();
  const hostSession = sanitizeHostSession(process.env["OSO_HOST_SESSION"] ?? "") || undefined;
  const outcome = adoptState({ cwd: process.cwd(), session: sessionId, from, ownerGone, hostSession });
  if (outcome.kind === "refused") throw new RefusedError("adopt", outcome.reason);
  process.stdout.write(`oso-state: adopt: took over the plan of session ${outcome.from}\n`);
  if (outcome.held !== undefined) {
    process.stdout.write(`oso-state: adopt: ${store.resumeHoldRefusal(outcome.stateFile) ?? outcome.held}\n`);
  }
  return 0;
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
  const patternsFile = store.denyPatternsFileIn(process.cwd());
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
  store.refuseADisplacedSession(stateFile, sessionId);
  const owner = store.foreignOwner(liveRunContent(stateFile, "env-report", "park"), sessionId);
  const pairs = ["auto=parked"];
  const content = store.writeStatePairs(stateFile, pairs, owner ?? sessionId);
  store.syncLiveAutoMarker(stateFile, content);
  store.logSet(sessionId, pairs);
}

function runCapturePlan(sessionId: string, remaining: readonly string[]): number {
  const [digest, root] = digestWithOptional(remaining, "--root");
  return plan.runCapturePlan(process.cwd(), sessionId, digest, readStdin(), root);
}

function digestWithOptional(remaining: readonly string[], flag: string): readonly [string, string | undefined] {
  if (remaining.length === 1) return [remaining[0] as string, undefined];
  if (remaining.length === 3 && remaining[1] === flag && remaining[2] !== "") return [remaining[0] as string, remaining[2]];
  throw new UsageError();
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

function runChildPlan(sessionId: string, remaining: readonly string[]): number {
  const [digest, from] = digestWithOptional(remaining, "--from");
  return plan.runChildPlan(process.cwd(), sessionId, digest, readStdin(), from);
}

function readStdin(): string {
  return readFileSync(0, "utf8");
}

function sanitizeSession(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9-]/g, "");
}

function sanitizeHostSession(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "");
}
