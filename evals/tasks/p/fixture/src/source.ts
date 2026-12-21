import { readFileSync } from "node:fs";
import type { Branch, Sale } from "./branches.ts";

export function salesOf(branch: Branch, date: string): readonly Sale[] {
  return JSON.parse(readFileSync(`data/${date}/${branch.id}.json`, "utf8")) as readonly Sale[];
}
