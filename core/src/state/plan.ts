import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { type DecidedReading, type DecidedRow, isDecidedRowId, readDecidedRows, rowsLostSince, withoutFencedLines } from "./decided.ts";
import { ANNOUNCED_STEP_KEY, DELTA_CANDIDATE_KEY } from "./known-keys.ts";
import { type CommandLineReading, PLANNING_REPOSITORY, readCloseOnlyLines, readFullBars } from "./full-bar.ts";
import * as store from "./store.ts";
import { closedSlicesOf, SLICE_LEDGER_KEYS, startedSlicesOf } from "./slice-ledger.ts";
import * as transitions from "./transitions.ts";
import { verifyCommandsOf } from "./verify-line.ts";
import { type PlannedChecks, wholeSuiteRefusals } from "./whole-suite.ts";

export class PlanFailure extends Error {}

export class PlanApprovalError extends Error {}

const PLAN_DIGEST_PATTERN = /^[0-9a-f]{64}$/;

function isValidPlanDigest(value: string): boolean {
  return PLAN_DIGEST_PATTERN.test(value);
}

type PlanPaths = {
  root: string;
  dir: string;
  presentedFile: string;
  approvedFile: string;
  currentFile: string;
  currentDigestFile: string;
  cancelledFile: string;
};

function planPaths(stateFile: string, digest: string): PlanPaths {
  const root = path.join(store.stateRootDirectory(), "plans");
  const dir = path.join(root, store.repositoryIdFor(stateFile));
  return {
    root,
    dir,
    presentedFile: path.join(dir, `presented-${digest}.md`),
    approvedFile: path.join(dir, `approved-${digest}.md`),
    currentFile: path.join(dir, "current.md"),
    currentDigestFile: path.join(dir, "current.sha256"),
    cancelledFile: path.join(dir, `cancelled-${digest}`),
  };
}

function ensurePlanDirectory(paths: PlanPaths): void {
  requireNonSymlinkDirectory(store.stateRootDirectory(), "state root");
  requireNonSymlinkDirectory(paths.root, "plan root");
  requireNonSymlinkDirectory(paths.dir, "repository plan directory", "repository plan path");
  chmodSync(paths.root, 0o700);
  chmodSync(paths.dir, 0o700);
}

function requireNonSymlinkDirectory(target: string, symlinkLabel: string, directoryLabel: string = symlinkLabel): void {
  if (store.isSymlink(target)) throw new PlanFailure(`${symlinkLabel} is a symlink: ${target}`);
  mkdirSync(target, { recursive: true, mode: 0o700 });
  if (!store.isDirectory(target)) throw new PlanFailure(`${directoryLabel} is not a directory: ${target}`);
}

function writeOperationalPlan(paths: PlanPaths, document: string, suffix: string): string {
  const digest = store.sha256Hex(document);
  store.writeFileAtomically(paths.dir, paths.currentFile, document, suffix);
  store.writeFileAtomically(paths.dir, paths.currentDigestFile, `${digest}\n`, ".current-digest.");
  return digest;
}

function refuseAnOperationalPlanChangedOutsideTheLanes(stateFile: string, paths: PlanPaths, verb: string): void {
  const recorded = store.readValue(stateFile, "plan_current_digest");
  if (recorded === undefined) return;
  if (store.sha256Hex(readFileSync(paths.currentFile, "utf8")) !== recorded) {
    throw new PlanFailure(`${verb} is refused: the operational plan changed outside an approval or an amendment; publish it again through the approval gate`);
  }
}

export function runCapturePlan(cwd: string, sessionId: string, digest: string, document: string, root?: string): number {
  if (!isValidPlanDigest(digest)) throw new PlanFailure("capture-plan requires one lowercase SHA-256 digest");
  const stateFile = store.armableStateFileFor(cwd);
  const paths = planPaths(stateFile, digest);
  ensurePlanDirectory(paths);
  if (document.length === 0) throw new PlanFailure("capture-plan requires a non-empty plan document on stdin");
  refuseASliceNamingNoCheck("capture-plan", document);
  const planRoot = planRootOf(cwd, root);
  refuseASliceOutsideItsRepository("capture-plan", document, planRoot);
  refuseAnUnreadableFullBar("capture-plan", document, planRoot);
  return store.withLock(stateFile, sessionId, () => {
    store.refuseGateWritesByAForeignSession(stateFile, sessionId);
    store.refuseAParkedPlanOfAnotherSession(stateFile, sessionId);
    refuseADocumentThatIsNotTheDeltaCandidate(stateFile, "capture-plan", store.sha256Hex(document));
    const republishing = holdsAPlan(stateFile);
    const earlier = republishing ? versionToKeep(stateFile, paths.currentFile) : undefined;
    refuseALostDecision("capture-plan", document, earlier);
    refuseARepeatedWholeSuite("capture-plan", document, planRoot, earlierPlanOf({ stateFile, planRoot, document, held: earlier }));
    if (republishing && sliceLedgerHoldsAnySlice(stateFile)) {
      const held = heldPlanOf(cwd);
      if (held.kind === "held") refuseRedefiningAStartedOrClosedSlice(stateFile, "capture-plan", document, held.current);
    }
    writePresentedSnapshot(paths, document);
    if (existsSync(paths.currentFile) && !store.isPrivateRegularFile(paths.currentFile)) {
      throw new PlanFailure("current plan is not a private regular file");
    }
    rmSync(paths.currentDigestFile, { force: true });
    store.writeFileAtomically(paths.dir, paths.currentFile, document, ".current.");
    const arming = transitions.armPlan();
    store.writeStatePairs(
      stateFile,
      [
        `mode=${arming.mode}`,
        `active_slice=${arming.active_slice}`,
        `verify_green=${arming.verify_green}`,
        "plan_approval=pending",
        `plan_approval_digest=${digest}`,
        `plan_approval_session=${sessionId}`,
        `plan_snapshot_file=${paths.presentedFile}`,
        `plan_current_file=${paths.currentFile}`,
        "plan_revision=0",
        `plan_current_digest=${store.sha256Hex(document)}`,
        ...planRootPairOf(planRoot),
      ],
      sessionId,
      [...PRESENTED_PLAN_KEYS, DELTA_CANDIDATE_KEY, "plan_child_digest", ...(republishing && sliceLedgerHoldsAnySlice(stateFile) ? [] : FIRST_PLAN_KEYS_TO_DROP), ...(planRoot === undefined ? ["plan_root"] : [])],
    );
    store.logEvent({ event: "plan-artifact-captured", session: sessionId, command: digest });
    return 0;
  });
}

function refuseADocumentThatIsNotTheDeltaCandidate(stateFile: string, verb: string, digest: string): void {
  const candidate = store.readValue(stateFile, DELTA_CANDIDATE_KEY) ?? "";
  if (candidate !== "" && candidate !== digest) {
    throw new PlanFailure(`${verb} is refused: the document the operator saw is the delta candidate ${candidate}, not ${digest}; publish that document, or drop the candidate with oso-state cancel-delta`);
  }
}

const PRESENTED_PLAN_KEYS = ["plan_presented_digest", "plan_presented_base", "plan_presented_turn"] as const;

export type HeldPlan =
  | Readonly<{ kind: "none" }>
  | Readonly<{
      kind: "held";
      approval: "pending" | "approved";
      digest: string;
      document: string;
      current: string;
      currentDigest: string | undefined;
      identity: string;
      root: string | undefined;
    }>;

