import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { assistantEntriesIn, blocksOf, completeLines, type ContentBlock } from "./transcript.ts";

export type Interrupt = Readonly<{ afterToolUse: string; resumePrompt: string }>;

const TASK_FILE = "task.json";

export function readInterrupt(taskDir: string): Interrupt | null {
  const file = path.join(taskDir, TASK_FILE);
  if (!existsSync(file)) return null;
  const interrupt = (JSON.parse(readFileSync(file, "utf8")) as { interrupt?: Partial<Interrupt> }).interrupt;
  if (interrupt === undefined) return null;
  if (typeof interrupt.afterToolUse !== "string" || typeof interrupt.resumePrompt !== "string") {
    throw new Error(`${file} interrupt needs a string afterToolUse and a string resumePrompt`);
  }
  return { afterToolUse: interrupt.afterToolUse, resumePrompt: interrupt.resumePrompt };
}

export function triggeredSession(configDir: string, afterToolUse: string): string | undefined {
  const projects = path.join(configDir, "projects");
  if (!existsSync(projects)) return undefined;
  for (const project of readdirSync(projects)) {
    const sessions = readdirSync(path.join(projects, project)).filter((name) => name.endsWith(".jsonl"));
    for (const session of sessions) {
      const transcript = readFileSync(path.join(projects, project, session), "utf8");
      const blocks = assistantEntriesIn(completeLines(transcript)).flatMap((entry) => blocksOf(entry.message));
      if (blocks.some((block) => isTrigger(block, afterToolUse))) return session.slice(0, -".jsonl".length);
    }
  }
  return undefined;
}

function isTrigger(block: ContentBlock, afterToolUse: string): boolean {
  if (block.type !== "tool_use") return false;
  if (block.name === afterToolUse) return true;
  const command = block.input?.command;
  return block.name === "Bash" && typeof command === "string" && /\boso-state\b/.test(command) && command.split(/\s+/).includes(afterToolUse);
}
