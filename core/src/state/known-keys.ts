const GATE_STATE_KEYS = ["mode", "active_slice", "verify_green", "execution"] as const;

export const RESUME_HOLD_KEY = "resume_hold";
export const STARTED_SLICES_KEY = "started_slices";
export const CLOSED_SLICES_KEY = "closed_slices";
export const ANNOUNCED_STEP_KEY = "announced_step";
export const CLOSING_SLICE = "close";
export const DELTA_CANDIDATE_KEY = "plan_delta_candidate";

export const SETTABLE_STATE_KEYS = [...GATE_STATE_KEYS, "repo_path", "auto", "auto_change", "auto_wait", "roadmap"] as const;

export const RETIRED_MODES: ReadonlySet<string> = new Set(["quick", "debug"]);

export const KEYS_CLOSE_REMOVES: readonly string[] = [...GATE_STATE_KEYS, "auto_wait", "worktree", "settings_id", CLOSED_SLICES_KEY, STARTED_SLICES_KEY, ANNOUNCED_STEP_KEY, RESUME_HOLD_KEY, "checkpoint_tree", "checkpoint_index", "host_session", "adopted_from", "owner_ended", DELTA_CANDIDATE_KEY];

const ENUM_VALUES: Readonly<Record<string, readonly string[]>> = {
  mode: ["plan"],
  verify_green: ["true", "false"],
  auto: ["running", "parked", "done"],
  execution: ["thin"],
};

const settableKeys: ReadonlySet<string> = new Set(SETTABLE_STATE_KEYS);
const gateKeys: ReadonlySet<string> = new Set(GATE_STATE_KEYS);

export function setPairRejection(pairs: readonly string[]): string | undefined {
  return pairs.map(pairRejection).find((reason) => reason !== undefined);
}

export function pairsTouchAGateKey(pairs: readonly string[]): boolean {
  return pairs.some((pair) => gateKeys.has(keyOf(pair)));
}

export function pairsArm(pairs: readonly string[]): boolean {
  return pairs.some((pair) => gateKeys.has(keyOf(pair)) || keyOf(pair) === "auto");
}

function keyOf(pair: string): string {
  return pair.slice(0, pair.indexOf("="));
}

function pairRejection(pair: string): string | undefined {
  const eq = pair.indexOf("=");
  if (eq === -1) return `${pair} is no key=value pair`;
  const key = pair.slice(0, eq);
  const value = pair.slice(eq + 1);
  if (!settableKeys.has(key)) return `${key} is not a known key (${SETTABLE_STATE_KEYS.join(", ")})`;
  if (value.includes("\n")) return `the value of ${key} carries a newline`;
  const allowed = ENUM_VALUES[key];
  if (allowed !== undefined && !allowed.includes(value)) return `${key}=${value} is not one of ${allowed.join(", ")}`;
  return undefined;
}