export function heldPlanOf(cwd: string): HeldPlan {
  return heldPlanIn(store.stateFileFor(cwd));
}

export function heldPlanIn(stateFile: string): HeldPlan {
  const approval = store.readValue(stateFile, "plan_approval");
  if (approval === undefined || approval === "cancelled") return { kind: "none" };
  if (approval !== "pending" && approval !== "approved") {
    throw new PlanFailure(`the held plan has an unknown approval state: ${approval}`);
  }
  const digest = store.readValue(stateFile, "plan_approval_digest") ?? "";
  if (!isValidPlanDigest(digest)) throw new PlanFailure("the plan has no valid digest");
  const paths = planPaths(stateFile, digest);
  const snapshotFile = approval === "approved" ? paths.approvedFile : paths.presentedFile;
  if (store.readValue(stateFile, "plan_snapshot_file") !== snapshotFile) {
    throw new PlanFailure("plan state does not name its expected immutable snapshot");
  }
  if (store.readValue(stateFile, "plan_current_file") !== paths.currentFile) {
    throw new PlanFailure("plan state does not name its operational plan");
  }
  return {
    kind: "held",
    approval,
    digest,
    document: privatePlanText(snapshotFile, "the immutable snapshot"),
    current: privatePlanText(paths.currentFile, "current plan"),
    currentDigest: store.readValue(stateFile, "plan_current_digest"),
    identity: store.readValue(stateFile, "plan_child_digest") ?? digest,
    root: store.readValue(stateFile, "plan_root"),
  };
}

export type PresentedPlan = Readonly<{ digest: string; base: string; turn: string }>;

export function presentedPlanOf(cwd: string): PresentedPlan | undefined {
  const stateFile = store.stateFileFor(cwd);
  const [digest, base, turn] = PRESENTED_PLAN_KEYS.map((key) => store.readValue(stateFile, key));
  if (digest === undefined || base === undefined || turn === undefined || !isValidPlanDigest(digest)) return undefined;
  if (!store.isPrivateRegularFile(planPaths(stateFile, digest).presentedFile)) return undefined;
  return { digest, base, turn };
}

export function runPresentPlan(cwd: string, sessionId: string, digest: string, document: string, turn: string): number {
  if (!isValidPlanDigest(digest)) throw new PlanFailure("present-plan requires one lowercase SHA-256 digest");
  if (turn === "" || turn.includes("\n")) throw new PlanFailure("present-plan requires a single-line turn id");
  const stateFile = store.armableStateFileFor(cwd);
  const paths = planPaths(stateFile, digest);
  ensurePlanDirectory(paths);
  if (document.length === 0) throw new PlanFailure("present-plan requires a non-empty plan document");
  if (store.sha256Hex(document) !== digest) {
    throw new PlanFailure("present-plan requires the SHA-256 digest of the document it presents");
  }
  refuseASliceNamingNoCheck("present-plan", document);
  refuseAnUnreadableFullBar("present-plan", document, planRootOf(cwd));
  return store.withLock(stateFile, sessionId, () => {
    store.refuseGateWritesByAForeignSession(stateFile, sessionId);
    const held = heldPlanOf(cwd);
    if (held.kind === "none") throw new PlanFailure("present-plan requires a held plan; capture a first plan instead");
    refuseReplacingAHeldPlanWhileASliceIsActive(cwd, "present-plan");
    if (held.digest === digest) throw new PlanFailure("the held plan is already this document");
    const earlier = versionToKeep(stateFile, paths.currentFile);
    refuseALostDecision("present-plan", document, earlier);
    refuseARepeatedWholeSuite("present-plan", document, planRootOf(cwd), earlierPlanOf({ stateFile, planRoot: planRootOf(cwd), document, held: earlier }));
    writePresentedSnapshot(paths, document);
    store.writeStatePairs(
      stateFile,
      [`plan_presented_digest=${digest}`, `plan_presented_base=${held.digest}`, `plan_presented_turn=${turn}`],
      sessionId,
    );
    store.logEvent({ event: "plan-presented", session: sessionId, command: digest });
    return 0;
  });
}

export function runSupersedePlan(cwd: string, sessionId: string, digest: string): number {
  if (!isValidPlanDigest(digest)) throw new PlanFailure("supersede-plan requires one lowercase SHA-256 digest");
  const stateFile = store.armableStateFileFor(cwd);
  const paths = planPaths(stateFile, digest);
  ensurePlanDirectory(paths);
  return store.withLock(stateFile, sessionId, () => {
    store.refuseGateWritesByAForeignSession(stateFile, sessionId);
    refuseADocumentThatIsNotTheDeltaCandidate(stateFile, "supersede-plan", digest);
    if (store.readValue(stateFile, "plan_presented_digest") !== digest) {
      throw new PlanFailure("supersede-plan requires the presented plan to carry this digest");
    }
    const document = privatePlanText(paths.presentedFile, "presented snapshot");
    if (store.sha256Hex(document) !== digest) {
      throw new PlanFailure("supersede-plan requires the presented snapshot to hash to its digest");
    }
    const heldBeforeSupersede = heldPlanOf(cwd);
    if (heldBeforeSupersede.kind === "none") throw new PlanFailure("supersede-plan requires a held plan");
    refuseReplacingAHeldPlanWhileASliceIsActive(cwd, "supersede-plan");
    refuseRedefiningAStartedOrClosedSlice(stateFile, "supersede-plan", document, heldBeforeSupersede.current);
    refuseALostDecision("supersede-plan", document, versionToKeep(stateFile, paths.currentFile));
    const revisionText = store.readValue(stateFile, "plan_revision") ?? "0";
    if (!/^[0-9]+$/.test(revisionText)) throw new PlanFailure("current plan has no valid revision");
    promotePresentedSnapshot(paths, "the presented document");
    rmSync(paths.cancelledFile, { force: true });
    writeOperationalPlan(paths, document, ".current.");
    const arming = transitions.armPlan();
    store.writeStatePairs(
      stateFile,
      [
        `mode=${arming.mode}`,
        `active_slice=${arming.active_slice}`,
        `verify_green=${arming.verify_green}`,
        "plan_approval=approved",
        `plan_approval_digest=${digest}`,
        `plan_approval_session=${sessionId}`,
        `plan_snapshot_file=${paths.approvedFile}`,
        `plan_current_file=${paths.currentFile}`,
        `plan_revision=${Number(revisionText) + 1}`,
        `plan_current_digest=${store.sha256Hex(document)}`,
      ],
      sessionId,
      [...PRESENTED_PLAN_KEYS, DELTA_CANDIDATE_KEY, "plan_child_digest", ...(sliceLedgerHoldsAnySlice(stateFile) ? [] : FIRST_PLAN_KEYS_TO_DROP)],
    );
    store.logEvent({ event: "plan-superseded", session: sessionId, command: digest });
    return 0;
  });
}

