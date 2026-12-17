import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { EvalSetupError } from "./run-task.ts";

export function readToken(): string {
  const tokenFile = process.env["OSO_EVAL_TOKEN_FILE"] ?? path.join(homedir(), ".config", "oso-code", "eval-token");
  if (process.platform !== "win32" && existsSync(tokenFile) && (statSync(tokenFile).mode & 0o077) !== 0) {
    throw new EvalSetupError(`eval token file ${tokenFile} is readable by group or others: run \`chmod 600 ${tokenFile}\`; no run was launched or counted`);
  }
  const token = existsSync(tokenFile) ? readFileSync(tokenFile, "utf8").trim() : "";
  if (token === "") {
    throw new EvalSetupError(
      `eval token file ${tokenFile} is missing or empty: create it (mode 600) from \`claude setup-token\` or point OSO_EVAL_TOKEN_FILE at one; no run was launched or counted`,
    );
  }
  return token;
}
