export type ContentBlock = Readonly<{ type?: string; text?: string; name?: string; input?: { command?: unknown } }>;

export type AssistantMessage = Readonly<{ id?: string; content?: unknown }>;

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
