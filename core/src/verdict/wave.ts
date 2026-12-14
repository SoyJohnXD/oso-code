import path from "node:path";
import { isoTimestamp, jsonObjectOf, readFileIfPresent, readJsonLines } from "../state/store.ts";
import { appendJsonLine, isMarkerOf, RISK_HIGH_DISCARDED, type VerdictLogEntry } from "./record.ts";

export const SLICE_RISKS = ["low", "high"] as const;

export type SliceRisk = (typeof SLICE_RISKS)[number];

export const MEMBER_PLACES = ["main", "worktree"] as const;

export type MemberPlace = (typeof MEMBER_PLACES)[number];

export const NARROWING_CAUSES = ["conflict-twice", "gate-red-twice", "chain"] as const;

export type NarrowingCause = (typeof NARROWING_CAUSES)[number];

export type WaveSlice = Readonly<{ slice: string; risk: SliceRisk; place: MemberPlace; files: readonly string[] }>;

const CONCURRENCY_CAPS = [1, 2, 3, 4] as const;
const KNOB_SWITCHES = ["on", "off"] as const;
const VERIFY_DEPTHS = ["wave", "slice"] as const;

export type ProfileKnobs = Readonly<{
  concurrency_cap: (typeof CONCURRENCY_CAPS)[number];
  inline_high: (typeof KNOB_SWITCHES)[number];
  continue_fixes: (typeof KNOB_SWITCHES)[number];
  verify_depth: (typeof VERIFY_DEPTHS)[number];
}>;

export type KnobName = keyof ProfileKnobs;

export const KNOB_NAMES: readonly KnobName[] = ["concurrency_cap", "inline_high", "continue_fixes", "verify_depth"];

export const KNOB_VOCABULARIES: { readonly [Knob in KnobName]: readonly ProfileKnobs[Knob][] } = {
  concurrency_cap: CONCURRENCY_CAPS,
  inline_high: KNOB_SWITCHES,
  continue_fixes: KNOB_SWITCHES,
  verify_depth: VERIFY_DEPTHS,
};

export const DEFAULT_KNOBS: ProfileKnobs = { concurrency_cap: 4, inline_high: "on", continue_fixes: "on", verify_depth: "wave" };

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
  checkout: string | null;
  knobs: ProfileKnobs | null;
  narrowed: NarrowingCause | null;
  time: string;
}>;

export type MemberPlacement = Readonly<{
  kind: "place";
  wave: string;
  change: string | null | undefined;
  slice: string;
  place: MemberPlace;
  session: string;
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
  change: string | null | undefined;
  slice: string;
  files: readonly string[];
  session: string;
  time: string;
}>;

export const GATE_VERDICTS = ["pass", "fail"] as const;

export type GateRecord = Readonly<{
  kind: "gate";
  wave: string;
  verdict: (typeof GATE_VERDICTS)[number];
  check: string | null;
  session: string;
  time: string;
}>;

export type WaveLog = Readonly<{ waves: readonly WaveRecord[]; tokens: readonly LaunchToken[]; gates: readonly GateRecord[] }>;

export function waveGatePassed(log: WaveLog, wave: WaveRecord): boolean {
  const newest = log.gates.filter((gate) => gate.wave === wave.wave && gate.time >= wave.time).at(-1);
  return newest?.verdict === "pass";
}

export function verifyDepthOf(wave: WaveRecord): ProfileKnobs["verify_depth"] {
  return (wave.knobs ?? DEFAULT_KNOBS).verify_depth;
}

export const BATCH_MAX_SLICES = 3;

export function isBatchSize(sliceCount: number): boolean {
  return sliceCount >= 2;
}

type WaveStart = Omit<WaveRecord, "kind" | "time" | "generated" | "knobs" | "narrowed"> & Partial<Pick<WaveRecord, "generated" | "knobs" | "narrowed">>;

export function appendWave(wavesFile: string, wave: WaveStart): boolean {
  return appendJsonLine<WaveRecord>(wavesFile, wave.session, () => ({ kind: "wave", generated: [], knobs: null, narrowed: null, ...wave, time: isoTimestamp() }));
}

export function appendPlannedFilesWidening(wavesFile: string, widening: Omit<PlannedFilesWidening, "kind" | "time">): boolean {
  return appendJsonLine<PlannedFilesWidening>(wavesFile, widening.session, () => ({ kind: "files", ...widening, time: isoTimestamp() }));
}

