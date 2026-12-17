import { realpathSync, statSync } from "node:fs";
import path from "node:path";
import type { LexedCommand } from "./lexed-command.ts";
import { basenameOf } from "./lexed-word.ts";
import { lexShellStructure, type ShellRecord } from "./lexer.ts";
import { envDirectoryOf } from "./prefix-words.ts";

export type DirectedCommand = Readonly<{
  command: LexedCommand;
  assignments: readonly string[];
  directory: string | undefined;
}>;

type DirectoryChange = Readonly<{ operand: string; physical: boolean }> | "unresolvable";

type OpenCommand = { tokens: string[]; stdin: string; assignments: readonly string[]; directory: string | undefined };

const DIRECTORY_CHANGING_WORDS = new Set(["cd", "pushd"]);
const DIRECTORY_STACK_WORDS = new Set(["popd"]);
const EXPORTING_WORDS = new Set(["export", "declare", "typeset", "local", "readonly"]);
const REPOSITORY_VARIABLE = /^GIT_(DIR|WORK_TREE)(=|$)/;
const SPELLED_BY_AN_EXPANSION = /[$`*?[{]/;
const RELATIVE_TO_HERE = /^\.\.?([\\/]|$)/;
const CD_LOGICAL = "L";
const CD_PHYSICAL = "P";
const CD_FLAGS_KEEPING_THE_TARGET = new Set([CD_LOGICAL, CD_PHYSICAL, "e", "@"]);

/**
 * Each command of a shell line with the directory it starts in. A directory the reading cannot
 * tell for certain is undefined: a cd through an expansion, a cd whose effect hangs on a pipe,
 * `||` or a background job, or a CDPATH lookup.
 */
export function commandsWithTheirDirectory(
  commandLine: string,
  cwd: string,
  cdPath: string | undefined = process.env["CDPATH"],
): readonly DirectedCommand[] {
  const walk = new DirectoryWalk(cwd, cdPath);
  for (const record of lexShellStructure(commandLine)) walk.take(record);
  return walk.finish();
}

class DirectoryWalk {
  private readonly frames: (string | undefined)[];
  private readonly cdPath: string | undefined;
  private readonly commands: DirectedCommand[] = [];
  private open: OpenCommand | undefined;
  private pendingChange: DirectoryChange | undefined;
  private separators = "";
  private prefixWords: readonly string[] = [];

  constructor(cwd: string, cdPath: string | undefined) {
    this.frames = [cwd];
    this.cdPath = cdPath === "" ? undefined : cdPath;
  }

  take(record: ShellRecord): void {
    switch (record.kind) {
      case "prefixWords":
        this.closeCommand();
        this.prefixWords = record.words;
        return;
      case "commandWord":
        this.closeCommand();
        this.settleSeparators();
        this.open = { tokens: [record.word], stdin: "", assignments: record.assignments, directory: this.startingDirectory() };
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
      case "nestedStart":
        this.closeCommand();
        this.settleSeparators();
        this.frames.push(this.top());
        return;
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

  private startingDirectory(): string | undefined {
    const env = envDirectoryOf(this.prefixWords);
    if (env.kind === "none") return this.top();
    if (env.kind === "unread") return undefined;
    return resolvedTarget(this.top(), env.value, { physical: true, cdPath: undefined });
  }

  private closeCommand(): void {
    const open = this.open;
    if (open === undefined) return;
    this.open = undefined;
    this.commands.push({ command: { tokens: open.tokens, stdin: open.stdin }, assignments: open.assignments, directory: open.directory });
    this.pendingChange = directoryChangeOf(open.tokens);
  }

  private settleSeparators(): void {
    const separators = this.separators;
    this.separators = "";
    const change = this.pendingChange;
    this.pendingChange = undefined;
    if (change !== undefined) this.replaceTop(takesEffectFor(separators) ? this.changedDirectory(change) : undefined);
    for (const character of separators) {
      if (character === "(") this.frames.push(this.top());
      if (character === ")") this.leaveFrame();
    }
  }

  private changedDirectory(change: DirectoryChange): string | undefined {
    if (change === "unresolvable") return undefined;
    return resolvedTarget(this.top(), change.operand, { physical: change.physical, cdPath: this.cdPath });
  }

  private top(): string | undefined {
    return this.frames[this.frames.length - 1];
  }

  private replaceTop(directory: string | undefined): void {
    this.frames[this.frames.length - 1] = directory;
  }

  private leaveFrame(): void {
    if (this.frames.length > 1) this.frames.pop();
  }
}

function takesEffectFor(separators: string): boolean {
  if (separators.startsWith("&&")) return true;
  const first = separators[0];
  return first === undefined || first === ";" || first === "\n" || first === "(" || first === ")";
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
 */
function resolvedTarget(
  from: string | undefined,
  target: string,
  { physical, cdPath }: Readonly<{ physical: boolean; cdPath: string | undefined }>,
): string | undefined {
  if (target === "" || target.startsWith("~") || SPELLED_BY_AN_EXPANSION.test(target)) return undefined;
  if (path.isAbsolute(target)) return physical ? realPathOf(target) : existingDirectory(path.resolve(target));
  if (from === undefined || (cdPath !== undefined && !RELATIVE_TO_HERE.test(target))) return undefined;
  return physical ? realPathOf(`${from}${path.sep}${target}`) : existingDirectory(path.resolve(from, target));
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
