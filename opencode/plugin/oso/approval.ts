import {
  GatesOwnedElsewhereError,
  heldPlanOf,
  isInsideGitRepository,
  PlanApprovalError,
  planDeltaDigestOf,
  PlanDeltaError,
  planDeltaOf,
  planDeltaSummaryOf,
  PlanFailure,
  plannedFromFolderOf,
  presentedPlanOf,
  refuseReplacingAHeldPlanWhileASliceIsActive,
  repositoriesOfPlan,
  renderPlanDelta,
  runApprovePlan,
  runCancelApprovedPlan,
  runCancelPlan,
  runCapturePlan,
  runPresentPlan,
  runSupersedePlan,
  sha256Hex,
  type HeldPlan,
} from "@oso-code/core";
import { deriveRootId } from "./identity.ts";
import { foreignPlanMessage, hostSessionOf, isForeignToPlan, recordHostSession } from "./ownership.ts";
import { approvedPlanFor } from "./plan-state.ts";
import { DIRECT_CALL, type OsoTool, type OsoToolContext, type ToolHost } from "./tool.ts";
import { messageOf } from "./tool.ts";

export const PLAN_APPROVAL_TOOL_ID = "oso_plan_approve";
export const PLAN_CANCEL_TOOL_ID = "oso_plan_cancel";

export function planApprovalTool(host: ToolHost): OsoTool {
  return {
    name: PLAN_APPROVAL_TOOL_ID,
    description: "The approval gate for the oso-code plan mode's phases 1 through 5. Deliver the complete phase-5"
      + " document as turn-ending plain text first, then call this tool in a later turn carrying those exact bytes."
      + " The operator's answer to the authorization prompt this raises IS the approval: a grant records the"
      + " approved plan and opens the amendment lane against it, and a refusal comes back as an error approving"
      + " nothing — the presentation captured before the prompt stays on disk unpromoted, so this repository is"
      + " left exactly as unapproved as it was. Nothing this session says or writes can stand in for that answer,"
      + " and no earlier grant carries over to a later call. When a plan is already held and you pass a changed"
      + " document, the first call returns the delta the harness computed and changes no plan state. Relay that"
      + " delta as turn-ending text. Then, once the operator's next message opens a later turn, call again with"
      + " the identical plan to raise the authorization prompt. The grant binds the digest of the full new document.",
    input: {
      type: "object",
      properties: {
        plan: {
          type: "string",
          description: "The complete phase-5 document, byte for byte as the operator just read it.",
        },
      },
      required: ["plan"],
    },
    options: DIRECT_CALL,
    execute: async (input, call) => approveOnOperatorGrant(host, planDocumentOf(input), call),
  };
}

export function planCancelTool(host: ToolHost): OsoTool {
  return {
    name: PLAN_CANCEL_TOOL_ID,
    description: "Abandons the approved plan this repository is executing, in every repository its slices name, at the operator's explicit request and"
      + " never on your own reading of one. The operator's answer to the authorization prompt this raises IS the"
      + " abandonment. A grant writes mode=plan, active_slice=none, verify_green=false and plan_approval=cancelled,"
      + " which closes the edit and commit gates and leaves nothing for the amendment lane to amend; the approved"
      + " document, the run's own markers and every other state key are left exactly as they stand. Call it only"
      + " when the operator asks to abandon the plan, never to unstick a denied tool call.",
    input: { type: "object", properties: {}, required: [] },
    options: DIRECT_CALL,
    execute: async (_input, call) => cancelOnOperatorGrant(host, call),
  };
}

type ToolResult = Awaited<ReturnType<OsoTool["execute"]>>;

type PlanPresentation = Readonly<{
  host: ToolHost;
  call: OsoToolContext;
  directory: string;
  owner: string;
  digest: string;
  plan: string;
  targets: readonly string[];
}>;

type HeldDocument = Extract<HeldPlan, { kind: "held" }>;

type HeldReading =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "unreadable"; cause: string }>
  | Readonly<{ kind: "held"; anchor: string; plan: HeldDocument; previous: readonly string[] }>;

