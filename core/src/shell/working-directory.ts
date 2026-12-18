import { realpathSync, statSync } from "node:fs";
import path from "node:path";
import type { LexedCommand } from "./lexed-command.ts";
import { basenameOf } from "./lexed-word.ts";
import { lexShellStructure, type ShellRecord } from "./lexer.ts";
import { envDirectoriesOf } from "./prefix-words.ts";

export type Directories = readonly (string | undefined)[];

export type DirectedCommand = Readonly<{
  command: LexedCommand;
  assignments: readonly string[];
  directories: Directories;
}>;

type DirectoryChange = Readonly<{ operand: string; physical: boolean }> | "unresolvable";

type ListPosition = "first" | "afterAnd" | "afterOther";

type Frame = { directories: Directories; position: ListPosition; atListEnd: Directories; assignments: readonly string[] };

type PendingChange = Readonly<{ change: DirectoryChange; position: ListPosition }>;

type OpenCommand = { tokens: string[]; stdin: string; assignments: readonly string[]; directories: Directories; position: ListPosition };

const DIRECTORY_CHANGING_WORDS = new Set(["cd", "pushd"]);
const DIRECTORY_STACK_WORDS = new Set(["popd"]);
const EXPORTING_WORDS = new Set(["export", "declare", "typeset", "local", "readonly"]);
const REPOSITORY_VARIABLE = /^GIT_(DIR|WORK_TREE)(=|$)/;
const SPELLED_BY_AN_EXPANSION = /[$`*?[{]/;
const RELATIVE_TO_HERE = /^\.\.?([\\/]|$)/;
const SEPARATOR_TOKEN = /&&|\|\||[;&|\n()]/g;
const CHANGE_TAKES_EFFECT_BEFORE = new Set([undefined, ";", "\n", "&&", "(", ")"]);
const CDPATH_ASSIGNMENT = /(?:^|[\s;&|(])CDPATH=("[^"]*"|'[^']*'|[^\s;&|()<>]*)/g;
const CDPATH_NAMED_OTHERWISE = /CDPATH(?!=)/;
const CDPATH_UNREAD = "$CDPATH";
const COMPOUND_WORDS = new Set(["if", "then", "elif", "else", "while", "until", "for", "select", "do", "case", "function"]);
const FUNCTION_DEFINITION = "()";
const CD_LOGICAL = "L";
const CD_PHYSICAL = "P";
const CD_FLAGS_KEEPING_THE_TARGET = new Set([CD_LOGICAL, CD_PHYSICAL, "e", "@"]);

/**
 * Each command of a shell line with every directory it may start in. A directory change whose
 * effect hangs on how an earlier command ends (`false && cd x; git`, `cd x | true`, a background
 * job, a branch or loop body that may not run, a function body) keeps both the directory before
 * and the one after; a CDPATH named on the line adds each
 * lookup it may make. An undefined entry is a directory no reading can tell: a cd through an
 * expansion, `cd -`, popd, or GIT_DIR exported.
 */
export function commandsWithTheirDirectory(
  commandLine: string,
  cwd: string,
  cdPath: string | undefined = process.env["CDPATH"],
): readonly DirectedCommand[] {
  const walk = new DirectoryWalk(cwd, cdPathsOf(commandLine, cdPath));
  for (const record of lexShellStructure(commandLine)) walk.take(record);
  return walk.finish();
}

function cdPathsOf(commandLine: string, ambient: string | undefined): readonly (string | undefined)[] {
  const paths = [ambient === "" ? undefined : ambient];
  if (!commandLine.includes("CDPATH")) return paths;
  paths.push(undefined);
  for (const [, value] of commandLine.matchAll(CDPATH_ASSIGNMENT)) paths.push(unquoted(value ?? "") || undefined);
  if (CDPATH_NAMED_OTHERWISE.test(commandLine)) paths.push(CDPATH_UNREAD);
  return union(paths, []);
}

function unquoted(value: string): string {
  const quote = value[0];
  return (quote === '"' || quote === "'") && value.endsWith(quote) && value.length > 1 ? value.slice(1, -1) : value;
}

function union(first: Directories, second: Directories): Directories {
  return [...new Set([...first, ...second])];
}

class DirectoryWalk {
  private readonly frames: Frame[];
  private readonly cdPaths: readonly (string | undefined)[];
  private readonly commands: DirectedCommand[] = [];
  private open: OpenCommand | undefined;
  private pendingChange: PendingChange | undefined;
  private separators = "";
  private prefixWords: readonly string[] = [];
  private insideACompound = false;

  constructor(cwd: string, cdPaths: readonly (string | undefined)[]) {
    this.frames = [freshFrame([cwd], [])];
    this.cdPaths = cdPaths;
  }

  take(record: ShellRecord): void {
    switch (record.kind) {
      case "prefixWords":
        this.closeCommand();
        this.prefixWords = record.words;
        if (record.words.some((word) => COMPOUND_WORDS.has(word))) this.insideACompound = true;
        return;
      case "commandWord":
        this.closeCommand();
        this.settleSeparators();
        if (COMPOUND_WORDS.has(record.word)) this.insideACompound = true;
        this.open = {
          tokens: [record.word],
          stdin: "",
          assignments: [...this.top().assignments, ...record.assignments],
          directories: this.startingDirectories(),
          position: this.top().position,
        };
        this.prefixWords = [];
        return;
      case "argument":
        this.open?.tokens.push(record.word);
        return;
      case "stdinText":
        if (this.open !== undefined) this.open.stdin += record.text;
        return;
      case "separator":
        this.closeCommand();
        this.separators += record.text;
        return;
      case "nestedStart": {
        const invoking = this.open;
        this.closeCommand();
        this.settleSeparators();
        const frame = this.top();
        this.frames.push(freshFrame(union(frame.directories, invoking?.directories ?? []), invoking?.assignments ?? frame.assignments));
        return;
      }
      case "nestedEnd":
        this.closeCommand();
        this.settleSeparators();
        this.leaveFrame();
        return;
      case "unreadPayload":
        return;
    }
  }

  finish(): readonly DirectedCommand[] {
    this.closeCommand();
    return this.commands;
  }

  private startingDirectories(): Directories {
    const changes = envDirectoriesOf(this.prefixWords);
    if (changes === "unread") return [undefined];
    return changes.reduce<Directories>(
      (here, change) => union(here.map((from) => resolvedTarget(from, change, { physical: true, cdPath: undefined })), []),
      this.top().directories,
    );
  }

  private closeCommand(): void {
    const open = this.open;
    if (open === undefined) return;
    this.open = undefined;
    this.commands.push({ command: { tokens: open.tokens, stdin: open.stdin }, assignments: open.assignments, directories: open.directories });
    const change = directoryChangeOf(open.tokens);
    this.pendingChange = change === undefined ? undefined : { change, position: open.position };
  }

  private settleSeparators(): void {
    const tokens = this.separators.match(SEPARATOR_TOKEN) ?? [];
    if (this.separators.includes(FUNCTION_DEFINITION)) this.insideACompound = true;
    this.separators = "";
    const pending = this.pendingChange;
    this.pendingChange = undefined;
    if (pending !== undefined) this.applyChange(pending, tokens[0]);
    for (const token of tokens) this.takeSeparator(token);
  }

  private applyChange({ change, position }: PendingChange, next: string | undefined): void {
    const frame = this.top();
    const before = frame.directories;
    const after = this.changedDirectories(change, before);
    if (this.insideACompound) frame.directories = union(before, after);
    else if (position === "first" && CHANGE_TAKES_EFFECT_BEFORE.has(next)) frame.directories = after;
    else if (position === "afterAnd" && next === "&&") {
      frame.directories = after;
      frame.atListEnd = union(frame.atListEnd, before);
    } else frame.directories = union(before, after);
  }

  private takeSeparator(token: string): void {
    const frame = this.top();
    if (token === "&&") frame.position = frame.position === "first" ? "afterAnd" : frame.position;
    else if (token === "||" || token === "|") frame.position = "afterOther";
    else if (token === "(") this.frames.push(freshFrame(frame.directories, frame.assignments));
    else if (token === ")") this.leaveFrame();
    else {
      frame.directories = union(frame.directories, frame.atListEnd);
      frame.atListEnd = [];
      frame.position = "first";
    }
  }

  private changedDirectories(change: DirectoryChange, from: Directories): Directories {
    if (change === "unresolvable") return [undefined];
    const landings = from.flatMap((directory) =>
      this.cdPaths.map((cdPath) => resolvedTarget(directory, change.operand, { physical: change.physical, cdPath })),
    );
    return union(landings, []);
  }

  private top(): Frame {
    return this.frames[this.frames.length - 1] as Frame;
  }

  private leaveFrame(): void {
    if (this.frames.length > 1) this.frames.pop();
  }
}

function freshFrame(directories: Directories, assignments: readonly string[]): Frame {
  return { directories, position: "first", atListEnd: [], assignments };
}

function directoryChangeOf(tokens: readonly string[]): DirectoryChange | undefined {
  const [commandWord, ...operands] = tokens;
  if (commandWord === undefined) return undefined;
  const word = basenameOf(commandWord);
  if (DIRECTORY_CHANGING_WORDS.has(word)) return cdChangeOf(operands);
  if (DIRECTORY_STACK_WORDS.has(word)) return "unresolvable";
  if (EXPORTING_WORDS.has(word) && operands.some((operand) => REPOSITORY_VARIABLE.test(operand))) return "unresolvable";
  return undefined;
}

function cdChangeOf(words: readonly string[]): DirectoryChange {
  let physical = false;
  let at = 0;
  for (; at < words.length; at += 1) {
    const word = words[at] as string;
    if (word === "--") {
      at += 1;
      break;
    }
    if (!word.startsWith("-") || word === "-") break;
    const flags = [...word.slice(1)];
    if (!flags.every((flag) => CD_FLAGS_KEEPING_THE_TARGET.has(flag))) return "unresolvable";
    const lastMode = flags.filter((flag) => flag === CD_LOGICAL || flag === CD_PHYSICAL).at(-1);
    if (lastMode !== undefined) physical = lastMode === CD_PHYSICAL;
  }
  const operands = words.slice(at);
  const operand = operands[0];
  if (operands.length !== 1 || operand === undefined || operand === "-") return "unresolvable";
  return { operand, physical };
}

/**
 * Where a directory change lands, read the way the shell reads it: cd is logical by default, so
 * `link/..` drops the link's name before any symlink is followed, while `cd -P` and `env -C`
 * change directory through the filesystem, following each symlink before a later `..` applies.
 * A bare relative target under CDPATH lands in the first entry holding it, else beside `from`.
 */
function resolvedTarget(
  from: string | undefined,
  target: string,
  { physical, cdPath }: Readonly<{ physical: boolean; cdPath: string | undefined }>,
): string | undefined {
  if (target === "" || target.startsWith("~") || SPELLED_BY_AN_EXPANSION.test(target)) return undefined;
  if (path.isAbsolute(target)) return physical ? realPathOf(target) : existingDirectory(path.resolve(target));
  if (from === undefined) return undefined;
  if (cdPath === undefined || RELATIVE_TO_HERE.test(target)) return landing(from, target, physical);
  if (SPELLED_BY_AN_EXPANSION.test(cdPath)) return undefined;
  for (const entry of cdPath.split(":")) {
    const found = landing(entry === "" ? from : path.resolve(from, entry), target, physical);
    if (found !== undefined) return found;
  }
  return landing(from, target, physical);
}

function landing(base: string, target: string, physical: boolean): string | undefined {
  return physical ? realPathOf(`${base}${path.sep}${target}`) : existingDirectory(path.resolve(base, target));
}

function existingDirectory(target: string): string | undefined {
  return isDirectory(target) ? target : undefined;
}

function realPathOf(target: string): string | undefined {
  try {
    return realpathSync.native(target);
  } catch {
    return undefined;
  }
}

function isDirectory(target: string): boolean {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
}
