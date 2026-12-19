import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  accessSync,
  appendFileSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  type Stats,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { RESUME_HOLD_KEY } from "./known-keys.ts";

export class LockTimeoutError extends Error {
  readonly sessionId: string;
  constructor(sessionId: string) {
    super(`could not acquire lock for session ${sessionId}`);
    this.name = "LockTimeoutError";
    this.sessionId = sessionId;
  }
}

export class JournalAppendError extends Error {
  readonly journalFile: string;
  constructor(journalFile: string, options?: ErrorOptions) {
    super(`cannot append the milestone to ${journalFile}`, options);
    this.name = "JournalAppendError";
    this.journalFile = journalFile;
  }
}

export class StateFileUnreadableError extends Error {
  readonly stateFile: string;
  constructor(stateFile: string, cause: string) {
    super(`cannot read state at ${stateFile}: ${cause}`);
    this.name = "StateFileUnreadableError";
    this.stateFile = stateFile;
  }
}

export class GatesOwnedElsewhereError extends Error {
  constructor(owner: string) {
    super(
      `the gates are owned by session ${owner} — that session releases them with \`oso-state --session ${owner} close\`; ` +
        "if it has ended, `oso-state --session <id> adopt` takes the plan over, with --owner-gone only after the operator " +
        "confirms that session no longer runs",
    );
    this.name = "GatesOwnedElsewhereError";
  }
}

export class FolderNeverArmedError extends Error {
  constructor(directory: string) {
    super(`${directory} is no git repository and is never armed; run it for each repository with --repo <path>`);
    this.name = "FolderNeverArmedError";
  }
}

export const CHANGE_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const NAME_TOKEN_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/;
const MODEL_TOKEN_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9/:._@-]*$/;
const TOKEN_MAX_LENGTH = 128;
const LOCK_STALE_SECONDS = 30;
const LOCK_MAX_TRIES = 200;
const LOCK_RETRY_MS = 50;
const EVENTS_SCHEMA_VERSION = 2;
const COMMAND_HEAD_BYTES = 120;

export function sha256Hex(value: string | NodeJS.ArrayBufferView): string {
  return createHash("sha256").update(value).digest("hex");
}

export function stateRootDirectory(): string {
  const configured = process.env["OSO_STATE_DIR"];
  if (configured !== undefined && configured !== "") return configured;
  return path.join(homeDirectory(), ".local", "state", "oso-code");
}

export function repositoryIdentityFor(cwd: string): string {
  const directory = cwd.replace(/\r$/, "");
  return gitLocation(directory)?.gitDir || directory;
}

export function repositorySettingsIdentityFor(cwd: string): string {
  const directory = cwd.replace(/\r$/, "");
  return gitLocation(directory)?.commonDir || directory;
}

export function repositorySettingsIdFor(cwd: string): string {
  return sha256Hex(repositorySettingsIdentityFor(cwd));
}

type StateClaim = Readonly<{ worktree: string; settingsId: string }>;

const NO_CLAIM: StateClaim = { worktree: "", settingsId: "" };

const claimOfStateFile = new Map<string, StateClaim>();

function stateFileOfIdentity(identity: string): string {
  return path.join(stateRootDirectory(), `${sha256Hex(identity)}.state`);
}

export function stateFileFor(cwd: string): string {
  const directory = cwd.replace(/\r$/, "");
  const location = gitLocation(directory);
  const own = stateFileOfIdentity(repositoryIdentityFor(directory));
  if (location === undefined) return own;
  const settingsId = sha256Hex(location.commonDir);
  const linked = location.gitDir !== location.commonDir;
  const shared = linked || existsSync(path.join(location.commonDir, "worktrees"));
  const claim: StateClaim = shared ? { worktree: location.topLevel, settingsId } : NO_CLAIM;
  claimOfStateFile.set(own, claim);
  if (!linked || existsSync(own)) return own;
  const inherited = stateFileOfIdentity(location.commonDir);
  if (!holdsUnclaimedOrOwnActivePlan(inherited, location.topLevel)) return own;
  claimOfStateFile.set(inherited, claim);
  return inherited;
}