export function appendMemberPlacement(wavesFile: string, placement: Omit<MemberPlacement, "kind" | "time">): boolean {
  return appendJsonLine<MemberPlacement>(wavesFile, placement.session, () => ({ kind: "place", ...placement, time: isoTimestamp() }));
}

export function appendLaunchToken(wavesFile: string, token: Omit<LaunchToken, "kind" | "time">): boolean {
  return appendJsonLine<LaunchToken>(wavesFile, token.session, () => ({ kind: "token", ...token, time: isoTimestamp() }));
}

export function readWaveLog(wavesFile: string): WaveLog {
  const entries = readJsonLines(wavesFile);
  return {
    waves: wavesWidenedIn(entries),
    tokens: entries.flatMap((entry) => tokenOf(entry) ?? []),
    gates: entries.flatMap((entry) => gateOf(entry) ?? []),
  };
}

function wavesWidenedIn(entries: readonly Record<string, unknown>[]): readonly WaveRecord[] {
  return entries.reduce<readonly WaveRecord[]>((waves, entry) => {
    const wave = waveOf(entry);
    if (wave !== undefined) return [...waves, wave];
    const widening = wideningOf(entry);
    if (widening !== undefined) return amendedNewest(waves, widening, (record) => widenedWave(record, widening.slice, widening.files));
    const placement = placementOf(entry);
    if (placement === undefined) return waves;
    return amendedNewest(waves, placement, (record) => placedWave(record, placement.slice, placement.place));
  }, []);
}

function amendedNewest(
  waves: readonly WaveRecord[],
  { wave, change }: Readonly<{ wave: string; change: string | null | undefined }>,
  amend: (record: WaveRecord) => WaveRecord,
): readonly WaveRecord[] {
  const newest = waves.filter((record) => record.wave === wave && (change === undefined || record.change === change)).at(-1);
  return waves.map((record) => (record === newest ? amend(record) : record));
}

function placedWave(wave: WaveRecord, slice: string, place: MemberPlace): WaveRecord {
  return { ...wave, slices: wave.slices.map((member) => (member.slice === slice ? { ...member, place } : member)) };
}

function placementOf(fields: Record<string, unknown>): MemberPlacement | undefined {
  const { kind, wave, change, slice, place, session, time } = fields;
  const knownPlace = MEMBER_PLACES.find((value) => value === place);
  if (kind !== "place" || typeof wave !== "string" || typeof slice !== "string" || knownPlace === undefined) return undefined;
  if (typeof session !== "string" || typeof time !== "string") return undefined;
  if (change !== undefined && change !== null && typeof change !== "string") return undefined;
  return { kind, wave, change, slice, place: knownPlace, session, time };
}

function widenedWave(wave: WaveRecord, slice: string, files: readonly string[]): WaveRecord {
  return { ...wave, slices: wave.slices.map((member) => (member.slice === slice ? withPlannedFiles(member, files) : member)) };
}

function withPlannedFiles(member: WaveSlice, files: readonly string[]): WaveSlice {
  return { ...member, files: [...new Set([...member.files, ...files])] };
}

export function plannedFilesWideningRefusal(wave: WaveRecord, slice: string, files: readonly string[], workspaces: readonly string[]): string | undefined {
  const member = wave.slices.find((candidate) => candidate.slice === slice);
  if (member === undefined) return `slice ${slice} is not in ${wave.wave}`;
  if (member.place !== "main") return `slice ${slice} is placed in a worktree, and only a main member's planned files are widened`;
  return placementRefusal(widenedWave(wave, slice, files).slices, wave.generated, workspaces);
}

type WaveOwner = Readonly<{ change: string | null; session: string }>;

function isOwnedBy(record: WaveRecord, owner: WaveOwner): boolean {
  return owner.change === null ? record.change === null && record.session === owner.session : record.change === owner.change;
}

export function waveStartedFor(log: WaveLog, wave: string, owner: WaveOwner): WaveRecord | undefined {
  return log.waves.filter((record) => record.wave === wave && isOwnedBy(record, owner)).at(-1);
}

export function newestWaveOwnedBy(log: WaveLog, owner: WaveOwner): WaveRecord | undefined {
  return log.waves.filter((record) => isOwnedBy(record, owner)).at(-1);
}

