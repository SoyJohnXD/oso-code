import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, test } from "node:test";
import { readProfile } from "../../src/install/profile.ts";
import { sha256Hex } from "../../src/state/store.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";

const cliSource = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "bin", "oso.ts");
const sandbox = mkdtempSync(path.join(tmpdir(), "oso-profile-knobs-"));
const stateDirectory = path.join(sandbox, "state");
const project = realpathSync(mkdtempSync(path.join(sandbox, "project-")));
const mirror = path.join(stateDirectory, "profiles", `${sha256Hex(project)}.profile`);

const NORMAL_ROLES = "model_profile=normal\napplier.tier=default\nverifier.tier=default\njudges.tier=strong\nexplorer.tier=default\nunattended.doom_loop=ask\n";
const DEFAULT_KNOB_RECORDS = "knobs.inline_high=on\nknobs.continue_fixes=on\n";
const DEFAULT_KNOBS = { inline_high: "on", continue_fixes: "on" };
const EVERY_FLAG = "--applier, --verifier, --judges, --explorer, --inline-high, --continue-fixes";

function runProfile(...profileArguments: readonly string[]) {
  return spawnSync(process.execPath, ["--experimental-strip-types", cliSource, "profile", ...profileArguments], {
    cwd: project,
    encoding: "utf8",
    env: { ...process.env, HOME: sandbox, USERPROFILE: sandbox, XDG_CONFIG_HOME: path.join(sandbox, ".config"), OSO_STATE_DIR: stateDirectory },
  });
}

function knobsReadFrom(content: string) {
  writeFileSync(mirror, content);
  const reading = withHookEnvironment({ OSO_STATE_DIR: stateDirectory }, () => readProfile(project));
  assert.equal(reading.kind, "mirrored");
  return reading.kind === "mirrored" ? reading.knobs : undefined;
}

after(() => rmSync(sandbox, { recursive: true, force: true }));

describe("oso profile set writes the rollback knobs to the mirror, and show and readProfile read them back", () => {
  test("set with every knob flag writes one record per knob and reads them back whole", () => {
    const set = runProfile("set", "normal", "--inline-high", "off", "--continue-fixes", "off");
    assert.equal(set.status, 0, set.stderr);
    const written = "knobs.inline_high=off\nknobs.continue_fixes=off\n";
    assert.equal(readFileSync(mirror, "utf8"), `${NORMAL_ROLES}${written}`);
    assert.deepEqual(knobsReadFrom(`${NORMAL_ROLES}${written}`), { inline_high: "off", continue_fixes: "off" });
  });

  test("show prints the knobs in effect", () => {
    assert.equal(runProfile("set", "strong", "--continue-fixes", "off").status, 0);
    const shown = runProfile("show");
    assert.equal(shown.status, 0, shown.stderr);
    assert.ok(shown.stdout.includes("knobs in effect: inline_high=on continue_fixes=off\n"), shown.stdout);
  });

  test("a set naming no knob flag writes the defaults rather than keeping a previous value, as it does for roles", () => {
    assert.equal(runProfile("set", "normal", "--inline-high", "off").status, 0);
    assert.equal(runProfile("set", "normal").status, 0);
    assert.equal(readFileSync(mirror, "utf8"), `${NORMAL_ROLES}${DEFAULT_KNOB_RECORDS}`);
  });

  test("a custom takes the knob flags beside its role flags", () => {
    const set = runProfile("set", "custom", "--applier", "default", "--inline-high", "off", "--verifier", "default", "--judges", "strong");
    assert.equal(set.status, 0, set.stderr);
    assert.ok(readFileSync(mirror, "utf8").endsWith("knobs.inline_high=off\nknobs.continue_fixes=on\n"));
  });
});

describe("a knob flag outside its vocabulary is refused before any record is written", () => {
  const refusals = [
    { flags: ["--concurrency-cap", "4"], reason: `--concurrency-cap names no role or knob — the flags are ${EVERY_FLAG}` },
    { flags: ["--verify-depth", "slice"], reason: `--verify-depth names no role or knob — the flags are ${EVERY_FLAG}` },
    { flags: ["--inline-high", "no"], reason: "--inline-high no names no value — the values are on, off" },
    { flags: ["--continue-fixes"], reason: "--continue-fixes takes <on|off> and was given nothing" },
    { flags: ["--inline-high", "off", "--inline-high", "on"], reason: "--inline-high may be given only once" },
  ] as const;
  for (const { flags, reason } of refusals) {
    test(`set normal ${flags.join(" ")} is refused`, () => {
      assert.equal(runProfile("set", "normal").status, 0);
      const before = readFileSync(mirror, "utf8");
      const refused = runProfile("set", "normal", ...flags);
      assert.equal(refused.status, 1);
      assert.equal(refused.stderr, `oso: profile set refused: ${reason}\n`);
      assert.equal(readFileSync(mirror, "utf8"), before);
    });
  }
});

describe("the mirror's knob records are read one by one, an absent one reading as its default", () => {
  test("a mirror written before the knobs existed reads every knob as its default", () => {
    assert.deepEqual(knobsReadFrom(NORMAL_ROLES), DEFAULT_KNOBS);
  });

  test("a mirror naming one knob reads the others as their defaults", () => {
    assert.deepEqual(knobsReadFrom(`${NORMAL_ROLES}knobs.continue_fixes=off\n`), { ...DEFAULT_KNOBS, continue_fixes: "off" });
  });

  test("a mirror still carrying the retired wave knobs reads the live knobs and ignores the retired ones", () => {
    const written = "knobs.concurrency_cap=8\nknobs.inline_high=off\nknobs.continue_fixes=on\nknobs.verify_depth=deep\n";
    assert.deepEqual(knobsReadFrom(`${NORMAL_ROLES}${written}`), { ...DEFAULT_KNOBS, inline_high: "off" });
  });

  const refusedMirrors = [
    { record: "knobs.inline_high=maybe\n", reason: "knobs.inline_high=maybe names no value — the values are on, off" },
    {
      record: "knobs.continue_fixes=on\nknobs.continue_fixes=off\n",
      reason: "knobs.continue_fixes names 2 records — exactly one knobs.continue_fixes= record would have passed",
    },
  ] as const;
  for (const { record, reason } of refusedMirrors) {
    test(`a mirror carrying ${JSON.stringify(record)} is refused, naming the record`, () => {
      writeFileSync(mirror, `${NORMAL_ROLES}${record}`);
      assert.throws(() => withHookEnvironment({ OSO_STATE_DIR: stateDirectory }, () => readProfile(project)), {
        message: `the profile mirror at ${mirror} is refused: ${reason}`,
      });
    });
  }
});
