export type Clarity = Readonly<{ bare_codes: number; mechanics: number; midrun_words: number; final_words: number }>;

type TranscriptEntry = Readonly<{ type?: string; isSidechain?: boolean; message?: { content?: unknown } }>;

type ContentBlock = Readonly<{ type?: string; text?: string; name?: string; input?: { command?: unknown } }>;

const CODE_ALLOWLIST: ReadonlySet<string> = new Set(["S3", "EC2", "MP3", "MP4", "A4", "H1", "H2", "H3", "H4", "H5", "H6", "IE11"]);

const BARE_CODE = /(?<![\w-])(?:[A-Z]{1,2}\d{1,3}|§\s?\d+)(?![\w-])/g;

const MECHANICS =
  /\b(?:turno|end(?:s|ing)? (?:my|the) turn|green window|ventana de verde|verify_green|active_slice|unreceipted|receipts?|recibos?|oso-state)\b/gi;

const JOURNAL_CALL = /\boso-state\b[^\n]*?\bjournal\s+(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|(.*))/g;

export function measureClarity(transcript: string): Clarity {
  const blocks = mainSessionBlocks(transcript);
  const texts = blocks.flatMap((block) => (block.type === "text" && typeof block.text === "string" ? [block.text] : []));
  const scanned = [...texts, ...blocks.flatMap(journalTextsOf)];
  return {
    bare_codes: scanned.reduce((total, text) => total + bareCodesIn(text), 0),
    mechanics: scanned.reduce((total, text) => total + [...text.matchAll(MECHANICS)].length, 0),
    midrun_words: texts.slice(0, -1).reduce((total, text) => total + wordCount(text), 0),
    final_words: wordCount(texts.at(-1) ?? ""),
  };
}

function mainSessionBlocks(transcript: string): ContentBlock[] {
  return transcript
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as TranscriptEntry)
    .filter((entry) => entry.type === "assistant" && entry.isSidechain !== true)
    .flatMap(contentOf);
}

function contentOf(entry: TranscriptEntry): ContentBlock[] {
  const content = entry.message?.content;
  return Array.isArray(content) ? (content as ContentBlock[]) : [];
}

function journalTextsOf(block: ContentBlock): string[] {
  const command = block.input?.command;
  if (block.type !== "tool_use" || block.name !== "Bash" || typeof command !== "string") return [];
  return [...command.matchAll(JOURNAL_CALL)].map((match) => match[1] ?? match[2] ?? match[3] ?? "");
}

function bareCodesIn(text: string): number {
  return [...text.matchAll(BARE_CODE)].filter((match) => !CODE_ALLOWLIST.has(match[0])).length;
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => word !== "").length;
}
