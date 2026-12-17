import { existsSync } from "node:fs";
import type { GateOutcome } from "../hosts/envelope.ts";
import { ALLOWED } from "../hosts/envelope.ts";
import { commitDirectoryOf, thinCommitLineRefusal } from "./thin-commit-line.ts";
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
  const { directory, redirectRefusal } = commitDirectoryIn(envelope.commandLine, envelope.cwd);
  const state = sessionStateFor("commit", envelope, directory);
  if (state.kind === "settled") return commitWithoutState(envelope, state.outcome, state.absentStateFile);
  const { session, stateFile, content } = state;
  if (!armedFlowOwnedBy(content, session)) return ALLOWED;

  const thinLineRefusals: string[] = redirectRefusal === undefined ? [] : [redirectRefusal];
  const verdict = lineVerdict<CommitJudgement>(envelope.commandLine, (command, soFar) => {
    if (isGatedGitCall(command)) {
      const refusal = thinCommitLineRefusal(command);
      if (refusal !== undefined) thinLineRefusals.push(refusal);
    }
    return judgeCommitLine(command, soFar);
  });
  if (verdict === "clear") return ALLOWED;
  if (receiptGovernsCommit(directory, content)) {
    const refusal = thinLineRefusals[0] ?? thinCommitRefusal(directory, thinPlaceOf(stateFile, content, session, workingTreeOf(directory)));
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

type CommitDirectory = Readonly<{ directory: string; redirectRefusal?: string }>;

function commitDirectoryIn(commandLine: string, cwd: string): CommitDirectory {
  let named = cwd;
  lineVerdict<CommitJudgement>(commandLine, (command, soFar) => {
    if (named === cwd && isGatedGitCall(command)) named = commitDirectoryOf(command, cwd);
    return judgeCommitLine(command, soFar);
  });
  if (named === cwd || (existsSync(named) && isInsideGitRepository(named))) return { directory: named };
  return { directory: cwd, redirectRefusal: `a thin-execution commit runs in a git repository; it refused -C ${named}, which is none` };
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
