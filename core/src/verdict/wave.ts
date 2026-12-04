import path from "node:path";
import { isoTimestamp, jsonObjectOf, readFileIfPresent, runsDirectoryOf } from "../state/store.ts";
import { appendJsonLine } from "./record.ts";

export const SLICE_RISKS = ["low", "high"] as const;

export type SliceRisk = (typeof SLICE_RISKS)[number];

export const MEMBER_PLACES = ["main", "worktree"] as const;

export type MemberPlace = (typeof MEMBER_PLACES)[number];

export type WaveSlice = Readonly<{ slice: string; risk: SliceRisk; place: MemberPlace; files: readonly string[] }>;

const CONCURRENCY_CAPS = [1, 2, 3, 4] as const;
const KNOB_SWITCHES = ["on", "off"] as const;

export type ProfileKnobs = Readonly<{
  concurrency_cap: (typeof CONCURRENCY_CAPS)[number];
  inline_high: (typeof KNOB_SWITCHES)[number];
  continue_fixes: (typeof KNOB_SWITCHES)[number];
}>;

export type KnobName = keyof ProfileKnobs;

export const KNOB_NAMES: readonly KnobName[] = ["concurrency_cap", "inline_high", "continue_fixes"];

export const KNOB_VOCABULARIES: { readonly [Knob in KnobName]: readonly ProfileKnobs[Knob][] } = {
  concurrency_cap: CONCURRENCY_CAPS,
  inline_high: KNOB_SWITCHES,
  continue_fixes: KNOB_SWITCHES,
};

export const DEFAULT_KNOBS: ProfileKnobs = { concurrency_cap: 4, inline_high: "on", continue_fixes: "on" };

export function knobRecord(knob: KnobName): string {
  return `knobs.${knob}`;
}

export function waveWidthRefusal(width: number, knobs: ProfileKnobs): string | undefined {
  if (width <= knobs.concurrency_cap) return undefined;
  const cap = knobs.concurrency_cap;
  return `a wave of ${width} slices is wider than the concurrency cap of ${cap} the model profile sets as ${knobRecord("concurrency_cap")}`;
}

export type WaveRecord = Readonly<{
  kind: "wave";
  wave: string;
  slices: readonly WaveSlice[];
  generated: readonly string[];
  session: string;
  change: string | null;
  start: string | null;
  branch: string | null;
  knobs: ProfileKnobs | null;
  time: string;
}>;

export type LaunchToken = Readonly<{
  kind: "token";
  wave: string;
  token: string;
  slices: readonly string[];
  session: string;
  time: string;
}>;

export type PlannedFilesWidening = Readonly<{
  kind: "files";
  wave: string;
  slice: string;
  files: readonly string[];
  session: string;
  time: string;
}>;

export type WaveLog = Readonly<{ waves: readonly WaveRecord[]; tokens: readonly LaunchToken[] }>;

export const BATCH_MAX_SLICES = 3;

export function isBatchSize(sliceCount: number): boolean {
  return sliceCount >= 2;
}

export function wavesFileFor(stateFile: string): string {
  return path.join(runsDirectoryOf(stateFile), "waves.jsonl");
}

type WaveStart = Omit<WaveRecord, "kind" | "time" | "generated" | "knobs"> & Partial<Pick<WaveRecord, "generated" | "knobs">>;

export function appendWave(wavesFile: string, wave: WaveStart): boolean {
  return appendJsonLine<WaveRecord>(wavesFile, wave.session, () => ({ kind: "wave", generated: [], knobs: null, ...wave, time: isoTimestamp() }));
}

export function appendPlannedFilesWidening(wavesFile: string, widening: Omit<PlannedFilesWidening, "kind" | "time">): boolean {
  return appendJsonLine<PlannedFilesWidening>(wavesFile, widening.session, () => ({ kind: "files", ...widening, time: isoTimestamp() }));
}

