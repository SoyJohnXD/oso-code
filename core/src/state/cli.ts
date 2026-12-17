import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { readProfileKnobs } from "../install/profile.ts";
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
  launchWindowStartOf,
  newestArmTimeOf,
  readLaunchLog,
} from "../verdict/launch.ts";
import { greenReceiptOf, type GreenReceipt } from "../verdict/receipt.ts";
import { committedTreeOf, preCommitHookRefusal, receiptGovernsSlice, thinCommitRefusal, verifySlice } from "../verdict/green-receipt.ts";
import { readinessOf } from "../verdict/readiness.ts";
import { renderThinFindings, thinFindingsOf } from "../verdict/scope.ts";
import { recheckSlice } from "../verdict/recheck.ts";
import { appendMarker, newlyArmedSliceOf, readVerdicts, SLICE_MARKS, verdictsFileFor, VERIFY_GREEN_UNRECEIPTED } from "../verdict/record.ts";
import { readUsage, usageFileFor } from "../verdict/usage.ts";
import { recordStrongLaunchReason, strongClassOfReason, strongLaunchesFileFor } from "../verdict/strong-launch.ts";
import { type GreensRead, renderReportTable, unreceiptedGreensIn, verdictMetrics } from "../verdict/report.ts";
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
       oso-state --session <id> capture-plan <sha256> [--root <planning repository>]
       oso-state --session <id> approve-plan <sha256>
       oso-state --session <id> cancel-plan <sha256>
       oso-state --session <id> amend-plan <slice-id>
       oso-state --session <id> child-plan <sha256> [--from <planning repository>]
       oso-state --session <id> restore-plan <sha256> [--root <planning repository>]
       oso-state --session <id> deny-pattern add <pattern>
       oso-state --session <id> watch
       oso-state --session <id> mark <diagnosed|escalated|empty-result>
       oso-state --session <id> recheck
       oso-state --session <id> verify
       oso-state --session <id> ready
       oso-state --session <id> env-report [--park] <text>
       oso-state --session <id> strong-launch <model> <reason>
       oso-state journal <text>
       oso-state journal --path
       oso-state scan comments <ref>
       oso-state scan abstractions <ref>
       oso-state [--session <id>] applier-launch <slice> <model> <effort> <risk> [inline|fresh|continued] [child]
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
default) for a new child, and continued for a child resumed by its id, which a
continued launch must name. applier-done records the outcome of a child's
report once it was read. Both record the session --session names, or none
without it. Any other argument list is refused with this usage. applier-launch
is also refused when it breaks the model profile's knobs.

strong-launch records the reason one main-thread launch under an armed flow
runs on an opus- or fable-class model, or as a fork when <model> is fork; the
next such launch of the session nothing else justifies uses it up. It is
refused for any other model.

report reads this repository's verdict records and prints the armed slice with
its rounds since its arming and since its newest diagnosis, the first-fail
rate, rounds per slice, escalated slices, verdicts by model, applier models by
risk band, launches and first-fail rate by route, the launches since the
armed slice's arming that no applier-done answers, malformed reports,
unreceipted greens and the slices a recheck-pass closed; --json prints the same
fields as one JSON object.

mark records a diagnosis, an escalation or an empty applier result against the
armed slice, and is refused when no slice is armed.

recheck runs the recheck commands of the armed slice's newest fail verdict in
the checkout it is run from, and records a recheck-pass only when every one
exits 0; it is refused when a finding carries no recheck.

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
    case "ready":
      return runReady(remaining);
    case "recheck":
      return runRecheck(sessionId, remaining);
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
    const receipt = receiptOfGreen(stateFile, "set", preWriteSlice, written);
    const content = store.writeStatePairs(stateFile, [...pairs, ...runRepositoryPairOf(written)], owner ?? sessionId);
    store.syncLiveAutoMarker(stateFile, content);
    store.logSet(sessionId, pairs);
    logUnreceiptedGreen(sessionId, receipt);
    markArming(stateFile, sessionId, newlyArmedSliceOf(preWriteSlice, written), content);
    process.stdout.write(content);
    return 0;
  });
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