function holdsUnclaimedOrOwnActivePlan(stateFile: string, worktree: string): boolean {
  const read = readStateFile(stateFile);
  if (read.kind !== "ok" || !holdsMode(read.content)) return false;
  const claimed = stateValue(read.content, "worktree");
  return claimed === "" || claimed === worktree;
}

export function repositoryIdFor(stateFile: string): string {
  return path.basename(stateFile, ".state");
}

export function journalFileFor(cwd: string): string {
  return journalFileOf(stateFileFor(cwd));
}

export function journalFileOf(stateFile: string): string {
  const autoChange = readValue(stateFile, "auto_change") ?? "";
  const change = slugOrUndefined(autoChange) ?? "run";
  return path.join(runsDirectoryOf(stateFile), `${change}.log`);
}

function slugOrUndefined(candidate: unknown): string | undefined {
  return typeof candidate === "string" && CHANGE_SLUG_PATTERN.test(candidate) ? candidate : undefined;
}

const LIVE_AUTO_VALUES = ["running", "parked"];

export type LiveAutoRun = Readonly<{ auto: string; change: string }>;

export function isLiveAuto(content: string): boolean {
  return isLiveAutoValue(stateValue(content, "auto"));
}

export function isLiveAutoValue(auto: string): boolean {
  return LIVE_AUTO_VALUES.includes(auto);
}

// the repository of the session's running run, which a parked one never masks
export function runningRunRepositoryOf(sessionId: string): string | undefined {
  for (const stateFile of stateFilesOfSession(sessionId)) {
    const read = readStateFile(stateFile);
    if (read.kind !== "ok" || stateValue(read.content, "auto") !== "running") continue;
    const repository = stateValue(read.content, "repo_path");
    if (repository !== "" && isDirectory(repository)) return repository;
  }
  return undefined;
}

export function stateFilesOfSession(sessionId: string): readonly string[] {
  if (sessionId === "") return [];
  return stateFilesWhere((content) => stateValue(content, "session") === sessionId);
}

export function stateFilesSeenFrom(cwd: string, sessionId: string): readonly string[] {
  return isInsideGitRepository(cwd) ? [stateFileFor(cwd)] : stateFilesOfSession(sessionId);
}

export function stateFilesWhere(holds: (content: string) => boolean): readonly string[] {
  return entriesOfDirectory(stateRootDirectory())
    .filter((name) => name.endsWith(".state"))
    .map((name) => path.join(stateRootDirectory(), name))
    .filter((stateFile) => {
      const read = readStateFile(stateFile);
      return read.kind === "ok" && holds(read.content);
    });
}

function liveAutoMarkerOf(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "live-auto");
}

export function syncLiveAutoMarker(stateFile: string, content: string): void {
  if (isLiveAuto(content)) {
    const marker = serializeStateLines(["auto", "auto_change"].map((key) => ({ key, value: stateValue(content, key) })));
    withOwnerOnlyUmask(() =>
      writeFileAtomically(runsDirectoryOf(stateFile), liveAutoMarkerOf(stateFile), marker, ".live-auto."),
    );
  } else if (stateValue(content, "auto") === "done") {
    clearLiveAutoMarker(stateFile);
  }
}

export function clearLiveAutoMarker(stateFile: string): void {
  rmSync(liveAutoMarkerOf(stateFile), { force: true });
}

export function liveAutoRunWithoutState(stateFile: string): LiveAutoRun | undefined {
  if (readStateFile(stateFile).kind !== "absent") return undefined;
  const marker = readFileIfPresent(liveAutoMarkerOf(stateFile), "skip");
  if (marker === undefined) return undefined;
  return { auto: stateValue(marker, "auto"), change: stateValue(marker, "auto_change") };
}

export function holdsLiveAutoRun(stateFile: string): boolean {
  const read = readStateFile(stateFile);
  if (read.kind === "ok") return isLiveAuto(read.content);
  if (read.kind === "absent") return liveAutoRunWithoutState(stateFile) !== undefined;
  return true;
}

export function runsRootDirectory(): string {
  return path.join(stateRootDirectory(), "runs");
}

/** Where session end parks the states a session armed, so that same session, resumed, gets them back. */
export function parkedRootDirectory(): string {
  return path.join(stateRootDirectory(), "parked");
}

function parkedStatesDirectoryOf(sessionId: string): string {
  return path.join(parkedRootDirectory(), sessionId);
}

