export type SliceRisk = "low" | "high";

const KNOB_SWITCHES = ["on", "off"] as const;

export type ProfileKnobs = Readonly<{
  inline_high: (typeof KNOB_SWITCHES)[number];
  continue_fixes: (typeof KNOB_SWITCHES)[number];
}>;

export type KnobName = keyof ProfileKnobs;

export const KNOB_NAMES: readonly KnobName[] = ["inline_high", "continue_fixes"];

export const KNOB_VOCABULARIES: { readonly [Knob in KnobName]: readonly ProfileKnobs[Knob][] } = {
  inline_high: KNOB_SWITCHES,
  continue_fixes: KNOB_SWITCHES,
};

export const DEFAULT_KNOBS: ProfileKnobs = { inline_high: "on", continue_fixes: "on" };

export function knobRecord(knob: KnobName): string {
  return `knobs.${knob}`;
}