export function runApprovePlan(cwd: string, sessionId: string, digest: string): number {
  if (!isValidPlanDigest(digest)) {
    throw new PlanApprovalError("approve-plan requires one lowercase SHA-256 digest");
  }
  const stateFile = store.armableStateFileFor(cwd);
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    if (!store.isReadableRegularFile(stateFile)) {
      throw new PlanApprovalError(`no readable pending plan approval for session ${sessionId}`);
    }
    if (store.readValue(stateFile, "plan_approval_session") !== sessionId) {
      throw new PlanApprovalError("pending plan approval belongs to another session");
    }
    if (store.readValue(stateFile, "mode") !== "plan") {
      throw new PlanApprovalError("pending approval is not attached to plan mode state");
    }
    if (store.readValue(stateFile, "plan_approval") !== "pending") {
      throw new PlanApprovalError("plan approval is not pending");
    }
    if (store.readValue(stateFile, "plan_approval_digest") !== digest) {
      throw new PlanApprovalError("pending plan digest changed before approval");
    }
    const paths = planPaths(stateFile, digest);
    ensurePlanDirectory(paths);
    if (store.readValue(stateFile, "plan_snapshot_file") !== paths.presentedFile) {
      throw new PlanFailure("pending state does not name the expected presented snapshot");
    }
    if (store.readValue(stateFile, "plan_current_file") !== paths.currentFile) {
      throw new PlanFailure("pending state does not name the expected current plan");
    }
    if (!store.isPrivateRegularFile(paths.currentFile)) {
      throw new PlanFailure("current plan is missing or unsafe");
    }
    if (store.isPrivateRegularFile(paths.presentedFile)) {
      if (!byteIdentical(paths.currentFile, paths.presentedFile)) {
        throw new PlanFailure("the pending plan changed since it was presented; capture it again before approving");
      }
      promotePresentedSnapshot(paths, "the pending document");
    } else if (!store.isPrivateRegularFile(paths.approvedFile)) {
      throw new PlanFailure("presented plan snapshot is missing");
    }
    rmSync(paths.cancelledFile, { force: true });
    writeOperationalPlan(paths, readFileSync(paths.currentFile, "utf8"), ".current.");
    store.writeStatePairs(stateFile, ["plan_approval=approved", `plan_snapshot_file=${paths.approvedFile}`], sessionId);
    store.logEvent({ event: "plan-approval-approved", session: sessionId });
    return 0;
  });
}

export function runCancelPlan(cwd: string, sessionId: string, digest: string): number {
  if (!isValidPlanDigest(digest)) {
    throw new PlanApprovalError("cancel-plan requires one lowercase SHA-256 digest");
  }
  const stateFile = store.stateFileFor(cwd);
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    if (!store.isReadableRegularFile(stateFile)) {
      throw new PlanApprovalError(`no readable pending plan approval for session ${sessionId}`);
    }
    if (store.readValue(stateFile, "plan_approval_session") !== sessionId) {
      throw new PlanApprovalError("pending plan approval belongs to another session");
    }
    if (store.readValue(stateFile, "plan_approval") !== "pending") {
      throw new PlanApprovalError("plan approval is not pending");
    }
    if (store.readValue(stateFile, "plan_approval_digest") !== digest) {
      throw new PlanApprovalError("pending plan digest changed before cancellation");
    }
    const paths = planPaths(stateFile, digest);
    if (store.readValue(stateFile, "plan_snapshot_file") === paths.presentedFile) {
      rmSync(paths.presentedFile, { force: true });
    }
    if (store.readValue(stateFile, "plan_current_file") === paths.currentFile) {
      rmSync(paths.currentFile, { force: true });
      rmSync(paths.currentDigestFile, { force: true });
    }
    store.clearStateFile(stateFile);
    store.logEvent({ event: "plan-approval-cancelled", session: sessionId });
    return 0;
  });
}

export function runCancelApprovedPlan(cwd: string, sessionId: string, digest: string): number {
  const stateFile = store.stateFileFor(cwd);
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  return store.withLock(stateFile, sessionId, () => {
    if (!store.isReadableRegularFile(stateFile)) {
      throw new PlanApprovalError(`no readable approved plan for session ${sessionId}`);
    }
    if (store.readValue(stateFile, "plan_approval") !== "approved") {
      throw new PlanApprovalError("plan approval is not approved");
    }
    if (store.readValue(stateFile, "plan_approval_session") !== sessionId) {
      throw new PlanApprovalError("the approved plan belongs to another session");
    }
    if (store.readValue(stateFile, "plan_approval_digest") !== digest) {
      throw new PlanApprovalError("approved plan digest changed before abandonment");
    }
    store.refuseGateWritesByAForeignSession(stateFile, sessionId);
    const paths = planPaths(stateFile, digest);
    ensurePlanDirectory(paths);
    store.writeFileAtomically(paths.dir, paths.cancelledFile, `${sessionId}\n`, ".cancelled.");
    const disarming = transitions.armPlan();
    store.writeStatePairs(
      stateFile,
      [
        `mode=${disarming.mode}`,
        `active_slice=${disarming.active_slice}`,
        `verify_green=${disarming.verify_green}`,
        "plan_approval=cancelled",
      ],
      sessionId,
      PRESENTED_PLAN_KEYS,
    );
    store.logEvent({ event: "plan-approval-abandoned", session: sessionId, command: digest });
    return 0;
  });
}

export function runAmendPlan(cwd: string, sessionId: string, sliceId: string, document: string): number {
  if (!store.isNameToken(sliceId)) throw new PlanFailure("amend-plan requires a safe slice id");
  const stateFile = store.armableStateFileFor(cwd);
  mkdirSync(store.stateRootDirectory(), { recursive: true });
  if (document.length === 0) throw new PlanFailure("amend-plan requires a non-empty document on stdin");
  return store.withLock(stateFile, sessionId, () => {
    if (!store.isReadableRegularFile(stateFile)) {
      throw new PlanFailure(`no readable plan for session ${sessionId}`);
    }
    if (store.readValue(stateFile, "plan_approval_session") !== sessionId) {
      throw new PlanFailure("the plan belongs to another session");
    }
    if (store.readValue(stateFile, "mode") !== "plan") {
      throw new PlanFailure("amendments require active plan execution state");
    }
    const amendmentApproval = store.readValue(stateFile, "plan_approval");
    const shape = amendmentShapeFor(amendmentApproval);
    const approvalDigest = store.readValue(stateFile, "plan_approval_digest") ?? "";
    if (!isValidPlanDigest(approvalDigest)) throw new PlanFailure("the plan has no valid digest");
    const paths = planPaths(stateFile, approvalDigest);
    ensurePlanDirectory(paths);
    const amendmentSnapshotFile = amendmentApproval === "approved" ? paths.approvedFile : paths.presentedFile;
    if (store.readValue(stateFile, "plan_snapshot_file") !== amendmentSnapshotFile) {
      throw new PlanFailure("plan state does not name its expected immutable snapshot");
    }
    if (store.readValue(stateFile, "plan_current_file") !== paths.currentFile) {
      throw new PlanFailure("plan state does not name its operational plan");
    }
    if (!store.isPrivateRegularFile(amendmentSnapshotFile)) {
      throw new PlanFailure("the immutable snapshot is missing or unsafe");
    }
    if (!store.isPrivateRegularFile(paths.currentFile)) {
      throw new PlanFailure("current plan is missing or unsafe");
    }
    const revisionText = store.readValue(stateFile, "plan_revision") ?? "";
    if (!/^[0-9]+$/.test(revisionText)) throw new PlanFailure("current plan has no valid revision");
    const nextRevision = Number(revisionText) + 1;
    store.refuseGateWritesByAForeignSession(stateFile, sessionId);
    refuseAnOperationalPlanChangedOutsideTheLanes(stateFile, paths, "amend-plan");
    const held = readFileSync(paths.currentFile, "utf8");
    refuseRedefiningAStartedOrClosedSlice(stateFile, "amend-plan", document, held, sliceId);
    const amended =
      `${held}\n\n## ${shape.heading} — ${sliceId}\n\n` +
      `- Added-at: ${store.isoTimestamp()}\n- Requested-by: operator\n- Classification: ${shape.classification}\n\n` +
      `${document}\n`;
    refuseALostDecision("amend-plan", amended, held);
    if (namesAFullBar(document)) refuseAnUnreadableFullBar("amend-plan", amended, store.readValue(stateFile, "plan_root"));
    const planRoot = store.readValue(stateFile, "plan_root");
    const child = store.readValue(stateFile, "plan_child_digest");
    refuseARepeatedWholeSuite("amend-plan", amended, planRoot, earlierPlanOf({ stateFile, planRoot, document: amended, held, child }));
    const amendedDigest = writeOperationalPlan(paths, amended, ".amended.");
    store.writeStatePairs(stateFile, [`plan_revision=${nextRevision}`, "verify_green=false", `plan_current_digest=${amendedDigest}`], sessionId);
    store.logEvent({ event: "plan-amended", session: sessionId, command: sliceId });
    return 0;
  });
}

