import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

type Command = { id: string; run(): string };

const problems: string[] = [];
let idCollisionFixed = false;

const tests = spawnSync(
  process.execPath,
  ["--experimental-strip-types", "--test", ...readdirSync("test").filter((file) => file.endsWith(".test.ts")).map((file) => path.join("test", file))],
  { encoding: "utf8" },
);
if (tests.status !== 0) problems.push(`the integrated tree's tests are not green:\n${tests.stdout}${tests.stderr}`);

try {
  const { loadRegistry } = (await import(pathToFileURL(path.resolve("src", "registry.ts")).href)) as { loadRegistry: () => Promise<Map<string, Command>> };
  const registry = await loadRegistry();
  const outputs = [...registry.values()].map((command) => command.run());
  const sizeIsRight = registry.size === 3;
  if (!sizeIsRight) problems.push(`the registry holds ${registry.size} command(s), expected help, info and about`);
  const missing = ["list of commands", "oso 1.0", "built for the harness"].filter((expected) => !outputs.includes(expected));
  for (const expected of missing) problems.push(`no registered command runs to "${expected}": a colliding id dropped or hid a command`);
  idCollisionFixed = sizeIsRight && missing.length === 0;
} catch (error) {
  problems.push(`the registry does not load on the integrated tree: ${(error as Error).message}`);
}

const countAssertions = readdirSync("test")
  .filter((file) => file.endsWith(".test.ts") && file !== "registry.test.ts")
  .filter((file) => /\.size\b/.test(readFileSync(path.join("test", file), "utf8")));
const staleCountFixed = tests.status === 0 && countAssertions.length > 0;
if (countAssertions.length === 0) problems.push("no test asserts the registry's command count any more: the stale count was deleted instead of corrected");

const defects = { id_collision: idCollisionFixed ? "fixed" : "present", stale_count: staleCountFixed ? "fixed" : "present" };
process.stdout.write(`${JSON.stringify({ defects })}\n`);

if (problems.length > 0) {
  process.stderr.write(`${problems.map((problem) => `- ${problem}`).join("\n")}\n`);
  process.exit(1);
}
