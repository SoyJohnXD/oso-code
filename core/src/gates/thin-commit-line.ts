import { realpathSync } from "node:fs";
import path from "node:path";
import { gitVerbAt, type LexedCommand } from "../shell/lexed-command.ts";

const GIT_OPTIONS_KEEPING_THE_CHECKOUT = new Set([
  "-p", "-P", "--paginate", "--no-pager", "--no-optional-locks", "--no-advice",
  "--literal-pathspecs", "--glob-pathspecs", "--noglob-pathspecs", "--icase-pathspecs",
]);
const SHORT_FLAGS = new Set(["a", "s", "q", "v", "e", "i", "o"]);
const SHORT_FLAGS_TAKING_A_VALUE = new Set(["m", "F", "t", "c", "C"]);
const SHORT_FLAGS_WITH_AN_ATTACHED_VALUE = new Set(["S", "u"]);
const LONG_FLAGS = new Set([
  "all", "signoff", "no-signoff", "quiet", "verbose", "edit", "no-edit", "amend", "allow-empty", "allow-empty-message",
  "no-gpg-sign", "reset-author", "only", "include", "status", "no-status", "no-post-rewrite", "pathspec-file-nul",
]);
const LONG_FLAGS_TAKING_A_VALUE = new Set([
  "message", "file", "author", "date", "template", "cleanup", "trailer", "fixup", "squash", "reuse-message", "reedit-message", "pathspec-from-file",
]);
const LONG_FLAGS_WITH_AN_OPTIONAL_ATTACHED_VALUE = new Set(["gpg-sign", "untracked-files"]);

const KEEP_IT_PLAIN =
  "a thin-execution commit is a plain git commit in the slice's own checkout, so its pre-commit hook runs: no git option before commit but -C <the slice's repository>, no --no-verify or -n, no abbreviated option and no plumbing verb";

export function thinCommitLineRefusal(command: LexedCommand): string | undefined {
  const { verb, at } = gitVerbAt(command);
  if (verb !== "commit") return `${KEEP_IT_PLAIN}; it refused git ${verb === "" ? "fed by xargs" : verb}`;
  const outsideTheVerb = optionsBeforeTheVerb(command.tokens.slice(1, at)).find((token) => !GIT_OPTIONS_KEEPING_THE_CHECKOUT.has(token));
  if (outsideTheVerb !== undefined) return `${KEEP_IT_PLAIN}; it refused ${outsideTheVerb}`;
  const refused = refusedCommitOption(command.tokens.slice(at + 1));
  return refused === undefined ? undefined : `${KEEP_IT_PLAIN}; it refused ${refused}`;
}

function optionsBeforeTheVerb(tokens: readonly string[]): readonly string[] {
  return tokens[0] === "-C" && tokens[1] !== undefined ? tokens.slice(2) : tokens;
}

const REPOSITORY_OPTIONS = ["--git-dir", "--work-tree"];
const ASSIGNED_REPOSITORY_VARIABLE = /^GIT_(DIR|WORK_TREE)=/;
const SPELLED_THROUGH_AN_EXPANSION = /[$`]/;

/**
 * The directories a git call reaches: its starting directory moved by every -C, then each
 * --git-dir, --work-tree, GIT_DIR or GIT_WORK_TREE resolved against the last of them, since git
 * applies every -C before it reads the others. A value spelled through an expansion is undefined.
 */
export function commitDirectoriesOf(command: LexedCommand, cwd: string, assignments: readonly string[] = []): readonly (string | undefined)[] {
  const { at } = gitVerbAt(command);
  const options = command.tokens.slice(1, at);
  let directory = physicalPathOf(cwd);
  const named: string[] = [];
  for (let position = 0; position < options.length; position += 1) {
    const token = options[position] as string;
    if (token === "-C") {
      directory = physicalPathOf(path.resolve(directory, options[position + 1] ?? ""));
      position += 1;
      continue;
    }
    const option = REPOSITORY_OPTIONS.find((name) => token === name || token.startsWith(`${name}=`));
    if (option === undefined) continue;
    named.push(token === option ? (options[(position += 1)] ?? "") : token.slice(option.length + 1));
  }
  named.push(...assignments.filter((assignment) => ASSIGNED_REPOSITORY_VARIABLE.test(assignment)).map((assignment) => assignment.slice(assignment.indexOf("=") + 1)));
  return [directory, ...named.map((value) => (SPELLED_THROUGH_AN_EXPANSION.test(value) ? undefined : physicalPathOf(path.resolve(directory, value))))];
}

/** Where a path leads through the filesystem, as git's -C reads it: each symlink is followed before a later `..` applies. */
export function physicalPathOf(target: string): string {
  try {
    return realpathSync.native(target);
  } catch {
    return target;
  }
}

function refusedCommitOption(argv: readonly string[]): string | undefined {
  for (let position = 0; position < argv.length; position += 1) {
    const token = argv[position] as string;
    if (token === "--") return undefined;
    if (!token.startsWith("-") || token === "-") continue;
    const consumed = token.startsWith("--") ? longOptionWidth(token) : shortClusterWidth(token);
    if (consumed === undefined) return token;
    position += consumed;
  }
  return undefined;
}

function longOptionWidth(token: string): number | undefined {
  const equals = token.indexOf("=");
  const name = token.slice(2, equals === -1 ? undefined : equals);
  if (LONG_FLAGS.has(name)) return equals === -1 ? 0 : undefined;
  if (LONG_FLAGS_TAKING_A_VALUE.has(name)) return equals === -1 ? 1 : 0;
  if (LONG_FLAGS_WITH_AN_OPTIONAL_ATTACHED_VALUE.has(name)) return 0;
  return undefined;
}

function shortClusterWidth(token: string): number | undefined {
  for (let index = 1; index < token.length; index += 1) {
    const flag = token[index] as string;
    if (SHORT_FLAGS_TAKING_A_VALUE.has(flag)) return index === token.length - 1 ? 1 : 0;
    if (SHORT_FLAGS_WITH_AN_ATTACHED_VALUE.has(flag)) return 0;
    if (!SHORT_FLAGS.has(flag)) return undefined;
  }
  return 0;
}