export type WaveRestart = Readonly<{ members: readonly WaveSlice[]; generated: readonly string[]; narrowed: NarrowingCause | null }>;

export function waveRestartRefusal(stored: WaveRecord, requested: WaveRestart, workspaces: readonly string[]): string | undefined {
  const refusal = restartMembersRefusal(stored, requested.members);
  if (refusal !== undefined) return refusal;
  const unrecorded = requested.generated.find((pathspec) => !stored.generated.includes(pathspec));
  if (unrecorded !== undefined) return `${stored.wave} is already started and its generated outputs do not include ${unrecorded}; a re-run changes only member placement and planned files`;
  if (requested.narrowed !== null && requested.narrowed !== stored.narrowed) {
    return `${stored.wave} is already started${stored.narrowed === null ? " with no narrowing cause" : ` narrowed as ${stored.narrowed}`}; the stored record wins`;
  }
  return placementRefusal(restartedMembersOf(stored, requested.members), stored.generated, workspaces);
}

function restartMembersRefusal(stored: WaveRecord, requested: readonly WaveSlice[]): string | undefined {
  const unlisted = stored.slices.find((member) => !requested.some((candidate) => candidate.slice === member.slice));
  if (unlisted !== undefined) return `${stored.wave} is already started with slice ${unlisted.slice}; a re-run lists the same slices`;
  const added = requested.find((candidate) => !stored.slices.some((member) => member.slice === candidate.slice));
  if (added !== undefined) return `${stored.wave} is already started without slice ${added.slice}; a re-run lists the same slices`;
  for (const candidate of requested) {
    const member = stored.slices.find((recorded) => recorded.slice === candidate.slice)!;
    const refusal = restartedMemberRefusal(stored.wave, member, candidate);
    if (refusal !== undefined) return refusal;
  }
  return undefined;
}

function restartedMemberRefusal(wave: string, member: WaveSlice, candidate: WaveSlice): string | undefined {
  if (candidate.risk !== member.risk) return `slice ${member.slice} is recorded ${member.risk} risk in ${wave}, and a re-run keeps it`;
  if (member.place === "worktree" && candidate.place === "main") return `slice ${member.slice} is placed in a worktree in ${wave}, and a re-run moves a member only from main to a worktree`;
  if (candidate.place === "worktree") return undefined;
  const dropped = member.files.find((file) => !candidate.files.includes(file));
  return dropped === undefined ? undefined : `slice ${member.slice} plans ${dropped} in ${wave}, and a re-run only adds planned files`;
}

export function restartedMembersOf(stored: WaveRecord, requested: readonly WaveSlice[]): readonly WaveSlice[] {
  return stored.slices.map((member) => {
    const candidate = requested.find((other) => other.slice === member.slice)!;
    return candidate.place === "worktree" ? { ...member, place: candidate.place } : withPlannedFiles(member, candidate.files);
  });
}

export function newestWaveNamed(log: WaveLog, wave: string): WaveRecord | undefined {
  return log.waves.filter((record) => record.wave === wave).at(-1);
}

export const SLICE_BRANCH_FAMILY = "oso";

export function memberBranchLabel(change: string | null, slice: string): string {
  return `${SLICE_BRANCH_FAMILY}/${change ?? "<change>"}/${slice}`;
}

export function effectiveRiskOf(wave: WaveRecord, slice: string, entries: readonly VerdictLogEntry[]): SliceRisk {
  if (wave.slices.find((member) => member.slice === slice)?.risk === "high") return "high";
  const raised = entries.some(
    (entry) => isMarkerOf(RISK_HIGH_DISCARDED, entry) && entry.slice === slice && Date.parse(entry.time) >= Date.parse(wave.time),
  );
  return raised ? "high" : "low";
}

export function newestWave(log: WaveLog): WaveRecord | undefined {
  return log.waves.at(-1);
}

const INSTALL_LOCKFILES: readonly string[] = [
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
];

const MANIFEST = "package.json";

export function workspacesDeclaredIn(repositoryRoot: string): readonly string[] {
  const manifest = jsonObjectOf(readFileIfPresent(path.join(repositoryRoot, MANIFEST)) ?? "");
  const declared = manifest?.["workspaces"];
  const patterns = Array.isArray(declared) ? declared : (declared as { packages?: unknown } | undefined)?.packages;
  return isTextList(patterns) ? patterns.map((pattern) => path.posix.normalize(pattern).replace(/\/+$/, "")) : [];
}