function receiptOfGreen(stateFile: string, verb: string, preWriteSlice: string, written: ReadonlyMap<string, string>): GreenReceipt {
  const receipt = greenReceiptOf(verdictsFileFor(stateFile), preWriteSlice, written);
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

function runRecheck(sessionId: string, remaining: readonly string[]): number {
  if (remaining.length > 0) throw new UsageError();
  const stateFile = store.stateFileFor(process.cwd());
  const slice = activeSliceIn(stateFile);
  if (slice === null) throw new RefusedError("recheck", "no slice is armed");
  const change = store.recordedStateValue(store.readFileIfPresent(stateFile, "skip") ?? "", "auto_change");
  const outcome = recheckSlice({ cwd: process.cwd(), verdictsFile: verdictsFileFor(stateFile), session: sessionId, change, slice });
  if (outcome.kind === "refused") throw new RefusedError("recheck", outcome.reason);
  if (outcome.kind === "failed") {
    process.stderr.write(outcome.failures.map((failure) => `oso-state: recheck ${slice}: ${failure}\n`).join(""));
    return 1;
  }
  process.stdout.write(`oso-state: recheck ${slice}: ${outcome.commands} commands exited 0, recheck-pass recorded\n`);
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
  const refusal = launchKnobRefusal({ slice, risk: knownRisk, ...launchPath }, readProfileKnobs(stateFile));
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
  if (rest.length > 0 || (flag !== undefined && flag !== "--json")) throw new UsageError();
  const stateFile = store.stateFileFor(process.cwd());
  const verdicts = readVerdicts(verdictsFileFor(stateFile));
  const activeSlice = activeSliceIn(stateFile);
  const launchesRead = { log: readLaunchLog(launchesFileFor(stateFile)), windowStart: launchWindowStartOf(verdicts.entries, activeSlice) };
  const metrics = verdictMetrics(verdicts, readGreens(), activeSlice, launchesRead, readUsage(usageFileFor(stateFile)));
  const thin = thinFindingsOf(stateFile, approvedPlanDigestOf(process.cwd()));
  const anyThin = thin.verify_exceptions.length > 0 || thin.out_of_plan.length > 0;
  if (flag === "--json") process.stdout.write(`${JSON.stringify(anyThin ? { ...metrics, thin } : metrics)}\n`);
  else process.stdout.write(renderReportTable(metrics) + renderThinFindings(thin));
  return 0;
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

function readGreens(): GreensRead {
  const eventsLog = store.eventsLogFile();
  const read = store.readStateFile(eventsLog);
  if (read.kind === "absent") return { kind: "omitted", reason: `no events log at ${eventsLog}` };
  if (read.kind === "unreadable") return { kind: "omitted", reason: `cannot read ${eventsLog}: ${read.cause}` };
  return { kind: "read", greens: unreceiptedGreensIn(read.content) };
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
  const previous = store.stateValue(liveRunContent(stateFile, "resume", "take over"), "session");
  // siblings first: the run's own repository changes hands last, so a resume cut short is retried from it as it was
  if (previous !== sessionId) {
    for (const sibling of store.stateFilesOfSession(previous).filter((one) => one !== stateFile)) {
      store.withLock(sibling, sessionId, () => {
        const read = store.readStateFile(sibling);
        if (read.kind === "ok" && store.stateValue(read.content, "session") === previous) takeOverState(sibling, read.content, sessionId);
      });
    }
  }
  store.withLock(stateFile, sessionId, () => takeOverState(stateFile, liveRunContent(stateFile, "resume", "take over"), sessionId));
  return 0;
}

function takeOverState(stateFile: string, content: string, sessionId: string): void {
  const approval = store.stateValue(content, "plan_approval");
  store.writeStatePairs(stateFile, approval === "approved" || approval === "pending" ? [`plan_approval_session=${sessionId}`] : [], sessionId);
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
    const receipt = receiptOfGreen(stateFile, `close-slice ${sliceId}`, sliceId, new Map(Object.entries(patch)));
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
