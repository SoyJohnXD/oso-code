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

const MALFORMED_READING = { verdict: "none", verdict_shape: "malformed" } as const;

export function readVerdictShape(text: string): VerdictReading {
  const { verdict } = parseAgentVerdict(text);
  const rechecks = readRechecks(text);
  if (verdict === undefined || rechecks === undefined) return MALFORMED_READING;
  return { verdict, verdict_shape: "valid", ...rechecks };
}

const SECTION_LINE = /^([A-Za-z_]+)\s*:/;
const FINDING_LINE = /^\s*-\s+(.*?)\s*$/;
const RECHECK_LINE = /^\s*(?:-\s+)?recheck\s*:(.*)$/i;

type Section = "findings" | "rechecks" | undefined;
type ReportLine =
  | { kind: "section"; section: Section }
  | { kind: "recheck"; command: string }
  | { kind: "finding"; text: string }
  | { kind: "malformed" }
  | { kind: "other" };

function readRechecks(text: string): Rechecks | undefined {
  const findings: { -readonly [K in keyof Finding]: Finding[K] }[] = [];
  const barRechecks: string[] = [];
  let section: Section;
  for (const line of text.split(/\r?\n/).map(classifyLine)) {
    if (line.kind === "malformed") return undefined;
    if (line.kind === "section") section = line.section;
    else if (line.kind === "finding" && section === "findings") findings.push({ finding: line.text });
    else if (line.kind === "recheck" && section === "rechecks") barRechecks.push(line.command);
    else if (line.kind === "recheck" && section === "findings") {
      const owner = findings.at(-1);
      if (owner === undefined || owner.recheck !== undefined) return undefined;
      owner.recheck = line.command;
    }
  }
  return {
    ...(findings.length === 0 ? {} : { findings }),
    ...(barRechecks.length === 0 ? {} : { bar_rechecks: barRechecks }),
  };
}

function classifyLine(line: string): ReportLine {
  const key = line.match(SECTION_LINE)?.[1]?.toLowerCase();
  if (key === "recheck") return { kind: "malformed" };
  if (key !== undefined) return { kind: "section", section: key === "findings" || key === "rechecks" ? key : undefined };
  const command = line.match(RECHECK_LINE)?.[1]?.trim();
  if (command !== undefined) return command === "" ? { kind: "malformed" } : { kind: "recheck", command };
  const finding = line.match(FINDING_LINE)?.[1];
  return finding === undefined ? { kind: "other" } : { kind: "finding", text: finding };
}

const ID_SHAPE = "[A-Za-z0-9][A-Za-z0-9._-]*";
const SLICE_ID = new RegExp(`^${ID_SHAPE}$`);

export function isSliceId(value: string): boolean {
  return SLICE_ID.test(value);
}