function refuseAForeignSession(call: OsoToolContext, directory: string, toolId: string): void {
  if (isForeignToPlan(call.sessionID, directory)) {
    throw new Error(`${toolId} raised no prompt: ${foreignPlanMessage(hostSessionOf(directory))}`);
  }
}

async function approveOnOperatorGrant(host: ToolHost, plan: string, call: OsoToolContext): Promise<ToolResult> {
  const directory = await host.directoryOf(call.sessionID);
  refuseAForeignSession(call, directory, PLAN_APPROVAL_TOOL_ID);
  const owner = deriveRootId(directory);
  const presentation = { host, call, directory, owner, digest: sha256Hex(plan), plan, targets: repositoriesToHold(directory, plan) };
  const held = heldPlanReadingOf(directory, owner);
  if (held.kind === "unreadable") return approveTheWholePlan(presentation, held.cause);
  if (held.kind === "none") return approveTheWholePlan(presentation);
  if (held.plan.digest === presentation.digest) {
    return held.plan.approval === "approved" ? alreadyApproved(presentation) : approveTheWholePlan(presentation);
  }
  const operatorTurn = await operatorTurnOf(host, call);
  const presented = presentedPlanOf(held.anchor);
  if (presented?.digest !== presentation.digest || presented.base !== held.plan.digest) {
    return presentTheDelta(presentation, held, operatorTurn);
  }
  if (presented.turn === operatorTurn) {
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} returned the delta for this document earlier in this same operator turn.`
      + " Relay it to the operator as turn-ending plain text, wait for the operator's next message, and only then"
      + " call again with the identical plan.");
  }
  return supersedeOnOperatorGrant(presentation, held);
}

function repositoriesToHold(directory: string, plan: string): readonly string[] {
  let named: readonly string[];
  try {
    named = repositoriesOfPlan(plan, directory);
  } catch (err) {
    if (!(err instanceof PlanFailure)) throw err;
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} raised no prompt: ${err.message}`);
  }
  if (isInsideGitRepository(directory)) return [directory, ...named];
  if (named.length === 0) {
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} raised no prompt: the plan names no repository. ${directory} is no git`
      + " repository and is never armed, so a plan approved from it names each repository it changes on its slices' Repo.");
  }
  return named;
}

function heldPlanReadingOf(directory: string, owner: string): HeldReading {
  try {
    if (isInsideGitRepository(directory)) return heldIn(directory, (held) => previousRepositoriesOf(directory, held));
    const folder = plannedFromFolderOf(directory, owner);
    if (folder.kind === "none") return folder;
    if (folder.kind === "disagreeing") {
      throw new Error(`${PLAN_APPROVAL_TOOL_ID} cannot tell which plan ${directory} holds: the repositories planned from it`
        + ` hold different plans (${folder.digests.join(", ")}). Abandon the stale one in its repository first.`);
    }
    return heldIn(folder.anchor, () => folder.repositories);
  } catch (err) {
    if (!(err instanceof PlanFailure)) throw err;
    return { kind: "unreadable", cause: err.message };
  }
}

function heldIn(anchor: string, previousOf: (held: HeldDocument) => readonly string[]): HeldReading {
  const held = heldPlanOf(anchor);
  return held.kind === "none" ? held : { kind: "held", anchor, plan: held, previous: previousOf(held) };
}

async function operatorTurnOf(host: ToolHost, call: OsoToolContext): Promise<string> {
  const unresolved = (cause: string) =>
    new Error(`${PLAN_APPROVAL_TOOL_ID} cannot tell which operator message started this turn: ${cause}`);
  const messages = await host.session.context({ sessionID: call.sessionID }).catch((err: unknown) => {
    throw unresolved(`the host session API failed: ${messageOf(err)}`);
  });
  const calling = messages.findIndex((message) => message.id === call.messageID);
  if (calling === -1) throw unresolved(`the calling message ${call.messageID} is not in the session`);
  const operatorMessage = messages.slice(0, calling).filter((message) => message.type === "user").at(-1);
  if (operatorMessage === undefined) throw unresolved(`no operator message precedes the calling message ${call.messageID}`);
  return operatorMessage.id;
}

async function approveTheWholePlan(presentation: PlanPresentation, unavailableDelta?: string): Promise<ToolResult> {
  const { host, call, directory, owner, digest, plan, targets } = presentation;
  refuseReplacingWhereItLands(targets);
  const [home = directory, ...others] = targets;
  const elsewhere = targets.filter((one) => one !== directory);
  runCapturePlan(home, owner, digest, plan, directory);
  await askOperator(host, call, PLAN_APPROVAL_TOOL_ID, digest, { digest, characters: plan.length, ...(elsewhere.length > 0 ? { repositories: elsewhere } : {}) });
  promoteThePresentedPlan(home, owner, digest);
  publishInto(others, directory, owner, digest, plan);
  recordHostSession(targets, owner, call.sessionID);
  const granted = `The operator granted ${PLAN_APPROVAL_TOOL_ID} for the plan document whose digest is ${digest}.`
    + ` Execution may begin against that exact document, and the operational plan is amendable under ${owner}.`
    + publishedNote(elsewhere);
  const metadata = { digest, owner, session: call.sessionID };
  if (unavailableDelta === undefined) return { content: granted, metadata };
  return {
    content: `The plan delta was unavailable, so the whole plan went to the operator instead: ${unavailableDelta}.`
      + ` Tell the operator the delta was unavailable and why. ${granted}`,
    metadata: { ...metadata, deltaUnavailable: unavailableDelta },
  };
}

function alreadyApproved({ call, directory, owner, digest, plan, targets }: PlanPresentation): ToolResult {
  const missing = targets.filter((repository) => !holdsApproved(repository, digest));
  publishInto(missing, directory, owner, digest, plan);
  const repaired = missing.length === 0
    ? " approved plan, so nothing changed."
    : ` approved plan; the grant it already carries was published into ${missing.join(", ")}, which lacked it.`;
  return {
    content: `${PLAN_APPROVAL_TOOL_ID} raised no prompt: the plan document whose digest is ${digest} is already the${repaired}`,
    metadata: { digest, owner, session: call.sessionID },
  };
}

async function presentTheDelta(
  presentation: PlanPresentation,
  { anchor, plan: held }: Extract<HeldReading, { kind: "held" }>,
  operatorTurn: string,
): Promise<ToolResult> {
  const delta = deltaAgainst(held, presentation.plan);
  recordThePresentation(presentation, anchor, operatorTurn);
  const metadata = { step: "delta", digest: presentation.digest, base: held.digest, ...deltaMetadataOf(delta) };
  const callAgain = `Then, once the operator's next message opens a LATER turn, call ${PLAN_APPROVAL_TOOL_ID} again`
    + ` with the identical plan bytes. This call changed no plan state, and the held plan whose digest is`
    + ` ${held.digest} stays in force.`;
  if (delta.kind === "unavailable") {
    return {
      content: `${PLAN_APPROVAL_TOOL_ID} raised no prompt: a plan is already held, but the delta could not be`
        + ` computed: ${delta.cause}. The operator already has the whole plan as your own turn-ending text, so tell`
        + " them the delta was unavailable and why, and that confirming will approve the whole new document."
        + ` ${callAgain}`,
      metadata,
    };
  }
  return {
    content: `${PLAN_APPROVAL_TOOL_ID} raised no prompt: a plan is already held, so this call returns the delta the`
      + ` harness computed. Relay the delta below to the operator VERBATIM as turn-ending plain text. ${callAgain}`
      + `\n\n${delta.text}`,
    metadata,
  };
}

