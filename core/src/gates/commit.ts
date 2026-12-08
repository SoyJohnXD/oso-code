import type { GateOutcome } from "../hosts/envelope.ts";
import { ALLOWED } from "../hosts/envelope.ts";
import { stateFileFor } from "../state/store.ts";
import { gitVerb, gitVerbAt, isFedByXargs, isGitCall, isResidueCall, type LexedCommand } from "../shell/lexed-command.ts";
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
import { type CommitPlace, integrationCommitVerdict, windowMembershipRefusal } from "./wave-commit.ts";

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

export function untilGreenMessage(stateContent: string, integrationRefusal?: string): string {
  const remedy = REMEDY_BY_MODE[stateValue(stateContent, "mode")] ?? REMEDY_FOR_ANY_MODE;
  const message = `oso-code: the session verify is not green. ${remedy}, then retry the commit.`;
  return integrationRefusal === undefined ? message : `${message}\noso-code: it is no integration commit of the armed wave: ${integrationRefusal}.`;
}

export function verifyIsGreen(stateContent: string): boolean {
  return stateValue(stateContent, "verify_green") === "true";
}

const REPOSITORY_VALUE_OPTIONS = ["-C", "--git-dir", "--work-tree"];

function judgeCommit({ envelope }: GateRequest): GateOutcome {
  const state = sessionStateFor("commit", envelope);
  if (state.kind === "settled") return commitWithoutState(envelope, state.outcome);
  const { session, stateFile, content } = state;
  if (!armedFlowOwnedBy(content, session)) return ALLOWED;

  const repositoryOptions: Array<readonly string[]> = [];
  const verdict = lineVerdict<CommitJudgement>(envelope.commandLine, (command, soFar) => {
    if (isGatedGitCall(command)) repositoryOptions.push(repositoryOptionsOf(command));
    return judgeCommitLine(command, soFar);
  });
  if (verdict === "clear") return ALLOWED;
  const judged = { stateFile, stateContent: content, session, commandLine: envelope.commandLine };
  const places = repositoryOptions.map((options) => ({ cwd: envelope.cwd, repositoryOptions: options }));
  if (verifyIsGreen(content)) return windowBindingOutcome(judged, places);
  const integration = places.map((place) => integrationCommitVerdict(stateFile, content, place, "pending"));
  if (places.length > 0 && integration.every((verdict) => verdict.kind === "admitted")) return ALLOWED;
  if (verdict === "residue" || verdict === "unread") {
    return allowedWithResidueCounted(session, envelope.commandLine);
  }
  const reason = integration.flatMap((verdict) => (verdict.kind === "unadmitted" && verdict.reason !== undefined ? [verdict.reason] : []))[0];
  return denied({
    gate: "commit",
    message: untilGreenMessage(content, reason),
    event: "commit-denied",
    session,
    detail: envelope.commandLine,
  });
}

function commitWithoutState(envelope: GateRequest["envelope"], settled: GateOutcome): GateOutcome {
  if (settled.verdict.kind !== "allow") return settled;
  const session = hookSessionId(envelope);
  const commitsSomething = lineVerdict<CommitJudgement>(envelope.commandLine, judgeCommitLine) === "gated";
  if (session === "" || !commitsSomething) return settled;
  return deniedForMissingLiveAuto("commit", stateFileFor(envelope.cwd), session, envelope.commandLine) ?? settled;
}

type JudgedCommit = Readonly<{ stateFile: string; stateContent: string; session: string; commandLine: string }>;

function windowBindingOutcome({ stateFile, stateContent, session, commandLine }: JudgedCommit, places: readonly CommitPlace[]): GateOutcome {
  for (const place of places) {
    const message = windowMembershipRefusal(stateFile, stateContent, place);
    if (message !== undefined) return denied({ gate: "commit", message, event: "commit-denied", session, detail: commandLine });
  }
  return ALLOWED;
}

function repositoryOptionsOf(command: LexedCommand): readonly string[] {
  const { at } = gitVerbAt(command);
  const options = command.tokens.slice(1, at);
  return options.flatMap((token, position) => {
    if (REPOSITORY_VALUE_OPTIONS.some((option) => token.startsWith(`${option}=`))) return [token];
    if (REPOSITORY_VALUE_OPTIONS.includes(token)) return [token, options[position + 1] ?? ""];
    return [];
  });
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