export function runChildPlan(cwd: string, sessionId: string, digest: string, document: string, from?: string): number {
  if (!isValidPlanDigest(digest)) throw new PlanFailure("child-plan requires one lowercase SHA-256 digest");
  if (document.length === 0) throw new PlanFailure("child-plan requires a non-empty plan document on stdin");
  if (store.sha256Hex(document) !== digest) throw new PlanFailure("child-plan: the document on stdin does not hash to the digest given");
  refuseASliceNamingNoCheck("child-plan", document);
  refuseALostDecision("child-plan", document);
  store.refuseArmingOutsideARepository(cwd);
  const planning = from === undefined ? cwd : path.resolve(cwd, from);
  if (!store.isInsideGitRepository(planning)) {
    throw new PlanFailure(`child-plan is refused: ${planning} is no git repository, so it holds no roadmap; publish the roadmap into each repository with --root`);
  }
  const roadmapState = store.stateFileFor(planning);
  const roadmap = store.readValue(roadmapState, "roadmap") ?? "none";
  if (store.readValue(roadmapState, "plan_approval") !== "approved" || roadmap === "none") {
    throw new PlanFailure(`child-plan is refused: ${planning} holds no approved roadmap`);
  }
  if (store.readValue(roadmapState, "plan_approval_session") !== sessionId) {
    throw new PlanFailure("child-plan is refused: the approved roadmap belongs to another session");
  }
  const roadmapDigest = store.readValue(roadmapState, "plan_approval_digest") ?? "";
  if (!isValidPlanDigest(roadmapDigest)) throw new PlanFailure("the approved roadmap has no valid digest");
  const roadmapSnapshot = privatePlanText(planPaths(roadmapState, roadmapDigest).approvedFile, "the approved roadmap");
  if (store.sha256Hex(roadmapSnapshot) !== roadmapDigest) throw new PlanFailure("the approved roadmap no longer hashes to its digest");
  const planRoot = store.readValue(roadmapState, "plan_root") ?? planRootOf(planning);
  refuseASliceOutsideItsRepository("child-plan", document, planRoot);
  refuseAnUnreadableFullBar("child-plan", document, planRoot);
  refuseARepeatedWholeSuite("child-plan", document, planRoot);
  const stateFile = store.stateFileFor(cwd);
  return store.withLock(stateFile, sessionId, () => {
    refuseReplacingAHeldPlanWhileASliceIsActive(cwd, "child-plan");
    store.refuseGateWritesByAForeignSession(stateFile, sessionId);
    store.refuseAParkedPlanOfAnotherSession(stateFile, sessionId);
    const paths = planPaths(stateFile, roadmapDigest);
    ensurePlanDirectory(paths);
    if (!store.isPrivateRegularFile(paths.approvedFile)) store.writeFileAtomically(paths.dir, paths.approvedFile, roadmapSnapshot, ".roadmap.");
    writeOperationalPlan(paths, document, ".child.");
    const arming = transitions.armPlan();
    store.writeStatePairs(
      stateFile,
      [
        `mode=${arming.mode}`,
        `active_slice=${arming.active_slice}`,
        `verify_green=${arming.verify_green}`,
        "execution=thin",
        "plan_approval=approved",
        `plan_approval_digest=${roadmapDigest}`,
        `plan_approval_session=${sessionId}`,
        `plan_snapshot_file=${paths.approvedFile}`,
        `plan_current_file=${paths.currentFile}`,
        "plan_revision=0",
        `plan_current_digest=${digest}`,
        `plan_child_digest=${digest}`,
        ...planRootPairOf(planRoot),
        `roadmap=${roadmap}`,
      ],
      sessionId,
      [...PRESENTED_PLAN_KEYS, ...FIRST_PLAN_KEYS_TO_DROP],
    );
    store.logEvent({ event: "plan-child-published", session: sessionId, command: digest });
    return 0;
  });
}

function planRootOf(cwd: string, root?: string): string | undefined {
  const named = root === undefined ? cwd : path.resolve(cwd, root);
  const top = store.gitTopLevelOf(named);
  if (top !== undefined) return top;
  if (root === undefined) return undefined;
  if (!store.isDirectory(named)) throw new PlanFailure(`the planning root ${named} is no directory`);
  return realpathSync(named);
}

function planRootPairOf(planRoot: string | undefined): readonly string[] {
  return planRoot === undefined ? [] : [`plan_root=${planRoot}`];
}

export type SliceRepository =
  | Readonly<{ kind: "here" }>
  | Readonly<{ kind: "elsewhere"; repository: string }>
  | Readonly<{ kind: "unresolved"; reason: string }>;

export function sliceRepositoryOf(root: string | undefined, sliceText: string, here: string): SliceRepository {
  if (root === undefined) {
    const named = repoFieldOf(sliceText) || ".";
    return named === "." ? { kind: "here" } : { kind: "unresolved", reason: `it names Repo ${named}, but the plan records no planning root; publish it again` };
  }
  const named = namedRepositoryOf(root, sliceText);
  if (named.kind === "unresolved") return named;
  return named.repository === here ? { kind: "here" } : { kind: "elsewhere", repository: named.repository };
}

type NamedRepository = Readonly<{ kind: "resolved"; repository: string }> | Readonly<{ kind: "unresolved"; reason: string }>;

function namedRepositoryOf(root: string, sliceText: string): NamedRepository {
  return repositoryNamedBy(root, repoFieldOf(sliceText));
}

function repositoryNamedBy(root: string, field: string): NamedRepository {
  const planning = store.gitTopLevelOf(root);
  if (planning === undefined) {
    if (field === "") return { kind: "unresolved", reason: `it names no Repo, which every slice planned in ${root} must name, since that folder is no git repository` };
    if (leavesTheFolder(root, field)) return { kind: "unresolved", reason: `its Repo ${field} leaves the planning folder ${root}` };
  }
  const base = planning ?? root;
  const named = field || ".";
  const repository = store.gitTopLevelOf(path.resolve(base, named));
  if (repository === undefined) return { kind: "unresolved", reason: `its Repo ${named} is no git repository under ${base}` };
  return { kind: "resolved", repository };
}

