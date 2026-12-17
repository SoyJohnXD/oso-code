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
  hookSessionId,
  sessionStateFor,
  stateValue,
  type GateDefinition,
  type GateRequest,
} from "./preflight.ts";
import { commandsWithTheirDirectory } from "../shell/working-directory.ts";
import { isInsideGitRepository } from "../state/store.ts";
import { receiptGovernsSlice, type ThinCommitPlace, thinCommitRefusal, workingTreeOf } from "../verdict/green-receipt.ts";

type CommitJudgement = "gated" | "residue";

const COMMIT_SUBJECTS = ["git"];
const GATED_GIT_VERBS = new Set([
  "commit", "commit-tree", "update-ref", "filter-branch", "replace", "fast-import",
]);
const READ_ONLY_GIT_OPTIONS = new Set(["commit:--dry-run", "commit:-h", "commit:--help", "replace:-l"]);

const REMEDY_BY_MODE: Readonly<Record<string, string>> = {
  plan: "Resume plan mode's apply → verify loop until the verifier returns pass",
  quick: "Finish quick mode's close step — run the project's checks to zero warnings",
  debug: "Finish debug mode's close step — run the quality-pass judge to zero warnings",
};
const REMEDY_FOR_ANY_MODE =
  "Finish the active mode's checks to zero warnings — plan mode's apply → verify loop, or quick/debug mode's close step";

export const COMMIT_GATE: GateDefinition = {
  gate: "commit",
  errorSubject: "the commit gate",
  judge: judgeCommit,
};

export function untilGreenMessage(stateContent: string): string {
  const remedy = REMEDY_BY_MODE[stateValue(stateContent, "mode")] ?? REMEDY_FOR_ANY_MODE;
  return `oso-code: the session verify is not green. ${remedy}, then retry the commit.`;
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
  if (!armedFlowOwnedBy(content, session)) return ALLOWED;

  const verdict = lineVerdict<CommitJudgement>(envelope.commandLine, judgeCommitLine);
  if (verdict === "clear") return ALLOWED;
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

function commitDestinationsIn(commandLine: string, cwd: string): Map<string, Destination> {
  const destinations = new Map<string, Destination>();
  const here = physicalPathOf(cwd);
  for (const { command, assignments, directory } of commandsWithTheirDirectory(commandLine, cwd)) {
    if (!isGatedGitCall(command)) continue;
    const refusal = thinCommitLineRefusal(command);
    const reached = directory === undefined ? [undefined] : commitDirectoriesOf(command, directory, assignments);
    for (const named of reached) {
      const isRepository = named !== undefined && (named === here || (existsSync(named) && isInsideGitRepository(named)));
      const judgedAt = isRepository ? named : cwd;
      const destination = destinations.get(judgedAt) ?? { refusals: [] };
      if (named === undefined) destination.refusals.push(UNRESOLVED_DIRECTORY_REFUSAL);
      else if (!isRepository) destination.refusals.push(`a thin-execution commit runs in a git repository; it refused ${named}, which is none`);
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
