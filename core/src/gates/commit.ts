import { existsSync } from "node:fs";
import type { GateOutcome } from "../hosts/envelope.ts";
import { ALLOWED } from "../hosts/envelope.ts";
import { commitDirectoriesOf, physicalPathOf, thinCommitLineRefusal } from "./thin-commit-line.ts";
import { gitVerb, isFedByXargs, isGitCall, isResidueCall, type LexedCommand } from "../shell/lexed-command.ts";
import { lineVerdict, type LexerVerdict } from "../shell/line-verdict.ts";
import {
  allowedWithResidueCounted,
  armedFlowOwnedBy,
  denied,
  deniedForMissingLiveAuto,
  displacedMessage,
  displacingSession,
  hookSessionId,
  sessionStateFor,
  stateValue,
  type GateDefinition,
  type GateRequest,
} from "./preflight.ts";
import { commandsWithTheirDirectory } from "../shell/working-directory.ts";
import { isInsideGitRepository, resumeHoldRefusal } from "../state/store.ts";
import { receiptGovernsSlice, type ThinCommitPlace, thinCommitRefusal, workingTreeOf } from "../verdict/green-receipt.ts";
import { RETIRED_MODES } from "../state/known-keys.ts";

type CommitJudgement = "gated" | "residue";

const COMMIT_SUBJECTS = ["git"];
const GATED_GIT_VERBS = new Set([
  "commit", "commit-tree", "update-ref", "filter-branch", "replace", "fast-import",
]);
const READ_ONLY_GIT_OPTIONS = new Set(["commit:--dry-run", "commit:-h", "commit:--help", "replace:-l"]);

const PLAN_REMEDY = "oso-code: the session verify is not green. Arm the slice and run oso-state verify until its receipt is green, then retry the commit.";

export const COMMIT_GATE: GateDefinition = {
  gate: "commit",
  errorSubject: "the commit gate",
  judge: judgeCommit,
};

export function untilGreenMessage(stateContent: string): string {
  const mode = stateValue(stateContent, "mode");
  if (!RETIRED_MODES.has(mode)) return PLAN_REMEDY;
  return `oso-code: this repository's state was armed by the retired ${mode} mode, which nothing finishes any more; run oso-state close to release it, then retry the commit.`;
}

function isThinExecution(stateContent: string): boolean {
  return stateValue(stateContent, "mode") === "plan" && stateValue(stateContent, "execution") === "thin";
}

export function receiptGovernsCommit(cwd: string, stateContent: string): boolean {
  if (!isThinExecution(stateContent)) return false;
  const slice = stateValue(stateContent, "active_slice");
  return receiptGovernsSlice(cwd, slice === "" || slice === "none" ? undefined : slice);
}

export function thinPlaceOf(stateFile: string, stateContent: string, session: string, tree: string | undefined): ThinCommitPlace {
  const slice = stateValue(stateContent, "active_slice");
  return { stateFile, session, slice: slice === "" || slice === "none" ? undefined : slice, tree };
}

export function verifyIsGreen(stateContent: string): boolean {
  return stateValue(stateContent, "verify_green") === "true";
}

function judgeCommit({ envelope }: GateRequest): GateOutcome {
  const destinations = commitDestinationsIn(envelope.commandLine, envelope.cwd);
  if (destinations.size === 0) destinations.set(envelope.cwd, { refusals: [] });
  for (const [directory, { refusals }] of destinations) {
    const outcome = judgeCommitAt(envelope, directory, refusals);
    if (outcome.verdict.kind !== "allow" || (outcome.events?.length ?? 0) > 0) return outcome;
  }
  return ALLOWED;
}