export function appendLaunchToken(wavesFile: string, token: Omit<LaunchToken, "kind" | "time">): boolean {
  return appendJsonLine<LaunchToken>(wavesFile, token.session, () => ({ kind: "token", ...token, time: isoTimestamp() }));
}

export function readWaveLog(wavesFile: string): WaveLog {
  const entries = (readFileIfPresent(wavesFile) ?? "")
    .split("\n")
    .filter((line) => line !== "")
    .flatMap((line) => {
      const entry = jsonObjectOf(line);
      return entry === undefined ? [] : [entry];
    });
  return { waves: wavesWidenedIn(entries), tokens: entries.flatMap((entry) => tokenOf(entry) ?? []) };
}

function wavesWidenedIn(entries: readonly Record<string, unknown>[]): readonly WaveRecord[] {
  return entries.reduce<readonly WaveRecord[]>((waves, entry) => {
    const wave = waveOf(entry);
    if (wave !== undefined) return [...waves, wave];
    const widening = wideningOf(entry);
    if (widening === undefined) return waves;
    const widened = waves.filter((record) => record.wave === widening.wave).at(-1);
    return waves.map((record) => (record === widened ? widenedWave(record, widening.slice, widening.files) : record));
  }, []);
}

function widenedWave(wave: WaveRecord, slice: string, files: readonly string[]): WaveRecord {
  return { ...wave, slices: wave.slices.map((member) => (member.slice === slice ? withPlannedFiles(member, files) : member)) };
}

function withPlannedFiles(member: WaveSlice, files: readonly string[]): WaveSlice {
  return { ...member, files: [...new Set([...member.files, ...files])] };
}

export function plannedFilesWideningRefusal(wave: WaveRecord, slice: string, files: readonly string[]): string | undefined {
  const member = wave.slices.find((candidate) => candidate.slice === slice);
  if (member === undefined) return `slice ${slice} is not in ${wave.wave}`;
  if (member.place !== "main") return `slice ${slice} is placed in a worktree, and only a main member's planned files are widened`;
  return placementRefusal(widenedWave(wave, slice, files).slices, wave.generated);
}

export function newestWaveNamed(log: WaveLog, wave: string): WaveRecord | undefined {
  return log.waves.filter((record) => record.wave === wave).at(-1);
}

export const SLICE_BRANCH_FAMILY = "oso";

export function memberBranchLabel(change: string | null, slice: string): string {
  return `${SLICE_BRANCH_FAMILY}/${change ?? "<change>"}/${slice}`;
}

export function newestWave(log: WaveLog): WaveRecord | undefined {
  return log.waves.at(-1);
}

const WORKTREE_ONLY_FILES: readonly string[] = [
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
];

export function placementRefusal(members: readonly WaveSlice[], generated: readonly string[]): string | undefined {
  const mainMembers = members.filter((member) => member.place === "main");
  for (const { slice, files } of mainMembers) {
    const manifest = files.find((file) => WORKTREE_ONLY_FILES.includes(path.posix.basename(file)));
    if (manifest !== undefined) return `slice ${slice} is placed main and plans ${manifest}, which only a worktree member may touch`;
  }
  const sources = mainMembers.map(({ slice, files }) => ({ slice, files: files.filter((file) => !isGeneratedOutput(file, generated)) }));
  for (const [index, first] of sources.entries()) {
    for (const second of sources.slice(index + 1)) {
      const shared = first.files.find((file) => second.files.includes(file));
      if (shared !== undefined) return `slices ${first.slice} and ${second.slice} are both placed main and both plan ${shared}`;
    }
  }
  return undefined;
}

export function isGeneratedOutput(file: string, generated: readonly string[]): boolean {
  return generated.some((pathspec) => file.startsWith(`${pathspec.replace(/\/+$/, "")}/`) || wildcardPatternOf(pathspec).test(file));
}

const WILDCARDS: Readonly<Record<string, string>> = { "*": ".*", "?": "." };

