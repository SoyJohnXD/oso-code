import { armedWaveNameOf } from "../verdict/receipt.ts";
import { newestWaveNamed, readWaveLog, wavesFileFor, type WaveRecord } from "../verdict/wave.ts";

export type ArmedWave = Readonly<{ name: string; record: WaveRecord | undefined }>;

const SLICE_BRANCH_FAMILY = "oso";
const SLICE_BRANCH_SEGMENTS = 3;
const LOCAL_BRANCH_PREFIX = "refs/heads/";

export function armedWaveIn(stateFile: string, stateContent: string): ArmedWave | undefined {
  const name = armedWaveNameOf(stateContent);
  if (name === undefined) return undefined;
  return { name, record: newestWaveNamed(readWaveLog(wavesFileFor(stateFile)), name) };
}

export function isMemberBranch(branch: string, change: string | null, slice: string): boolean {
  const local = branch.startsWith(LOCAL_BRANCH_PREFIX) ? branch.slice(LOCAL_BRANCH_PREFIX.length) : branch;
  const segments = local.split("/");
  if (segments.length !== SLICE_BRANCH_SEGMENTS || segments[0] !== SLICE_BRANCH_FAMILY) return false;
  return segments[2] === slice && (change === null || segments[1] === change);
}

export function memberBranchLabel(change: string | null, slice: string): string {
  return `${SLICE_BRANCH_FAMILY}/${change ?? "<change>"}/${slice}`;
}