async function supersedeOnOperatorGrant(
  presentation: PlanPresentation,
  { anchor, plan: held, previous }: Extract<HeldReading, { kind: "held" }>,
): Promise<ToolResult> {
  const { host, call, directory, owner, digest, plan, targets } = presentation;
  refuseReplacingWhereItLands(targets);
  const delta = deltaAgainst(held, plan);
  const summary = delta.kind === "computed" ? { summary: delta.summary } : {};
  await askOperator(host, call, PLAN_APPROVAL_TOOL_ID, digest, {
    digest,
    characters: plan.length,
    base: held.digest,
    ...deltaMetadataOf(delta),
    ...summary,
  });
  abandonIn(previous.filter((repository) => !targets.includes(repository)), owner, held.digest);
  if (targets.includes(anchor)) supersedeTheHeldPlan(anchor, owner, digest);
  else if (held.approval === "pending") withdrawThePendingPlan(anchor, owner, held.digest);
  const others = targets.filter((repository) => repository !== anchor);
  publishInto(others, directory, owner, digest, plan);
  recordHostSession(targets, owner, call.sessionID);
  const through = delta.kind === "computed"
    ? `through the delta whose digest is ${delta.digest}`
    : `with no delta digest, because the delta could not be computed: ${delta.cause}`;
  return {
    content: `The operator granted ${PLAN_APPROVAL_TOOL_ID} for the plan document whose digest is ${digest}, over`
      + ` the base plan whose digest is ${held.digest}, ${through}. The new document superseded the previous plan,`
      + " whose snapshot stays on disk as history, and the operational plan is amendable under"
      + ` ${owner}. Update the Engram oso/{change}/plan topic with the new document.${publishedNote(others)}`,
    metadata: { digest, owner, session: call.sessionID, base: held.digest, ...deltaMetadataOf(delta) },
  };
}