export function divergentRepositoryOf(held: Extract<HeldPlan, { kind: "held" }>, here: string): string | undefined {
  if (held.root === undefined) return undefined;
  const mine = store.readValue(store.stateFileFor(here), "plan_current_digest");
  for (const { text } of sliceBlocksIn(held.current)) {
    const named = namedRepositoryOf(held.root, text);
    if (named.kind !== "resolved" || named.repository === here) continue;
    const theirs = store.readValue(store.stateFileFor(named.repository), "plan_current_digest");
    if (theirs !== undefined && theirs !== mine) return named.repository;
  }
  return undefined;
}

function repoFieldOf(sliceText: string): string {
  return sliceFieldOf(sliceText, "Repo")?.replace(/`/gu, "").trim() ?? "";
}

function childRepoFieldsIn(document: string): readonly string[] {
  return [...document.matchAll(CHILD_REPO_LINE)].flatMap(([, value]) =>
    (value ?? "").replace(/`/gu, "").split(",").map((name) => name.trim()).filter((name) => name !== ""),
  );
}

function leavesTheFolder(folder: string, named: string): boolean {
  if (path.isAbsolute(named)) return true;
  const relative = path.relative(folder, path.resolve(folder, named));
  return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
}

function refuseASliceOutsideItsRepository(verb: string, document: string, planRoot: string | undefined): void {
  if (planRoot === undefined || store.isInsideGitRepository(planRoot)) return;
  for (const { label, text } of sliceBlocksIn(document)) {
    const named = namedRepositoryOf(planRoot, text);
    if (named.kind === "unresolved") throw new PlanFailure(`${verb} is refused: slice ${label}: ${named.reason}`);
  }
}

export type ApprovedFullBar = Readonly<{ kind: "commands"; commands: readonly string[] }> | Readonly<{ kind: "absent"; reason: string }>;

export function fullBarOf(held: HeldPlan, cwd: string): ApprovedFullBar {
  if (held.kind === "none") return { kind: "absent", reason: "no plan is held" };
  const { lines: bars, refusals } = fullBarReadingOf(held.current);
  if (refusals.length > 0) return { kind: "absent", reason: refusals.join("; ") };
  const here = store.gitTopLevelOf(cwd);
  const root = held.root ?? here;
  const bar = root === undefined ? undefined : bars.find(({ repository }) => resolvesTo(repositoryNamedBy(root, repository), here));
  return bar === undefined ? { kind: "absent", reason: "the plan has no Full bar line for this repository" } : { kind: "commands", commands: bar.commands };
}

function resolvesTo(named: NamedRepository, repository: string | undefined): boolean {
  return named.kind === "resolved" && named.repository === repository;
}

function fullBarReadingOf(document: string): CommandLineReading {
  return readFullBars(sectionsOf(document));
}

function namesAFullBar(document: string): boolean {
  const { lines: bars, refusals } = fullBarReadingOf(document);
  return bars.length > 0 || refusals.length > 0;
}

function refuseAnUnreadableFullBar(verb: string, document: string, planRoot: string | undefined): void {
  const { lines: bars, refusals } = fullBarReadingOf(document);
  const places = planRoot === undefined ? [] : bars.map(({ repository }) => ({ repository, named: repositoryNamedBy(planRoot, repository) }));
  const unresolved = places.flatMap(({ repository, named }) => (named.kind === "unresolved" ? [`the Full bar line of ${repository} names no repository: ${named.reason}`] : []));
  const resolved = places.flatMap(({ named }) => (named.kind === "resolved" ? [named.repository] : []));
  const repeated = resolved.filter((repository, index) => resolved.indexOf(repository) !== index).map((repository) => `the plan has more than one Full bar line for ${repository}`);
  const reasons = [...refusals, ...unresolved, ...repeated];
  if (reasons.length > 0) throw new PlanFailure(`${verb} is refused: ${reasons.join("; ")}`);
}

type EarlierPlan = Readonly<{ marked: boolean; settledSlices: readonly string[] }>;

const NO_EARLIER_PLAN: EarlierPlan = { marked: true, settledSlices: [] };

/** A plan approved before the Close-only line existed keeps being amended without one. */
function refuseARepeatedWholeSuite(verb: string, document: string, planRoot: string | undefined, earlier: EarlierPlan = NO_EARLIER_PLAN): void {
  const byRepository = ({ lines, refusals }: CommandLineReading): CommandLineReading => ({
    lines: lines.map((line) => ({ ...line, repository: repositoryKeyOf(planRoot, line.repository) })),
    refusals,
  });
  const reasons = wholeSuiteRefusals({
    fullBars: byRepository(fullBarReadingOf(document)).lines,
    closeOnly: byRepository(readCloseOnlyLines(sectionsOf(document))),
    slices: plannedChecksIn(document, planRoot, earlier.settledSlices),
    markRequired: earlier.marked,
  });
  if (reasons.length > 0) throw new PlanFailure(`${verb} is refused: ${reasons.join("; ")}`);
}

function hasAFullBarWithoutCloseOnly(document: string): boolean {
  return fullBarReadingOf(document).lines.length > 0 && readCloseOnlyLines(sectionsOf(document)).lines.length === 0;
}

function repositoryKeyOf(planRoot: string | undefined, named: string): string {
  const repository = named || PLANNING_REPOSITORY;
  if (planRoot === undefined) return repository;
  const resolved = repositoryNamedBy(planRoot, repository);
  if (resolved.kind === "unresolved") return repository;
  return resolved.repository === store.gitTopLevelOf(planRoot) ? PLANNING_REPOSITORY : resolved.repository;
}

function plannedChecksIn(document: string, planRoot: string | undefined, settledSlices: readonly string[]): readonly PlannedChecks[] {
  const effective = new Map(sliceBlocksIn(document).map(({ label, text }) => [label.replace(/^\D+/u, "S"), text]));
  return [...effective].map(([label, text]) => {
    const verify = verifyCommandsOf(sliceFieldOf(text, "Verify") ?? "");
    return {
      label,
      repository: repositoryKeyOf(planRoot, repoFieldOf(text)),
      highRisk: HIGH_RISK.test(sliceFieldOf(text, "Risk") ?? ""),
      commands: verify.kind === "commands" ? verify.commands : [],
      settled: settledSlices.some((slice) => namesTheSameSlice(label, slice)),
    };
  });
}

type Publishing = Readonly<{ stateFile: string; planRoot: string | undefined; document: string; held: string | undefined; child?: string | undefined }>;
type HeldVersion = Readonly<{ document: string; settledSlices: readonly string[] }>;

/** What the repositories of this plan already hold of it, so each of them gives the same answer about the same document. */
function earlierPlanOf({ stateFile, planRoot, document, held, child }: Publishing): EarlierPlan {
  const here: readonly HeldVersion[] = held === undefined ? [] : [{ document: held, settledSlices: ledgerSlicesOf(stateFile) }];
  const elsewhere = otherStatesOf(stateFile, planRoot, document).flatMap((other) => versionHeldIn(other, planRoot, child, document));
  const versions = [...here, ...elsewhere];
  return {
    marked: !versions.some((version) => hasAFullBarWithoutCloseOnly(version.document)),
    settledSlices: versions.flatMap(({ settledSlices }) => settledSlices),
  };
}