function wildcardPatternOf(pathspec: string): RegExp {
  const source = [...pathspec].map((character) => WILDCARDS[character] ?? character.replace(/[.+^${}()|[\]\\]/, "\\$&")).join("");
  return new RegExp(`^${source}$`);
}

export function launchTokenRefusal(log: WaveLog, wave: WaveRecord, token: string, slices: readonly string[]): string | undefined {
  if (slices.length === 0) return "a token lists at least one slice";
  if (log.tokens.some((registered) => registered.wave === wave.wave && registered.token === token)) {
    return `token ${token} is already registered`;
  }
  const repeated = slices.find((slice, index) => slices.indexOf(slice) !== index);
  if (repeated !== undefined) return `slice ${repeated} is listed twice`;
  const unknown = slices.find((slice) => !wave.slices.some((member) => member.slice === slice));
  if (unknown !== undefined) return `slice ${unknown} is not in ${wave.wave}`;
  if (slices.length === 1) return undefined;
  if (slices.length > BATCH_MAX_SLICES) return `a batch holds at most ${BATCH_MAX_SLICES} slices, not ${slices.length}`;
  const high = wave.slices.find((member) => member.risk === "high" && slices.includes(member.slice));
  return high === undefined ? undefined : `slice ${high.slice} is high risk and is verified solo`;
}

function waveOf(fields: Record<string, unknown>): WaveRecord | undefined {
  const { kind, wave, slices, generated = [], session, change, start, branch, knobs = null, time } = fields;
  if (kind !== "wave" || typeof wave !== "string" || typeof session !== "string" || typeof time !== "string") return undefined;
  if (change !== null && typeof change !== "string") return undefined;
  if (!isNullableText(start) || !isNullableText(branch)) return undefined;
  if (!Array.isArray(slices) || !isTextList(generated) || !isRecordedKnobs(knobs)) return undefined;
  const members = slices.flatMap((member: unknown) => recordedWaveSliceOf(member) ?? []);
  return members.length === slices.length
    ? { kind, wave, slices: members, generated, session, change, start: start ?? null, branch: branch ?? null, knobs, time }
    : undefined;
}

function isRecordedKnobs(knobs: unknown): knobs is ProfileKnobs | null {
  if (knobs === null) return true;
  if (typeof knobs !== "object") return false;
  const recorded = knobs as Record<string, unknown>;
  return KNOB_NAMES.every((knob) => (KNOB_VOCABULARIES[knob] as readonly unknown[]).includes(recorded[knob]));
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function wideningOf(fields: Record<string, unknown>): PlannedFilesWidening | undefined {
  const { kind, wave, slice, files, session, time } = fields;
  if (kind !== "files" || typeof wave !== "string" || typeof slice !== "string") return undefined;
  if (typeof session !== "string" || typeof time !== "string" || !isTextList(files)) return undefined;
  return { kind, wave, slice, files, session, time };
}

function isNullableText(value: unknown): value is string | null | undefined {
  return value === undefined || value === null || typeof value === "string";
}

function recordedWaveSliceOf(member: unknown): WaveSlice | undefined {
  if (typeof member !== "object" || member === null) return undefined;
  const { slice, risk, place = "worktree", files = [] } = member as Record<string, unknown>;
  const knownRisk = SLICE_RISKS.find((value) => value === risk);
  const knownPlace = MEMBER_PLACES.find((value) => value === place);
  if (typeof slice !== "string" || knownRisk === undefined || knownPlace === undefined) return undefined;
  if (!isTextList(files)) return undefined;
  return { slice, risk: knownRisk, place: knownPlace, files };
}

function tokenOf(fields: Record<string, unknown>): LaunchToken | undefined {
  const { kind, wave, token, slices, session, time } = fields;
  if (kind !== "token" || typeof wave !== "string" || typeof token !== "string") return undefined;
  if (typeof session !== "string" || typeof time !== "string") return undefined;
  if (!Array.isArray(slices) || !slices.every((slice) => typeof slice === "string")) return undefined;
  return { kind, wave, token, slices, session, time };
}