export function parkState(stateFile: string, sessionId: string): void {
  const parked = parkedStatesDirectoryOf(sessionId);
  mkdirSync(parked, { recursive: true, mode: 0o700 });
  renameSync(stateFile, path.join(parked, path.basename(stateFile)));
}

/** Moves each parked state of the session back to its live path; a live state another session armed meanwhile wins. */
export function restoreParkedStates(sessionId: string): readonly string[] {
  const parked = parkedStatesDirectoryOf(sessionId);
  const restored: string[] = [];
  for (const name of entriesOfDirectory(parked)) {
    const live = path.join(stateRootDirectory(), name);
    if (existsSync(live)) continue;
    renameSync(path.join(parked, name), live);
    restored.push(live);
  }
  if (entriesOfDirectory(parked).length === 0) rmSync(parked, { recursive: true, force: true });
  return restored;
}

export type ParkedPlan = Readonly<{ session: string; file: string }>;

export function parkedPlansFor(stateFile: string, exceptSession: string): readonly ParkedPlan[] {
  const parkedRoot = parkedRootDirectory();
  return entriesOfDirectory(parkedRoot)
    .filter((session) => session !== exceptSession)
    .map((session) => ({ session, file: path.join(parkedRoot, session, path.basename(stateFile)) }))
    .filter(({ file }) => stateSays(readFileIfPresent(file, "skip") ?? "", "mode", "plan"));
}

export class ParkedPlanOfAnotherSessionError extends Error {
  constructor(session: string) {
    super(
      `session ${session} left an active plan parked in this worktree; \`oso-state --session <id> adopt --from ${session}\` ` +
        "takes it over so it can continue or close it, or work from a worktree of its own (git worktree add)",
    );
    this.name = "ParkedPlanOfAnotherSessionError";
  }
}

export function refuseAParkedPlanOfAnotherSession(stateFile: string, sessionId: string): void {
  const live = readStateFile(stateFile);
  if (live.kind === "ok" && holdsMode(live.content)) return;
  const [parked] = parkedPlansFor(stateFile, sessionId);
  if (parked !== undefined) throw new ParkedPlanOfAnotherSessionError(parked.session);
}

export function adoptedFromOf(content: string): readonly string[] {
  return stateValue(content, "adopted_from").split(",").filter((session) => session !== "");
}

export function runsDirectoryOf(stateFile: string): string {
  return path.join(runsRootDirectory(), repositoryIdFor(stateFile));
}

export function sessionRunDirectoryOf(repository: string, sessionId: string): string {
  return path.join(runsRootDirectory(), repository, sessionId);
}

export function inFlightRegistryOf(stateFile: string, sessionId: string): string {
  return sessionRunEntryOf(stateFile, sessionId, "in-flight");
}

export function completedAgentsLogOf(stateFile: string, sessionId: string): string {
  return sessionRunEntryOf(stateFile, sessionId, "completed-agents.log");
}

export function watchPidFileOf(stateFile: string, sessionId: string): string {
  return sessionRunEntryOf(stateFile, sessionId, "watch.pid");
}

function sessionRunEntryOf(stateFile: string, sessionId: string, entry: string): string {
  return path.join(sessionRunDirectoryOf(repositoryIdFor(stateFile), sessionId), entry);
}

function denyPatternsFileOf(settingsId: string): string {
  return path.join(stateRootDirectory(), "deploy-deny", `${settingsId}.patterns`);
}

export function denyPatternsFileFor(stateFile: string): string {
  return denyPatternsFileOf(readValue(stateFile, "settings_id") ?? repositoryIdFor(stateFile));
}

export function denyPatternsFileIn(cwd: string): string {
  return denyPatternsFileOf(repositorySettingsIdFor(cwd));
}

export function profileFileFor(cwd: string): string {
  return path.join(stateRootDirectory(), "profiles", `${repositorySettingsIdFor(cwd)}.profile`);
}

export const MODEL_TOKEN_SHAPE = `1 to ${TOKEN_MAX_LENGTH} characters of letters, digits and / : . - _ @`;

export function collapsedWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function isNameToken(value: string): boolean {
  return value.length >= 1 && value.length <= TOKEN_MAX_LENGTH && NAME_TOKEN_PATTERN.test(value);
}