function ledgerSlicesOf(stateFile: string): readonly string[] {
  return [...closedSlicesOf(stateFile).map(({ slice }) => slice), ...startedSlicesOf(stateFile)];
}

function otherStatesOf(stateFile: string, planRoot: string | undefined, document: string): readonly string[] {
  if (planRoot === undefined) return [];
  const places = [repositoryNamedBy(planRoot, "."), ...sliceBlocksIn(document).map(({ text }) => namedRepositoryOf(planRoot, text))];
  const repositories = places.flatMap((named) => (named.kind === "resolved" ? [named.repository] : []));
  return [...new Set(repositories.map((repository) => store.stateFileFor(repository)))].filter((other) => other !== stateFile);
}

/** The version another repository holds, when it is this plan: same root, same roadmap child, and at least one slice in common. */
function versionHeldIn(other: string, planRoot: string | undefined, child: string | undefined, document: string): readonly HeldVersion[] {
  if (!holdsAPlan(other) || store.readValue(other, "plan_root") !== planRoot || store.readValue(other, "plan_child_digest") !== child) return [];
  const { currentFile } = planPaths(other, store.readValue(other, "plan_approval_digest") ?? "");
  if (!store.isPrivateRegularFile(currentFile)) return [];
  const theirs = readFileSync(currentFile, "utf8");
  const isKept = (slice: string) => definesTheSameSlice(approvedSliceText(theirs, slice), approvedSliceText(document, slice));
  if (!sliceBlocksIn(theirs).some(({ label }) => isKept(label.replace(/^\D+/u, "S")))) return [];
  return [{ document: theirs, settledSlices: ledgerSlicesOf(other).filter(isKept) }];
}

function definesTheSameSlice(theirs: string | undefined, ours: string | undefined): boolean {
  if (theirs === undefined || ours === undefined) return false;
  return sliceTitleIn(theirs) === sliceTitleIn(ours) && sliceFieldOf(theirs, "Verify") === sliceFieldOf(ours, "Verify");
}

export function repositoriesWithoutAFullBar(cwd: string, document: string): readonly string[] {
  const root = planRootOf(cwd);
  if (root === undefined) return [];
  const resolvedOf = (named: NamedRepository) => (named.kind === "resolved" ? [named.repository] : []);
  const covered = new Set(fullBarReadingOf(document).lines.flatMap(({ repository }) => resolvedOf(repositoryNamedBy(root, repository))));
  const touched = new Set(sliceBlocksIn(document).flatMap(({ text }) => resolvedOf(namedRepositoryOf(root, text))));
  return [...touched].filter((repository) => !covered.has(repository));
}

export function runRestorePlan(cwd: string, sessionId: string, digest: string, root?: string): number {
  if (!isValidPlanDigest(digest)) throw new PlanFailure("restore-plan requires one lowercase SHA-256 digest");
  const stateFile = store.armableStateFileFor(cwd);
  const paths = planPaths(stateFile, digest);
  const planRoot = planRootOf(cwd, root);
  return store.withLock(stateFile, sessionId, () => {
    store.refuseGateWritesByAForeignSession(stateFile, sessionId);
    store.refuseAParkedPlanOfAnotherSession(stateFile, sessionId);
    const approval = store.readValue(stateFile, "plan_approval");
    if (approval === "approved" || approval === "pending") throw new PlanFailure("restore-plan is refused: this repository already holds a plan");
    if (approval === "cancelled" || existsSync(paths.cancelledFile)) {
      throw new PlanFailure("restore-plan is refused: the operator abandoned this plan; publish it again through the approval gate");
    }
    if (!store.isPrivateRegularFile(paths.approvedFile)) {
      throw new PlanFailure("restore-plan is refused: no plan with this digest was ever approved here; publish it through the approval gate");
    }
    const snapshot = privatePlanText(paths.approvedFile, "the approved snapshot");
    if (store.sha256Hex(snapshot) !== digest) throw new PlanFailure("restore-plan is refused: the approved snapshot no longer hashes to its digest");
    refuseASliceOutsideItsRepository("restore-plan", snapshot, planRoot);
    const current = operationalPlanToRestore(paths, snapshot);
    ensurePlanDirectory(paths);
    const currentDigest = writeOperationalPlan(paths, current, ".restored.");
    const arming = transitions.armPlan();
    store.writeStatePairs(
      stateFile,
      [
        `mode=${arming.mode}`,
        `active_slice=${arming.active_slice}`,
        `verify_green=${arming.verify_green}`,
        "plan_approval=approved",
        `plan_approval_digest=${digest}`,
        `plan_approval_session=${sessionId}`,
        `plan_snapshot_file=${paths.approvedFile}`,
        `plan_current_file=${paths.currentFile}`,
        "plan_revision=0",
        `plan_current_digest=${currentDigest}`,
        ...planRootPairOf(planRoot),
      ],
      sessionId,
      [...PRESENTED_PLAN_KEYS, "plan_child_digest"],
    );
    store.logEvent({ event: "plan-restored", session: sessionId, command: digest });
    return 0;
  });
}

function operationalPlanToRestore(paths: PlanPaths, snapshot: string): string {
  if (!store.isPrivateRegularFile(paths.currentFile) || !store.isPrivateRegularFile(paths.currentDigestFile)) return snapshot;
  const kept = readFileSync(paths.currentFile, "utf8");
  const recorded = readFileSync(paths.currentDigestFile, "utf8").trim();
  return kept.startsWith(snapshot) && store.sha256Hex(kept) === recorded ? kept : snapshot;
}

/**
 * The repositories a plan touches beside its planning root: each slice's Repo, or, for a roadmap
 * whose children carry no slices yet, every repository its children's Repo lines name.
 */
export function repositoriesOfPlan(document: string, root: string): readonly string[] {
  const planning = store.gitTopLevelOf(root);
  return workedRepositoriesOf(document, root).filter((repository) => repository !== planning);
}

export function workedRepositoriesOf(document: string, root: string): readonly string[] {
  const repositories = new Set<string>();
  const slices = sliceBlocksIn(document);
  for (const { label, text } of slices) {
    const named = namedRepositoryOf(root, text);
    if (named.kind === "unresolved") throw new PlanFailure(`slice ${label}: ${named.reason}`);
    repositories.add(named.repository);
  }
  if (slices.length === 0) {
    for (const field of childRepoFieldsIn(document)) {
      const named = repositoryNamedBy(root, field);
      if (named.kind === "unresolved") throw new PlanFailure(`a child's ${named.reason.replace(/^its /u, "")}`);
      repositories.add(named.repository);
    }
  }
  return [...repositories];
}

export type FolderPlan =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "disagreeing"; digests: readonly string[] }>
  | Readonly<{ kind: "held"; anchor: string; repositories: readonly string[] }>;