function isInstallManifest(file: string, workspaces: readonly string[]): boolean {
  const base = path.posix.basename(file);
  if (base !== MANIFEST && !INSTALL_LOCKFILES.includes(base)) return false;
  const directory = path.posix.dirname(path.posix.normalize(file));
  return directory === "." || workspaces.some((workspace) => wildcardPatternOf(workspace).test(directory));
}

export function mainMemberFilesRefusal(members: readonly WaveSlice[]): string | undefined {
  const bare = members.find((member) => member.place === "main" && member.files.length === 0);
  if (bare === undefined) return undefined;
  return `slice ${bare.slice} is placed main and plans no files; a main member names its planned files as ${bare.slice}=${bare.risk}@main:<file>,..., or goes to a worktree as ${bare.slice}=${bare.risk}@worktree`;
}

export function placementRefusal(members: readonly WaveSlice[], generated: readonly string[], workspaces: readonly string[]): string | undefined {
  const mainMembers = members.filter((member) => member.place === "main");
  for (const { slice, files } of mainMembers) {
    const manifest = files.find((file) => isInstallManifest(file, workspaces));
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
  const { kind, wave, slices, generated = [], session, change, start, branch, checkout, narrowed = null, time } = fields;
  const knobs = recordedKnobsOf(fields["knobs"] ?? null);
  if (kind !== "wave" || typeof wave !== "string" || typeof session !== "string" || typeof time !== "string") return undefined;
  if (change !== null && typeof change !== "string") return undefined;
  if (!isNullableText(start) || !isNullableText(branch) || !isNullableText(checkout)) return undefined;
  if (!Array.isArray(slices) || !isTextList(generated) || knobs === undefined) return undefined;
  const knownCause = NARROWING_CAUSES.find((cause) => cause === narrowed) ?? null;
  if (narrowed !== null && knownCause === null) return undefined;
  const members = slices.flatMap((member: unknown) => recordedWaveSliceOf(member) ?? []);
  return members.length === slices.length
    ? { kind, wave, slices: members, generated, session, change, start: start ?? null, branch: branch ?? null, checkout: checkout ?? null, knobs, narrowed: knownCause, time }
    : undefined;
}

function recordedKnobsOf(knobs: unknown): ProfileKnobs | null | undefined {
  if (knobs === null) return null;
  if (typeof knobs !== "object") return undefined;
  const recorded = knobs as Record<string, unknown>;
  const valid = KNOB_NAMES.every((knob) => (KNOB_VOCABULARIES[knob] as readonly unknown[]).includes(recorded[knob] ?? DEFAULT_KNOBS[knob]));
  return valid ? (Object.fromEntries(KNOB_NAMES.map((knob) => [knob, recorded[knob] ?? DEFAULT_KNOBS[knob]])) as ProfileKnobs) : undefined;
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function wideningOf(fields: Record<string, unknown>): PlannedFilesWidening | undefined {
  const { kind, wave, change, slice, files, session, time } = fields;
  if (kind !== "files" || typeof wave !== "string" || typeof slice !== "string") return undefined;
  if (change !== undefined && change !== null && typeof change !== "string") return undefined;
  if (typeof session !== "string" || typeof time !== "string" || !isTextList(files)) return undefined;
  return { kind, wave, change, slice, files, session, time };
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

function gateOf(fields: Record<string, unknown>): GateRecord | undefined {
  const { kind, wave, verdict, check, session, time } = fields;
  const knownVerdict = GATE_VERDICTS.find((value) => value === verdict);
  if (kind !== "gate" || typeof wave !== "string" || knownVerdict === undefined) return undefined;
  if (typeof session !== "string" || typeof time !== "string" || !isNullableText(check)) return undefined;
  return { kind, wave, verdict: knownVerdict, check: check ?? null, session, time };
}

function tokenOf(fields: Record<string, unknown>): LaunchToken | undefined {
  const { kind, wave, token, slices, session, time } = fields;
  if (kind !== "token" || typeof wave !== "string" || typeof token !== "string") return undefined;
  if (typeof session !== "string" || typeof time !== "string") return undefined;
  if (!Array.isArray(slices) || !slices.every((slice) => typeof slice === "string")) return undefined;
  return { kind, wave, token, slices, session, time };
}
