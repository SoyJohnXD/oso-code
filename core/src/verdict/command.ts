import { spawnSync } from "node:child_process";

export function commandFailureOf(command: string, directory: string, output: "stderr" | "discarded"): string | undefined {
  const run = spawnSync(command, { cwd: directory, shell: true, stdio: output === "stderr" ? ["ignore", 2, 2] : "ignore" });
  if (run.error !== undefined) return `${command} could not run: ${run.error.message}`;
  if (run.status === 0) return undefined;
  return run.status === null ? `${command} was killed by ${run.signal}` : `${command} exited ${run.status}`;
}