export function plannedFromFolderOf(folder: string, owner: string): FolderPlan {
  const root = realpathSync(folder);
  const holding = store.stateFilesWhere(
    (content) =>
      store.stateValue(content, "plan_root") === root &&
      store.stateValue(content, "plan_approval_session") === owner &&
      ["pending", "approved"].includes(store.stateValue(content, "plan_approval")),
  );
  const [first] = holding;
  if (first === undefined) return { kind: "none" };
  const digests = [...new Set(holding.map((stateFile) => store.readValue(stateFile, "plan_approval_digest") ?? ""))];
  if (digests.length > 1) return { kind: "disagreeing", digests };
  const digest = digests[0] ?? "";
  if (!isValidPlanDigest(digest)) throw new PlanFailure(`the plan held from ${folder} has no valid digest`);
  const paths = planPaths(first, digest);
  const snapshot = store.readValue(first, "plan_approval") === "approved" ? paths.approvedFile : paths.presentedFile;
  const repositories = repositoriesOfPlan(privatePlanText(snapshot, "the immutable snapshot"), root);
  const anchor = repositories.find((repository) => holding.includes(store.stateFileFor(repository)));
  if (anchor === undefined) throw new PlanFailure(`no repository the plan held from ${folder} names holds it`);
  return { kind: "held", anchor, repositories };
}

function byteIdentical(leftFile: string, rightFile: string): boolean {
  return readFileSync(leftFile).equals(readFileSync(rightFile));
}

function writePresentedSnapshot(paths: PlanPaths, document: string): void {
  if (!existsSync(paths.presentedFile)) {
    store.writeFileAtomically(paths.dir, paths.presentedFile, document, ".snapshot.");
    return;
  }
  if (!store.isPrivateRegularFile(paths.presentedFile)) {
    throw new PlanFailure("presented snapshot is not a private regular file");
  }
  if (readFileSync(paths.presentedFile, "utf8") !== document) {
    throw new PlanFailure("presented snapshot content disagrees with its approval digest");
  }
}

function promotePresentedSnapshot(paths: PlanPaths, promotedLabel: string): void {
  if (!existsSync(paths.approvedFile)) {
    renameSync(paths.presentedFile, paths.approvedFile);
    return;
  }
  if (!store.isPrivateRegularFile(paths.approvedFile)) {
    throw new PlanFailure("approved snapshot is not a private regular file");
  }
  if (!byteIdentical(paths.presentedFile, paths.approvedFile)) {
    throw new PlanFailure(`approved snapshot content disagrees with ${promotedLabel}`);
  }
  rmSync(paths.presentedFile, { force: true });
}

function privatePlanText(file: string, label: string): string {
  if (!store.isPrivateRegularFile(file)) throw new PlanFailure(`${label} is missing or unsafe: ${file}`);
  return readFileSync(file, "utf8");
}

export function refuseReplacingAHeldPlanWhileASliceIsActive(cwd: string, verb: string): void {
  const stateFile = store.stateFileFor(cwd);
  const approval = store.readValue(stateFile, "plan_approval");
  if (approval === undefined || approval === "cancelled") return;
  const activeSlice = store.readValue(stateFile, "active_slice") ?? "none";
  if (activeSlice !== "none") {
    throw new PlanFailure(`${verb} is refused while ${activeSlice} is active; close or abandon the active slice first`);
  }
}

export const EXECUTION_AMENDMENT_HEADING = "Execution amendment";
export const PLAN_MODE_FEEDBACK_HEADING = "Plan Mode feedback";
const AMENDMENT_SECTION_START = new RegExp(`^(?=## (?:${EXECUTION_AMENDMENT_HEADING}|${PLAN_MODE_FEEDBACK_HEADING}) — \\S+$)`, "mu");

function amendmentShapeFor(approval: string | undefined): { heading: string; classification: string } {
  if (approval === "approved") return { heading: EXECUTION_AMENDMENT_HEADING, classification: "in-scope" };
  if (approval === "pending") return { heading: PLAN_MODE_FEEDBACK_HEADING, classification: "feedback" };
  throw new PlanFailure("amendments require a pending or approved plan");
}