export function isModelToken(value: string): boolean {
  return value.length >= 1 && value.length <= TOKEN_MAX_LENGTH && MODEL_TOKEN_PATTERN.test(value);
}

export function stateRecords(content: string, key: string): readonly string[] {
  const prefix = `${key}=`;
  return content
    .split("\n")
    .filter((line) => line.startsWith(prefix))
    .map((line) => line.slice(prefix.length));
}

export function stateValue(content: string, key: string): string {
  return stateRecords(content, key).join("\n");
}

export function recordedStateValue(content: string, key: string): string | null {
  const value = stateValue(content, key);
  return value === "" ? null : value;
}

export function stateSays(content: string, key: string, value: string): boolean {
  return stateRecords(content, key).includes(value);
}

export const NO_CHECKPOINT = "no-checkpoint";

export function resumeHoldRefusal(stateFile: string): string | undefined {
  const reason = stateValue(readFileIfPresent(stateFile, "skip") ?? "", RESUME_HOLD_KEY);
  if (reason === "") return undefined;
  const why =
    reason === NO_CHECKPOINT
      ? "this plan was picked up with uncommitted changes and no record of what the agent last left"
      : "the files differ from what this session last left";
  return `${why}; review them (git status, git diff HEAD), decide with the operator, then run oso-state accept-changes`;
}

export function holdsMode(content: string): boolean {
  return stateRecords(content, "mode").length > 0;
}

export function foreignOwner(content: string, sessionId: string): string | undefined {
  const owner = stateValue(content, "session");
  return owner === "" || owner === sessionId ? undefined : owner;
}

export function foreignGateOwner(stateFile: string, sessionId: string): string | undefined {
  const read = readStateFile(stateFile);
  if (read.kind === "unreadable") throw new StateFileUnreadableError(stateFile, read.cause);
  if (read.kind === "absent" || !holdsMode(read.content)) return undefined;
  return foreignOwner(read.content, sessionId);
}

export function refuseGateWritesByAForeignSession(stateFile: string, sessionId: string): void {
  const owner = foreignGateOwner(stateFile, sessionId);
  if (owner !== undefined) throw new GatesOwnedElsewhereError(owner);
}

export function displacingSession(stateContent: string, session: string): string | undefined {
  if (!adoptedFromOf(stateContent).includes(session)) return undefined;
  return foreignOwner(stateContent, session);
}

export function refuseADisplacedSession(stateFile: string, sessionId: string): void {
  const read = readStateFile(stateFile);
  const owner = read.kind === "ok" ? displacingSession(read.content, sessionId) : undefined;
  if (owner !== undefined) throw new GatesOwnedElsewhereError(owner);
}

export function refuseArmingOutsideARepository(directory: string): void {
  if (!isInsideGitRepository(directory)) throw new FolderNeverArmedError(directory);
}

export class StateClaimedByAnotherWorktreeError extends Error {
  constructor(worktree: string) {
    super(`this plan state is held by the worktree ${worktree}; work from that worktree, or close its plan there first`);
    this.name = "StateClaimedByAnotherWorktreeError";
  }
}

export function refuseAStateClaimedByAnotherWorktree(stateFile: string, directory: string): void {
  const here = gitLocation(directory.replace(/\r$/, ""))?.topLevel ?? "";
  const read = readStateFile(stateFile);
  if (read.kind !== "ok" || !holdsMode(read.content) || here === "") return;
  const claimed = stateValue(read.content, "worktree");
  if (claimed !== "" && claimed !== here) throw new StateClaimedByAnotherWorktreeError(claimed);
}

export function armableStateFileFor(directory: string): string {
  refuseArmingOutsideARepository(directory);
  const stateFile = stateFileFor(directory);
  refuseAStateClaimedByAnotherWorktree(stateFile, directory);
  return stateFile;
}

export function readValue(stateFile: string, key: string): string | undefined {
  const content = readFileIfPresent(stateFile, "skip");
  if (content === undefined || stateRecords(content, key).length === 0) return undefined;
  return stateValue(content, key);
}

type StateFileRead =
  | { kind: "absent" }
  | { kind: "ok"; content: string }
  | { kind: "unreadable"; cause: string };

