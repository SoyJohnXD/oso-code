import { realpathSync } from "node:fs";
import path from "node:path";
import type { GateOutcome, HookEnvelope } from "../hosts/envelope.ts";
import { ALLOWED } from "../hosts/envelope.ts";
import { isErrnoException } from "../state/store.ts";
import { runCheckoutOf, worktreeListingIn } from "../verdict/worktrees.ts";
import {
  denied,
  foreignOwner,
  osoStateRemedy,
  sessionStateFor,
  stateRecords,
  stateSays,
  type GateDefinition,
  type GateRequest,
} from "./preflight.ts";
import { armedWaveIn, isMemberBranch } from "./wave-membership.ts";

export const EDITS_GATE: GateDefinition = {
  gate: "edits",
  errorSubject: "the slice gate",
  judge: judgeEdits,
};

function judgeEdits({ envelope }: GateRequest): GateOutcome {
  const state = sessionStateFor("edits", envelope);
  if (state.kind === "settled") return state.outcome;
  const { session, stateFile, content } = state;

  if (!planAwaitsItsSlice(content, session)) {
    if (foreignOwner(content, session) !== undefined) return ALLOWED;
    const misplaced = waveCheckoutRefusal(stateFile, content, envelope);
    if (misplaced === undefined) return ALLOWED;
    return denied({ gate: "edits", message: misplaced, event: "edit-denied", session, detail: envelope.filePath });
  }

  return denied({
    gate: "edits",
    message: `oso-code: plan mode is active but no slice is active. Activate it first (${sliceArmingRemedy(session)}), then retry the edit.`,
    event: "edit-denied",
    session,
    detail: envelope.filePath,
  });
}

function waveCheckoutRefusal(stateFile: string, stateContent: string, envelope: HookEnvelope): string | undefined {
  const armed = armedWaveIn(stateFile, stateContent);
  if (armed === undefined) return undefined;
  const edited = canonicalLocation(path.resolve(envelope.cwd, envelope.filePath));
  const listing = worktreeListingIn(envelope.cwd);
  if ("failure" in listing) return `oso-code: ${armed.name} is armed, but the repository's trees could not be listed (${listing.failure}), so the edit is refused.`;
  const main = runCheckoutOf(listing.worktrees, armed.record);
  const owner = listing.worktrees.filter((worktree) => isWithin(canonicalLocation(worktree.path), edited)).sort((first, second) => second.path.length - first.path.length)[0];
  if (owner === undefined || owner === main) return undefined;
  const record = armed.record;
  const ownsIt = record !== undefined && record.slices.some(
    (member) => member.place === "worktree" && isMemberBranch(owner.branch ?? "", record.change, member.slice),
  );
  if (ownsIt) return undefined;
  return `oso-code: ${armed.name} is armed, so edits land only in the main checkout ${main?.path ?? "(unlisted)"} or the worktree of one of its worktree members; ${edited} lies in the worktree ${owner.path}.`;
}

function canonicalLocation(location: string): string {
  try {
    return realpathSync.native(location);
  } catch (error) {
    const parent = path.dirname(location);
    if (!isMissingPath(error) || parent === location) throw error;
    return path.join(canonicalLocation(parent), path.basename(location));
  }
}

function isMissingPath(error: unknown): boolean {
  return isErrnoException(error) && (error.code === "ENOENT" || error.code === "ENOTDIR");
}

function isWithin(directory: string, location: string): boolean {
  const relative = path.relative(path.resolve(directory), path.resolve(location));
  return !path.isAbsolute(relative) && relative.split(path.sep)[0] !== "..";
}

export function planAwaitsItsSlice(stateContent: string, session: string): boolean {
  if (foreignOwner(stateContent, session) !== undefined) return false;
  return stateSays(stateContent, "mode", "plan") && !aSliceIsActive(stateContent);
}

export function sliceArmingRemedy(session: string): string {
  return osoStateRemedy(session, "set active_slice=<n>");
}

function aSliceIsActive(stateContent: string): boolean {
  const slices = stateRecords(stateContent, "active_slice");
  return slices.some((slice) => slice !== "") && !slices.includes("none");
}