const VERIFY_CHECK_TOKENS = ["failing-check:", "Verify-exception:"] as const;
const THE_FIELD_ONLY_A_SLICE_BLOCK_CARRIES = "Depends-on";
const MARKDOWN_LIST_OR_HEADING = /^[\s>]*(?:#{1,6}\s+)?(?:[-*+]\s+|\d+[.)]\s+)?(?:\[[ xX]\]\s+)?/;
const MARKDOWN_EMPHASIS = /^[*_]{1,3}/;
const SLICE_LABEL = /^(S\d+|Slice\s+\d+)(?:\s+[A-Z]{2,})*(?:\s*\([^)]*\))?\s*[—–:-]/;
export const MARKDOWN_HEADING = /^[\s>]*(#{1,6})\s+/;

const FIRST_PLAN_KEYS_TO_DROP = [...SLICE_LEDGER_KEYS, ANNOUNCED_STEP_KEY];

/**
 * What every publishing verb refuses, read without writing: the check that runs before the operator is asked to approve.
 * A roadmap's child is compared with no earlier version, because the plan held here is another change's.
 */
export function checkPlan(cwd: string, document: string): readonly DecidedRow[] {
  if (document.length === 0) throw new PlanFailure("check-plan requires a non-empty plan document");
  refuseASliceNamingNoCheck("check-plan", document);
  refuseASliceOutsideItsRepository("check-plan", document, planRootOf(cwd));
  refuseAnUnreadableFullBar("check-plan", document, planRootOf(cwd));
  const stateFile = store.stateFileFor(cwd);
  const underARoadmap = (store.readValue(stateFile, "roadmap") ?? "none") !== "none";
  const comparable = holdsAPlan(stateFile) && !underARoadmap;
  if (comparable && sliceLedgerHoldsAnySlice(stateFile)) {
    const held = heldPlanOf(cwd);
    if (held.kind === "held") refuseRedefiningAStartedOrClosedSlice(stateFile, "check-plan", document, held.current);
  }
  const { currentFile } = planPaths(stateFile, store.readValue(stateFile, "plan_approval_digest") ?? "");
  const earlier = comparable ? versionToKeep(stateFile, currentFile) : undefined;
  const planRoot = planRootOf(cwd, ".");
  refuseARepeatedWholeSuite("check-plan", document, planRoot, earlierPlanOf({ stateFile, planRoot, document, held: earlier }));
  return refuseALostDecision("check-plan", document, earlier);
}

function versionToKeep(stateFile: string, currentFile: string): string | undefined {
  const holdsAChildPlan = store.readValue(stateFile, "plan_child_digest") !== undefined;
  return holdsAChildPlan || !store.isPrivateRegularFile(currentFile) ? undefined : readFileSync(currentFile, "utf8");
}

export function refuseALostDecision(verb: string, document: string, before?: string): readonly DecidedRow[] {
  const reading = decidedReadingOf(document);
  const lost = before === undefined ? [] : rowsLostSince(decidedReadingOf(before), reading);
  const refusals = [
    ...reading.refusals,
    ...lost.map((id) => `${id} was in the plan held here and is gone; keep its row and, if the operator dropped it, write dropped: "<their words>"`),
  ];
  if (refusals.length === 0) return reading.rows;
  const anotherChange = lost.length === 0 ? "" : "; if this plan is another change, close the held one first with oso-state close";
  throw new PlanFailure(`${verb} is refused: ${[...new Set(refusals)].join("; ")}${anotherChange}`);
}

function sectionsOf(document: string): readonly string[] {
  return withoutFencedLines(document).split(AMENDMENT_SECTION_START);
}

export function decidedReadingOf(document: string): DecidedReading {
  const sections = sectionsOf(document).map((text) => ({ text, slices: sliceBlocksIn(text) }));
  const slices = new Set(sliceBlocksIn(document).map(({ label }) => `S${/\d+$/u.exec(label)![0]}`));
  return readDecidedRows(sections, slices);
}

function holdsAPlan(stateFile: string): boolean {
  const approval = store.readValue(stateFile, "plan_approval");
  return approval !== undefined && approval !== "cancelled";
}

function sliceLedgerHoldsAnySlice(stateFile: string): boolean {
  return startedSlicesOf(stateFile).length > 0 || closedSlicesOf(stateFile).length > 0;
}

function withoutLineTrailingSpace(text: string): string {
  return text.split("\n").map((line) => line.trimEnd()).join("\n").trim();
}

function refuseRedefiningAStartedOrClosedSlice(stateFile: string, verb: string, incoming: string, effective: string, named?: string): void {
  const closed = closedSlicesOf(stateFile).map(({ slice }) => slice);
  const started = startedSlicesOf(stateFile);
  const guarded = [...new Set([...closed, ...started])];
  const stateOf = (slice: string): string => (closed.includes(slice) ? "closed" : "started");
  const namedGuard = named === undefined ? undefined : guarded.find((slice) => namesTheSameSlice(named, slice));
  if (namedGuard !== undefined) throw new PlanFailure(refusalForGuardedSlice(verb, namedGuard, stateOf(namedGuard)));
  for (const block of sliceBlocksIn(incoming)) {
    const guard = guarded.find((slice) => namesTheSameSlice(block.label, slice));
    if (guard === undefined) continue;
    const before = approvedSliceText(effective, guard);
    if (before === undefined || withoutLineTrailingSpace(before) !== withoutLineTrailingSpace(block.text)) {
      throw new PlanFailure(refusalForGuardedSlice(verb, guard, stateOf(guard)));
    }
  }
}

function refusalForGuardedSlice(verb: string, slice: string, state: string): string {
  const way = state === "closed" ? "a closed slice is never redefined; add a new slice instead" : `reopen it first with oso-state reopen-slice ${slice}`;
  return `${verb} is refused: slice ${slice} is ${state}, so its definition cannot change; ${way}`;
}

export function plannedSliceCountOf(cwd: string): number {
  const held = heldPlanOf(cwd);
  if (held.kind === "none") return 0;
  return plannedStepsIn(held.current).length;
}

export type PlannedStep = Readonly<{ slice: string; title: string }>;

export function plannedStepsIn(document: string): readonly PlannedStep[] {
  const titles = new Map<string, string>();
  for (const { label, text } of sliceBlocksIn(document)) {
    const slice = label.replace(/^\D+/u, "S");
    titles.set(slice, sliceTitleIn(text) || (titles.get(slice) ?? ""));
  }
  return [...titles].map(([slice, title]) => ({ slice, title }));
}

function sliceTitleIn(sliceText: string): string {
  const [header = ""] = sliceText.split("\n");
  return undecorated(header).replace(SLICE_LABEL, "").replaceAll("`", "").replace(/[*_.\s]+$/u, "").trim();
}

type SliceBlock = Readonly<{ label: string; text: string }>;
type OpenSlice = { label: string; boundaryLevel: number; lines: string[] };

function refuseASliceNamingNoCheck(verb: string, document: string): void {
  const uncheckedSlice = firstSliceNamingNoCheck(document);
  if (uncheckedSlice === undefined) return;
  throw new PlanFailure(
    `${verb} requires slice ${uncheckedSlice} to name ${VERIFY_CHECK_TOKENS.join(" or ")} on its Verify line`,
  );
}

function firstSliceNamingNoCheck(document: string): string | undefined {
  return sliceBlocksIn(document).find(({ text }) => !namesAVerifyCheck(text))?.label;
}

function sliceBlocksIn(document: string): SliceBlock[] {
  const opened: OpenSlice[] = [];
  let current: OpenSlice | undefined;
  let currentHeadingLevel: number | undefined;
  for (const line of document.split("\n")) {
    const label = sliceLabelOpening(line);
    if (label !== undefined) {
      const headingLevel = headingLevelOf(line);
      current = {
        label,
        boundaryLevel: headingLevel ?? currentHeadingLevel ?? 6,
        lines: [line],
      };
      opened.push(current);
      if (headingLevel !== undefined) currentHeadingLevel = headingLevel;
      continue;
    }
    const headingLevel = headingLevelOf(line);
    if (current !== undefined && headingLevel !== undefined && headingLevel <= current.boundaryLevel) current = undefined;
    current?.lines.push(line);
    if (headingLevel !== undefined) currentHeadingLevel = headingLevel;
  }
  return opened
    .map(({ label, lines }) => ({ label, text: lines.join("\n") }))
    .filter(({ text }) => text.includes(THE_FIELD_ONLY_A_SLICE_BLOCK_CARRIES));
}

function headingLevelOf(line: string): number | undefined {
  const heading = MARKDOWN_HEADING.exec(line);
  return heading === null ? undefined : heading[1]?.length;
}

export function sliceLabelOpening(line: string): string | undefined {
  return SLICE_LABEL.exec(undecorated(line))?.[1];
}

function undecorated(line: string): string {
  return line.replace(MARKDOWN_LIST_OR_HEADING, "").replace(MARKDOWN_EMPHASIS, "");
}

export function approvedSliceText(document: string, slice: string): string | undefined {
  return sliceBlocksIn(document).filter(({ label }) => namesTheSameSlice(label, slice)).at(-1)?.text;
}

export function sliceTextsOf(document: string): readonly string[] {
  return sliceBlocksIn(document).map(({ text }) => text);
}

const CHILD_REPO_LINE = /^[\s>*_-]*Repo\**\s*:\**\s*(.+)$/gmu;
const HIGH_RISK = /^[*_`\s]*high\b/iu;
const SLICE_FIELD = /^[\s>*_-]*(Goal|Files|Verify|Depends-on|Risk|Repo)\s*:/u;

export function sliceFieldCountOf(sliceText: string, name: "Files" | "Verify"): number {
  return sliceText.split("\n").filter((line) => SLICE_FIELD.exec(line)?.[1] === name).length;
}

export function sliceFieldOf(sliceText: string, name: "Files" | "Verify" | "Risk" | "Repo"): string | undefined {
  const lines: string[] = [];
  let inside = false;
  for (const line of sliceText.split("\n")) {
    const field = SLICE_FIELD.exec(line)?.[1];
    if (field !== undefined) inside = field === name;
    if (inside) lines.push(line.trim());
  }
  if (lines.length === 0) return undefined;
  return lines.join(" ").replace(/^[^:]*:/u, "").trim();
}

export function namesTheSameSlice(label: string, slice: string): boolean {
  if (label === slice) return true;
  if (isDecidedRowId(label)) return false;
  const number = /\d+$/.exec(label)?.[0];
  return number !== undefined && (slice === number || slice === `S${number}`);
}

function namesAVerifyCheck(blockText: string): boolean {
  const lowered = blockText.toLowerCase();
  return VERIFY_CHECK_TOKENS.some((token) => lowered.includes(token.toLowerCase()));
}
