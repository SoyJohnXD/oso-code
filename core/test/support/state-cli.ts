import path from "node:path";
import { repositoryRoot, type StateSandbox, type StateSubject } from "./state-sandbox.ts";

export const CLI_SUBJECT: StateSubject = {
  name: "core/src/bin/oso-state.ts",
  command: [process.execPath, "--experimental-strip-types", path.join(repositoryRoot, "core", "src", "bin", "oso-state.ts")],
};

export function osoInSession(sandbox: StateSandbox, session: string, ...args: string[]) {
  return sandbox.run(CLI_SUBJECT, ["--session", session, ...args]);
}

export function linesOf(sandbox: StateSandbox, file: string): Record<string, unknown>[] {
  const read = sandbox.read(file);
  if (read.kind !== "file") return [];
  return read.content
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}