type DeltaReading =
  | Readonly<{ kind: "computed"; text: string; digest: string; summary: string }>
  | Readonly<{ kind: "unavailable"; cause: string }>;

function deltaAgainst(held: HeldDocument, plan: string): DeltaReading {
  try {
    const delta = planDeltaOf({ base: held.document, next: plan, current: held.current });
    return {
      kind: "computed",
      text: renderPlanDelta(delta),
      digest: planDeltaDigestOf(delta),
      summary: planDeltaSummaryOf(delta),
    };
  } catch (err) {
    if (!(err instanceof PlanDeltaError)) throw err;
    return { kind: "unavailable", cause: err.message };
  }
}

function deltaMetadataOf(delta: DeltaReading): Readonly<{ deltaDigest: string } | { deltaUnavailable: string }> {
  return delta.kind === "computed" ? { deltaDigest: delta.digest } : { deltaUnavailable: delta.cause };
}

async function cancelOnOperatorGrant(host: ToolHost, call: OsoToolContext): Promise<ToolResult> {
  const directory = await host.directoryOf(call.sessionID);
  refuseAForeignSession(call, directory, PLAN_CANCEL_TOOL_ID);
  const owner = deriveRootId(directory);
  const held = heldPlanReadingOf(directory, owner);
  if (held.kind === "unreadable") throw new Error(`${PLAN_CANCEL_TOOL_ID} cannot read the held plan: ${held.cause}`);
  const anchor = held.kind === "held" ? held.anchor : directory;
  const approved = approvedPlanFor(anchor, owner);
  if (approved.kind !== "approved") {
    throw new Error(`${PLAN_CANCEL_TOOL_ID} has no approved plan to abandon: ${approved.detail}`);
  }
  const others = held.kind === "held" ? held.previous.filter((repository) => repository !== anchor) : [];
  const elsewhere = anchor === directory ? others : [anchor, ...others];
  await askOperator(host, call, PLAN_CANCEL_TOOL_ID, approved.digest, { digest: approved.digest, ...(elsewhere.length > 0 ? { repositories: elsewhere } : {}) });
  const abandoned = abandonIn(others, owner, approved.digest);
  abandonTheApprovedPlan(anchor, owner, approved.digest);
  const reached = anchor === directory ? abandoned : [anchor, ...abandoned];
  return {
    content: `The operator granted ${PLAN_CANCEL_TOOL_ID} for the approved plan whose digest is ${approved.digest}.`
      + " Its state now reads plan_approval=cancelled beside the disarmed triple, so no slice is armed, no commit"
      + " passes the green gate and no amendment lands; the approved document itself is untouched."
      + (reached.length === 0 ? "" : ` The same abandonment was recorded in ${reached.join(", ")}.`),
    metadata: { digest: approved.digest, session: call.sessionID },
  };
}