export function readStateFile(stateFile: string): StateFileRead {
  try {
    if (!statSync(stateFile).isFile()) return { kind: "unreadable", cause: `not a regular file: ${stateFile}` };
    return { kind: "ok", content: readFileSync(stateFile, "utf8") };
  } catch (error) {
    if (isErrnoException(error) && error.code === "ENOENT") return { kind: "absent" };
    return { kind: "unreadable", cause: causeOf(error) };
  }
}

export function readFileIfPresent(file: string, whenUnreadable: "throw" | "skip" = "throw"): string | undefined {
  const read = readStateFile(file);
  if (read.kind === "unreadable" && whenUnreadable === "throw") throw new StateFileUnreadableError(file, read.cause);
  return read.kind === "ok" ? read.content : undefined;
}

export function readJsonLines(file: string, whenUnreadable: "throw" | "skip" = "throw"): Record<string, unknown>[] {
  return (readFileIfPresent(file, whenUnreadable) ?? "")
    .split("\n")
    .filter((line) => line !== "")
    .flatMap<Record<string, unknown>>((line) => jsonObjectOf(line) ?? []);
}

export function jsonObjectOf(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

const RETIRED_STATE_KEYS: readonly string[] = ["green_slice"];

export function writeStatePairs(
  stateFile: string,
  pairs: readonly string[],
  ownerSession: string,
  removedKeys: readonly string[] = [],
): string {
  const directory = path.dirname(stateFile);
  const read = readStateFile(stateFile);
  if (read.kind === "unreadable") throw new StateFileUnreadableError(stateFile, read.cause);
  const existing = read.kind === "ok" ? read.content : "";
  const staleKeys = [...removedKeys, ...RETIRED_STATE_KEYS];
  let lines = parseStateLines(existing).filter((line) => !staleKeys.includes(line.key));
  const claim = claimOfStateFile.get(stateFile);
  if (claim !== undefined) {
    if (claim.worktree !== "" && !lines.some((line) => line.key === "worktree")) lines.push({ key: "worktree", value: claim.worktree });
    if (claim.settingsId !== "" && !lines.some((line) => line.key === "settings_id")) lines.push({ key: "settings_id", value: claim.settingsId });
  }
  for (const pair of [...pairs, ...runClockPairs(existing, pairs, ownerSession), `session=${ownerSession}`]) {
    const [key, value] = splitPair(pair);
    lines = lines.filter((line) => line.key !== key);
    lines.push({ key, value });
  }
  const content = serializeStateLines(lines);
  renameSync(createTempFile(directory, content), stateFile);
  return content;
}

function runClockPairs(existing: string, pairs: readonly string[], ownerSession: string): string[] {
  const written = new Map(pairs.map(splitPair));
  const now = isoTimestamp();
  const clock: string[] = [];
  const liveRun = isLiveAuto(existing) || isLiveAutoValue(written.get("auto") ?? "");
  if (liveRun && stateValue(existing, "session") !== ownerSession) clock.push(`session_started=${now}`);
  if (written.get("auto") === "running" && runStartsAfresh(existing, written)) clock.push(`run_started=${now}`);
  return clock;
}

function runStartsAfresh(existing: string, written: ReadonlyMap<string, string>): boolean {
  const priorChange = stateValue(existing, "auto_change");
  const sameRun = stateValue(existing, "run_started") !== "" && isLiveAuto(existing);
  return !sameRun || (written.has("auto_change") && written.get("auto_change") !== priorChange);
}

export function runClockLine(content: string, thisSessionStarted?: string): string {
  const recorded = (key: string): string => stateValue(content, key) || "unrecorded";
  const sessionStarted = thisSessionStarted ?? recorded("session_started");
  return `The clock: run started ${recorded("run_started")}, session started ${sessionStarted}, now ${isoTimestamp()}.`;
}

export function writeStateValues(cwd: string, sessionId: string, pairs: readonly string[]): void {
  const stateFile = stateFileFor(cwd);
  mkdirSync(stateRootDirectory(), { recursive: true });
  withLock(stateFile, sessionId, () => {
    writeStatePairs(stateFile, pairs, sessionId);
    logSet(sessionId, pairs);
  });
}

export function logSet(sessionId: string, pairs: readonly string[]): void {
  logEvent({ event: `set:${pairs.join(" ")}`, session: sessionId });
}

export function clearStateFile(stateFile: string): void {
  rmSync(stateFile, { force: true });
}

export function removeStateKeys(stateFile: string, content: string, keys: readonly string[]): void {
  const kept = parseStateLines(content).filter((line) => !keys.includes(line.key) && !RETIRED_STATE_KEYS.includes(line.key));
  if (kept.every((line) => line.key === "session")) {
    clearStateFile(stateFile);
    return;
  }
  renameSync(createTempFile(path.dirname(stateFile), serializeStateLines(kept)), stateFile);
}

export function isSymlink(target: string): boolean {
  const stats = lstatOrUndefined(target);
  return stats !== undefined && stats.isSymbolicLink();
}

export function isDirectory(target: string): boolean {
  const stats = statOrUndefined(target);
  return stats !== undefined && stats.isDirectory();
}

export function entriesOfDirectory(directory: string): string[] {
  try {
    return readdirSync(directory).sort();
  } catch (error) {
    if (isErrnoException(error) && (error.code === "ENOENT" || error.code === "ENOTDIR")) return [];
    throw error;
  }
}

export function isRegularNonSymlinkFile(target: string): boolean {
  const stats = lstatOrUndefined(target);
  return stats !== undefined && stats.isFile();
}

export function isReadableRegularFile(target: string): boolean {
  if (!isRegularNonSymlinkFile(target)) return false;
  try {
    accessSync(target, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export function filesHoldTheSameBytes(one: string, other: string): boolean {
  if (!isReadableRegularFile(one) || !isReadableRegularFile(other)) return false;
  return readFileSync(one).equals(readFileSync(other));
}

export function isExecutableRegularFile(target: string): boolean {
  if (!isRegularNonSymlinkFile(target)) return false;
  try {
    accessSync(target, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function isPrivateRegularFile(target: string): boolean {
  if (process.platform === "win32") return isReadableRegularFile(target);
  if (!isReadableRegularFile(target)) return false;
  return (statSync(target).mode & 0o777) === 0o600;
}

export function secondsSinceModified(target: string): number | undefined {
  const stats = statOrUndefined(target);
  if (stats === undefined) return undefined;
  return (Date.now() - stats.mtimeMs) / 1000;
}

export function writeFileAtomically(directory: string, finalPath: string, content: string, tempPrefix: string): void {
  mkdirSync(directory, { recursive: true });
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = path.join(directory, `${tempPrefix}${randomBytes(3).toString("hex")}`);
    try {
      writeFileSync(candidate, content, { flag: "wx", mode: 0o600 });
    } catch (error) {
      if (isErrnoException(error) && error.code === "EEXIST") continue;
      throw error;
    }
    renameSync(candidate, finalPath);
    return;
  }
  throw new Error(`could not create a temp file under ${directory}`);
}

export function withLock<T>(stateFile: string, sessionId: string, run: () => T): T {
  const release = acquireLock(stateFile, sessionId);
  try {
    return run();
  } finally {
    release();
  }
}

export function appendJournal(journalFile: string, text: string): void {
  try {
    const line = `${isoTimestamp()} ${text}\n`;
    withOwnerOnlyUmask(() => {
      mkdirSync(path.dirname(journalFile), { recursive: true });
      appendFileSync(journalFile, line);
    });
  } catch (error) {
    throw new JournalAppendError(journalFile, { cause: error });
  }
}

export type LoggedEvent = Readonly<{
  event: string;
  session: string;
  command?: string;
  gate?: string;
  hookEvent?: string;
}>;

function eventsLogFile(): string {
  return path.join(stateRootDirectory(), "events.jsonl");
}

export function logEvent(entry: LoggedEvent): boolean {
  const line = serializeEvent(entry);
  const eventsLog = eventsLogFile();
  try {
    mkdirSync(path.dirname(eventsLog), { recursive: true });
    withOwnerOnlyUmask(() => appendFileSync(eventsLog, `${line}\n`));
    return true;
  } catch {
    process.stderr.write(`${line}\n`);
    return false;
  }
}

export function homeDirectoryFrom(platform: NodeJS.Platform, environment: NodeJS.ProcessEnv): string {
  if (platform === "win32") {
    const profile = environment["USERPROFILE"] ?? homedir();
    if (profile === "") throw new Error("USERPROFILE is not set");
    return profile;
  }
  const home = environment["HOME"];
  if (home === undefined || home === "") throw new Error("HOME is not set");
  return home;
}

export function claudeConfigDirFrom(homeDirectory: string, environment: NodeJS.ProcessEnv): string {
  return configuredClaudeConfigDir(environment) ?? path.join(homeDirectory, ".claude");
}

export function claudeGlobalConfigFileFrom(homeDirectory: string, environment: NodeJS.ProcessEnv): string {
  return path.join(configuredClaudeConfigDir(environment) ?? homeDirectory, ".claude.json");
}

function configuredClaudeConfigDir(environment: NodeJS.ProcessEnv): string | undefined {
  const configured = environment["CLAUDE_CONFIG_DIR"];
  return configured === undefined || configured === "" ? undefined : configured;
}

export function resolvedClientConfigFile(file: string): string {
  if (!lstatOrUndefined(file)?.isSymbolicLink()) return file;
  let target: string;
  try {
    target = realpathSync(file);
  } catch (cause) {
    throw new Error(`${file} is a symbolic link whose target is missing or unreachable`, { cause });
  }
  if (!statSync(target).isFile()) throw new Error(`${file} is a symbolic link to ${target}, which is not a regular file`);
  return target;
}

function homeDirectory(): string {
  return homeDirectoryFrom(process.platform, process.env);
}

export function gitTopLevelOf(directory: string): string | undefined {
  try {
    const top = execFileSync("git", ["-C", directory, "rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return top === "" ? undefined : realpathSync(top);
  } catch {
    return undefined;
  }
}

export function isInsideGitRepository(directory: string): boolean {
  return gitLocation(directory) !== undefined;
}

type GitLocation = Readonly<{ gitDir: string; commonDir: string; topLevel: string }>;

// one hook or CLI call asks the same directories again; each git spawn costs tens of milliseconds on Windows
const locationOfDirectory = new Map<string, GitLocation>();

function gitLocation(cwd: string): GitLocation | undefined {
  const known = locationOfDirectory.get(cwd);
  if (known !== undefined) return known;
  const found = spawnedGitLocation(cwd);
  // only a repository is remembered: a long-lived host must still see a directory that becomes one later
  if (found !== undefined) locationOfDirectory.set(cwd, found);
  return found;
}

function spawnedGitLocation(cwd: string): GitLocation | undefined {
  const lines = gitRevParseLines(cwd, ["--git-dir", "--git-common-dir", "--show-toplevel"]) ?? gitRevParseLines(cwd, ["--git-dir", "--git-common-dir"]);
  const [gitDir = "", commonDir = "", topLevel = ""] = lines ?? [];
  if (gitDir === "" || commonDir === "") return undefined;
  return { gitDir: canonicalPathOf(gitDir), commonDir: canonicalPathOf(commonDir), topLevel: topLevel === "" ? "" : canonicalPathOf(topLevel) };
}

function gitRevParseLines(cwd: string, questions: readonly string[]): readonly string[] | undefined {
  try {
    const output = execFileSync("git", ["-C", cwd, "rev-parse", "--path-format=absolute", ...questions], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return output.replace(/\n+$/, "").split("\n");
  } catch {
    return undefined;
  }
}

// one repository has one identity, whether it was reached through a short 8.3 name, a long one or a symlink
function canonicalPathOf(target: string): string {
  try {
    return realpathSync.native(target);
  } catch {
    return target;
  }
}

export function causeOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type StateLine = { key: string; value: string };

function parseStateLines(content: string): StateLine[] {
  return content
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const [key, value] = splitPair(line);
      return { key, value };
    });
}

function serializeStateLines(lines: readonly StateLine[]): string {
  if (lines.length === 0) return "";
  return `${lines.map((line) => `${line.key}=${line.value}`).join("\n")}\n`;
}

export function splitPair(pair: string): readonly [string, string] {
  const eq = pair.indexOf("=");
  return eq === -1 ? [pair, ""] : [pair.slice(0, eq), pair.slice(eq + 1)];
}

function createTempFile(directory: string, content: string): string {
  mkdirSync(directory, { recursive: true });
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = path.join(directory, `.tmp.${randomBytes(4).toString("hex")}`);
    try {
      writeFileSync(candidate, content, { flag: "wx", mode: 0o600 });
      return candidate;
    } catch (error) {
      if (!isErrnoException(error) || error.code !== "EEXIST") throw error;
    }
  }
  throw new Error(`could not create a temp file under ${directory}`);
}

function acquireLock(stateFile: string, sessionId: string): () => void {
  const lockDir = `${stateFile}.lock`;
  let tries = 0;
  let reclaimed = false;
  for (;;) {
    try {
      mkdirSync(lockDir);
      return () => rmSync(lockDir, { recursive: true, force: true });
    } catch (error) {
      if (!isErrnoException(error) || error.code !== "EEXIST") throw error;
    }
    if (!reclaimed && lockIsStale(lockDir)) {
      rmSync(lockDir, { recursive: true, force: true });
      reclaimed = true;
      continue;
    }
    tries += 1;
    if (tries > LOCK_MAX_TRIES) throw new LockTimeoutError(sessionId);
    sleepSync(LOCK_RETRY_MS);
  }
}

function lockIsStale(lockDir: string): boolean {
  const stats = statSync(lockDir, { throwIfNoEntry: false });
  if (stats === undefined) return false;
  const heldForSeconds = (Date.now() - stats.mtimeMs) / 1000;
  return heldForSeconds >= LOCK_STALE_SECONDS;
}

export function sleepSync(milliseconds: number): void {
  const signal = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(signal, 0, 0, milliseconds);
}

export function withOwnerOnlyUmask<T>(run: () => T): T {
  const previous = process.umask(0o077);
  try {
    return run();
  } finally {
    process.umask(previous);
  }
}

export function isoTimestamp(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function lstatOrUndefined(target: string): Stats | undefined {
  try {
    return lstatSync(target);
  } catch {
    return undefined;
  }
}

function statOrUndefined(target: string): Stats | undefined {
  try {
    return statSync(target);
  } catch {
    return undefined;
  }
}

function serializeEvent(entry: LoggedEvent): string {
  const client = path.basename(process.env["CLAUDE_CODE_EXECPATH"] ?? "");
  const fields = [
    `"ts":"${jsonEscape(isoTimestamp())}"`,
    `"event":"${jsonEscape(entry.event)}"`,
    `"command":"${jsonEscape(commandHead(entry.command ?? ""))}"`,
    `"session":"${jsonEscape(entry.session)}"`,
    `"client":"${jsonEscape(client)}"`,
    `"schema":${EVENTS_SCHEMA_VERSION}`,
  ];
  if (entry.gate !== undefined && entry.gate !== "") fields.push(`"gate":"${jsonEscape(entry.gate)}"`);
  if (entry.hookEvent !== undefined && entry.hookEvent !== "") fields.push(`"hook_event":"${jsonEscape(entry.hookEvent)}"`);
  return `{${fields.join(",")}}`;
}

function jsonEscape(value: string): string {
  let out = "";
  for (const character of value) {
    out += escapedJsonCharacter(character);
  }
  return out;
}

function escapedJsonCharacter(character: string): string {
  switch (character) {
    case "\\":
      return "\\\\";
    case '"':
      return '\\"';
    case "\n":
      return "\\n";
    case "\t":
      return "\\t";
    case "\r":
      return "\\r";
    case "\b":
      return "\\b";
    case "\f":
      return "\\f";
    default: {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint >= 1 && codePoint <= 0x1f ? `\\u${codePoint.toString(16).padStart(4, "0")}` : character;
    }
  }
}

function commandHead(command: string): string {
  const buffer = Buffer.from(command, "utf8");
  if (buffer.length <= COMMAND_HEAD_BYTES) return command;
  const boundaryByte = buffer[COMMAND_HEAD_BYTES];
  let end = COMMAND_HEAD_BYTES;
  if (boundaryByte !== undefined && (boundaryByte & 0xc0) === 0x80) {
    while (end > 0 && ((buffer[end - 1] ?? 0) & 0xc0) === 0x80) end -= 1;
    if (end > 0) end -= 1;
  }
  return buffer.subarray(0, end).toString("utf8");
}

export function isErrnoException(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
