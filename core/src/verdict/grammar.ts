export type AgentStatus = "done" | "blocked";
export type VerdictValue = "pass" | "fail" | "blocked";

export const RECORDED_VERDICTS = ["pass", "fail", "blocked", "none"] as const;
export type RecordedVerdict = (typeof RECORDED_VERDICTS)[number];

export interface ParsedAgentVerdict {
  status?: AgentStatus;
  verdict?: VerdictValue;
}

export type Finding = Readonly<{ finding: string; recheck?: string }>;

export type Rechecks = Readonly<{ findings?: readonly Finding[]; bar_rechecks?: readonly string[] }>;

export type VerdictReading =
  | ({ verdict: VerdictValue; verdict_shape: "valid" } & Rechecks)
  | { verdict: "none"; verdict_shape: "malformed" };

export const VERDICT_SHAPES = ["valid", "malformed"] as const;
export type VerdictShape = (typeof VERDICT_SHAPES)[number];

const STATUS_LINE = /^\s*status\s*:\s*(done|blocked)\s*$/i;
const VERDICT_LINE = /^\s*verdict\s*:\s*(pass|fail|blocked)\s*$/i;

export function parseAgentVerdict(text: string): ParsedAgentVerdict {
  const parsed: ParsedAgentVerdict = {};
  for (const line of text.split(/\r?\n/)) {
    const statusMatch = line.match(STATUS_LINE);
    if (statusMatch !== null) {
      parsed.status = statusMatch[1]!.toLowerCase() as AgentStatus;
      continue;
    }
    const verdictMatch = line.match(VERDICT_LINE);
    if (verdictMatch !== null) parsed.verdict = verdictMatch[1]!.toLowerCase() as VerdictValue;
  }
  return parsed;
}

export const MALFORMED_READING = { verdict: "none", verdict_shape: "malformed" } as const;

export function readVerdictShape(text: string): VerdictReading {
  const { verdict } = parseAgentVerdict(text);
  const rechecks = readRechecks(text);
  if (verdict === undefined || rechecks === undefined) return MALFORMED_READING;
  return { verdict, verdict_shape: "valid", ...rechecks };
}

const SECTION_LINE = /^([A-Za-z_]+)\s*:/;
const FINDING_LINE = /^\s*-\s+(.*?)\s*$/;
const RECHECK_LINE = /^\s*(?:-\s+)?recheck\s*:(.*)$/i;

function readRechecks(text: string): Rechecks | undefined {
  const findings: { finding: string; recheck?: string }[] = [];
  const barRechecks: string[] = [];
  let section: "findings" | "rechecks" | undefined;
  for (const line of text.split(/\r?\n/)) {
    const key = line.match(SECTION_LINE)?.[1]?.toLowerCase();
    if (key !== undefined) {
      section = key === "findings" || key === "rechecks" ? key : undefined;
      continue;
    }
    const recheck = line.match(RECHECK_LINE)?.[1]?.trim();
    if (recheck === undefined) {
      const finding = section === "findings" ? line.match(FINDING_LINE)?.[1] : undefined;
      if (finding !== undefined) findings.push({ finding });
      continue;
    }
    if (recheck === "") return undefined;
    if (section === "rechecks") barRechecks.push(recheck);
    if (section !== "findings") continue;
    const owner = findings.at(-1);
    if (owner === undefined || owner.recheck !== undefined) return undefined;
    owner.recheck = recheck;
  }
  return {
    ...(findings.length === 0 ? {} : { findings }),
    ...(barRechecks.length === 0 ? {} : { bar_rechecks: barRechecks }),
  };
}

export type SliceBlockReading =
  | ({ slice: string; verdict: VerdictValue; verdict_shape: "valid"; highRisk?: true } & Rechecks)
  | { slice?: string; verdict: "none"; verdict_shape: "malformed" };

const SLICE_LINE = /^\s*slice\s*:\s*(.*?)\s*$/i;
const ID_SHAPE = "[A-Za-z0-9][A-Za-z0-9._-]*";
const SLICE_ID = new RegExp(`^${ID_SHAPE}$`);
const RISK_HIGH_LINE = /^\s*risk\s*:\s*high(?:\s.*)?$/i;

export function isSliceId(value: string): boolean {
  return SLICE_ID.test(value);
}

const TOKEN_LINE = new RegExp(`^\\s*token\\s*:\\s*(${ID_SHAPE})\\s*$`, "i");

export function readLaunchToken(text: string): string | undefined {
  return text
    .split(/\r?\n/)
    .map((line) => line.match(TOKEN_LINE)?.[1])
    .find((token) => token !== undefined);
}

export function readSliceBlocks(text: string): SliceBlockReading[] {
  const readings: SliceBlockReading[] = [];
  let block: string[] | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (SLICE_LINE.test(line)) {
      if (block !== undefined) readings.push(readSliceBlock(block));
      block = [line];
      continue;
    }
    block?.push(line);
  }
  if (block !== undefined) readings.push(readSliceBlock(block));
  return readings;
}

function readSliceBlock(lines: string[]): SliceBlockReading {
  const id = lines[0]!.match(SLICE_LINE)![1]!;
  if (!isSliceId(id)) return { verdict: "none", verdict_shape: "malformed" };
  const reading = readVerdictShape(lines.join("\n"));
  if (reading.verdict_shape === "malformed") return { slice: id, ...reading };
  if (!lines.some((line) => RISK_HIGH_LINE.test(line))) return { slice: id, ...reading };
  return { slice: id, ...reading, highRisk: true };
}