function askOperator(
  host: ToolHost,
  call: OsoToolContext,
  action: string,
  digest: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  return host.permission.assert({
    sessionID: call.sessionID,
    agent: call.agent,
    action,
    resources: [digest],
    metadata,
    source: { type: "tool", messageID: call.messageID, id: call.id },
  });
}

function promoteThePresentedPlan(directory: string, owner: string, digest: string): void {
  try {
    runApprovePlan(directory, owner, digest);
  } catch (err) {
    if (!(err instanceof PlanApprovalError) && !(err instanceof PlanFailure)) throw err;
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} did not record the operator's approval: ${err.message}`);
  }
}

function recordThePresentation({ owner, digest, plan }: PlanPresentation, anchor: string, operatorTurn: string): void {
  try {
    runPresentPlan(anchor, owner, digest, plan, operatorTurn);
  } catch (err) {
    if (!(err instanceof PlanFailure) && !(err instanceof GatesOwnedElsewhereError)) throw err;
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} did not present the changed plan: ${err.message}`);
  }
}

function supersedeTheHeldPlan(directory: string, owner: string, digest: string): void {
  try {
    runSupersedePlan(directory, owner, digest);
  } catch (err) {
    if (!(err instanceof PlanFailure) && !(err instanceof GatesOwnedElsewhereError)) throw err;
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} did not record the operator's approval: ${err.message}`);
  }
}

function abandonTheApprovedPlan(directory: string, owner: string, digest: string): void {
  try {
    runCancelApprovedPlan(directory, owner, digest);
  } catch (err) {
    if (!(err instanceof PlanApprovalError) && !(err instanceof GatesOwnedElsewhereError)) throw err;
    throw new Error(`${PLAN_CANCEL_TOOL_ID} did not abandon the plan: ${err.message}`);
  }
}

function withdrawThePendingPlan(repository: string, owner: string, digest: string): void {
  try {
    runCancelPlan(repository, owner, digest);
  } catch (err) {
    if (!(err instanceof PlanApprovalError)) throw err;
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} could not withdraw the pending plan from ${repository}: ${err.message}`);
  }
}

function refuseReplacingWhereItLands(targets: readonly string[]): void {
  for (const repository of targets) refuseReplacingAHeldPlanWhileASliceIsActive(repository, PLAN_APPROVAL_TOOL_ID);
}

function holdsApproved(repository: string, digest: string): boolean {
  try {
    const held = heldPlanOf(repository);
    return held.kind === "held" && held.approval === "approved" && held.digest === digest;
  } catch (err) {
    if (!(err instanceof PlanFailure)) throw err;
    return false;
  }
}

function previousRepositoriesOf(directory: string, held: HeldDocument): readonly string[] {
  try {
    return repositoriesOfPlan(held.document, held.root ?? directory);
  } catch (err) {
    if (!(err instanceof PlanFailure)) throw err;
    return [];
  }
}

function abandonIn(repositories: readonly string[], owner: string, digest: string): readonly string[] {
  const holding = repositories.filter((one) => holdsApproved(one, digest));
  for (const repository of holding) abandonTheApprovedPlan(repository, owner, digest);
  return holding;
}

function publishInto(repositories: readonly string[], root: string, owner: string, digest: string, plan: string): void {
  for (const repository of repositories.filter((one) => !holdsApproved(one, digest))) {
    try {
      runCapturePlan(repository, owner, digest, plan, root);
      runApprovePlan(repository, owner, digest);
    } catch (err) {
      if (!(err instanceof PlanApprovalError) && !(err instanceof PlanFailure) && !(err instanceof GatesOwnedElsewhereError)) throw err;
      throw new Error(`${PLAN_APPROVAL_TOOL_ID} recorded the grant here but could not publish it into ${repository}: ${err.message}`);
    }
  }
}

function publishedNote(repositories: readonly string[]): string {
  return repositories.length === 0 ? "" : ` The same approval was published into ${repositories.join(", ")}.`;
}

function planDocumentOf(args: unknown): string {
  const plan = (args as { plan?: unknown } | null | undefined)?.plan;
  if (typeof plan !== "string" || plan.trim() === "") {
    throw new Error(`${PLAN_APPROVAL_TOOL_ID} needs the plan document it is asking the operator to approve`);
  }
  return plan;
}