function judgeCommitAt(envelope: GateRequest["envelope"], directory: string, callRefusals: readonly string[]): GateOutcome {
  const state = sessionStateFor("commit", envelope, directory);
  if (state.kind === "settled") return commitWithoutState(envelope, state.outcome, state.absentStateFile);
  const { session, stateFile, content } = state;
  const verdict = lineVerdict<CommitJudgement>(envelope.commandLine, judgeCommitLine);
  const displacer = displacingSession(content, session);
  if (displacer !== undefined && verdict === "gated") {
    return denied({ gate: "commit", message: displacedMessage(displacer), event: "commit-denied", session, detail: envelope.commandLine });
  }
  if (!armedFlowOwnedBy(content, session)) return ALLOWED;
  if (verdict === "clear") return ALLOWED;
  const held = verdict === "gated" ? resumeHoldRefusal(stateFile) : undefined;
  if (held !== undefined) return denied({ gate: "commit", message: `oso-code: ${held}.`, event: "commit-denied", session, detail: envelope.commandLine });
  if (receiptGovernsCommit(directory, content)) {
    const refusal = callRefusals[0] ?? thinCommitRefusal(directory, thinPlaceOf(stateFile, content, session, workingTreeOf(directory)));
    if (refusal === undefined) return ALLOWED;
    if (verdict === "residue" || verdict === "unread") return allowedWithResidueCounted(session, envelope.commandLine);
    return denied({ gate: "commit", message: `oso-code: ${refusal}.`, event: "commit-denied", session, detail: envelope.commandLine });
  }
  if (verifyIsGreen(content)) return ALLOWED;
  if (verdict === "residue" || verdict === "unread") {
    return allowedWithResidueCounted(session, envelope.commandLine);
  }
  return denied({
    gate: "commit",
    message: untilGreenMessage(content),
    event: "commit-denied",
    session,
    detail: envelope.commandLine,
  });
}

type Destination = { refusals: string[] };

const UNRESOLVED_DIRECTORY_REFUSAL =
  "a thin-execution commit names its repository plainly; this line reaches git through a directory it cannot resolve without running it (an expansion, a cd hanging on a pipe, || or a background job, or CDPATH), so name it with git -C <the slice's repository>";

function refusalsReaching(named: string | undefined, isRepository: boolean): string[] {
  if (named === undefined) return [UNRESOLVED_DIRECTORY_REFUSAL];
  if (!isRepository) return [`a thin-execution commit runs in a git repository; it refused ${named}, which is none`];
  return [];
}

function commitDestinationsIn(commandLine: string, cwd: string): Map<string, Destination> {
  const destinations = new Map<string, Destination>();
  const here = physicalPathOf(cwd);
  for (const { command, assignments, directories } of commandsWithTheirDirectory(commandLine, cwd)) {
    if (!isGatedGitCall(command)) continue;
    const refusal = thinCommitLineRefusal(command);
    const reached = new Set(
      directories.flatMap((directory) => (directory === undefined ? [undefined] : commitDirectoriesOf(command, directory, assignments))),
    );
    for (const named of reached) {
      const isRepository = named !== undefined && (named === here || (existsSync(named) && isInsideGitRepository(named)));
      const judgedAt = isRepository ? named : cwd;
      const destination = destinations.get(judgedAt) ?? { refusals: [] };
      destination.refusals.push(...refusalsReaching(named, isRepository));
      if (refusal !== undefined) destination.refusals.push(refusal);
      destinations.set(judgedAt, destination);
    }
  }
  return destinations;
}

function commitWithoutState(envelope: GateRequest["envelope"], settled: GateOutcome, absentStateFile: string | undefined): GateOutcome {
  if (absentStateFile === undefined) return settled;
  const session = hookSessionId(envelope);
  const commitsSomething = lineVerdict<CommitJudgement>(envelope.commandLine, judgeCommitLine) === "gated";
  if (!commitsSomething) return settled;
  return deniedForMissingLiveAuto("commit", absentStateFile, session, envelope.commandLine) ?? settled;
}

function judgeCommitLine(
  command: LexedCommand,
  verdict: CommitJudgement | LexerVerdict,
): CommitJudgement | LexerVerdict {
  if (isGatedGitCall(command)) return "gated";
  if (verdict === "clear" && isResidueCall(command, COMMIT_SUBJECTS)) return "residue";
  return verdict;
}

function isGatedGitCall(command: LexedCommand): boolean {
  if (!isGitCall(command)) return false;
  const verb = gitVerb(command);
  if (verb === "") return isFedByXargs(command);
  if (!GATED_GIT_VERBS.has(verb)) return false;
  return !gitCallOnlyReports(command, verb);
}

function gitCallOnlyReports(command: LexedCommand, verb: string): boolean {
  let valuePosition = false;
  for (const token of command.tokens.slice(1)) {
    if (token === "--") return false;
    if (!valuePosition && READ_ONLY_GIT_OPTIONS.has(`${verb}:${token}`)) return true;
    valuePosition = token.startsWith("-") && !(token.startsWith("--") && token.includes("="));
  }
  return false;
}
