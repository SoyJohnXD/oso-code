export type ContentBlock = Readonly<{ type?: string; text?: string; name?: string; input?: { command?: unknown } }>;

export type MessageUsage = Readonly<{
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}>;

export type AssistantMessage = Readonly<{ id?: string; model?: string; content?: unknown; usage?: MessageUsage }>;

export type AssistantEntry = Readonly<{ isSidechain?: boolean; message: AssistantMessage }>;

type TranscriptEntry = Readonly<{ type?: string; isSidechain?: boolean; message?: AssistantMessage }>;

export function assistantEntriesIn(transcript: string): AssistantEntry[] {
  return transcript
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as TranscriptEntry)
    .filter((entry) => entry.type === "assistant")
    .map((entry) => ({ isSidechain: entry.isSidechain, message: entry.message ?? {} }));
}

export function blocksOf(message: AssistantMessage): ContentBlock[] {
  return Array.isArray(message.content) ? (message.content as ContentBlock[]) : [];
}

export function completeLines(transcript: string): string {
  return transcript.slice(0, transcript.lastIndexOf("\n") + 1);
}

const UNKNOWN_MODEL = "unknown";

export function usageTokens(transcripts: readonly string[]): number {
  return Object.values(usageTokensByModel(transcripts)).reduce((sum, tokens) => sum + tokens, 0);
}

export function usageTokensByModel(transcripts: readonly string[]): Record<string, number> {
  const byMessage = new Map<string, Readonly<{ model: string; tokens: number }>>();
  const totals: Record<string, number> = {};
  for (const entry of transcripts.flatMap((transcript) => assistantEntriesIn(completeLines(transcript)))) {
    const usage = entry.message.usage;
    const tokens =
      (usage?.input_tokens ?? 0) +
      (usage?.output_tokens ?? 0) +
      (usage?.cache_read_input_tokens ?? 0) +
      (usage?.cache_creation_input_tokens ?? 0);
    const model = entry.message.model ?? UNKNOWN_MODEL;
    if (entry.message.id === undefined) totals[model] = (totals[model] ?? 0) + tokens;
    else byMessage.set(entry.message.id, { model, tokens });
  }
  for (const { model, tokens } of byMessage.values()) totals[model] = (totals[model] ?? 0) + tokens;
  return totals;
}
