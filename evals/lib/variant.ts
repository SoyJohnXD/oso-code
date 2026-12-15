import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { EvalSetupError } from "./run-task.ts";

export function overlayFiles(overlayDir: string): string[] {
  if (!existsSync(overlayDir)) throw new EvalSetupError(`variant overlay ${overlayDir} does not exist; no run was launched`);
  const files = readdirSync(overlayDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(overlayDir, path.join(entry.parentPath, entry.name)));
  if (files.length === 0) throw new EvalSetupError(`variant overlay ${overlayDir} holds no files; no run was launched`);
  return files.sort();
}

export function assembleVariant(pluginDir: string, overlayDir: string): string {
  const files = overlayFiles(overlayDir);
  const assembled = mkdtempSync(path.join(tmpdir(), "oso-variant-"));
  cpSync(pluginDir, assembled, { recursive: true });
  for (const file of files) {
    cpSync(path.join(overlayDir, file), path.join(assembled, file));
  }
  return assembled;
}

const SOLO_APPENDIX = "solo-append.md";
const INCLUDE_LINE = /^\{\{include (.+)\}\}$/gm;

export function soloAppendix(repoRoot: string, overlayDir: string): string {
  const file = path.join(overlayDir, SOLO_APPENDIX);
  if (!existsSync(file)) throw new EvalSetupError(`variant overlay ${overlayDir} has no ${SOLO_APPENDIX}, so it cannot run under --solo; no run was launched`);
  return readFileSync(file, "utf8").replace(INCLUDE_LINE, (_line, included: string) => readFileSync(path.join(repoRoot, included), "utf8"));
}
