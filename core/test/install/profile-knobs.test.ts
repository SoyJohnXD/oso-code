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
const DEFAULT_KNOB_RECORDS = "knobs.concurrency_cap=4\nknobs.inline_high=on\nknobs.continue_fixes=on\nknobs.verify_depth=wave\n";
const DEFAULT_KNOBS = { concurrency_cap: 4, inline_high: "on", continue_fixes: "on", verify_depth: "wave" };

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
    const set = runProfile("set", "normal", "--concurrency-cap", "1", "--inline-high", "off", "--continue-fixes", "off", "--verify-depth", "slice");
    assert.equal(set.status, 0, set.stderr);
    const written = "knobs.concurrency_cap=1\nknobs.inline_high=off\nknobs.continue_fixes=off\nknobs.verify_depth=slice\n";
    assert.equal(readFileSync(mirror, "utf8"), `${NORMAL_ROLES}${written}`);
    assert.deepEqual(knobsReadFrom(`${NORMAL_ROLES}${written}`), { concurrency_cap: 1, inline_high: "off", continue_fixes: "off", verify_depth: "slice" });
  });

  test("show prints the knobs in effect", () => {
    assert.equal(runProfile("set", "strong", "--concurrency-cap", "2", "--continue-fixes", "off").status, 0);
    const shown = runProfile("show");
    assert.equal(shown.status, 0, shown.stderr);
    assert.ok(shown.stdout.includes("knobs in effect: concurrency_cap=2 inline_high=on continue_fixes=off verify_depth=wave\n"), shown.stdout);
  });

  test("a set naming no knob flag writes the defaults rather than keeping a previous value, as it does for roles", () => {
    assert.equal(runProfile("set", "normal", "--inline-high", "off").status, 0);
    assert.equal(runProfile("set", "normal").status, 0);
    assert.equal(readFileSync(mirror, "utf8"), `${NORMAL_ROLES}${DEFAULT_KNOB_RECORDS}`);
  });

  test("a custom takes the knob flags beside its role flags", () => {
    const set = runProfile("set", "custom", "--applier", "default", "--inline-high", "off", "--verifier", "default", "--judges", "strong");
    assert.equal(set.status, 0, set.stderr);
    assert.ok(readFileSync(mirror, "utf8").endsWith("knobs.concurrency_cap=4\nknobs.inline_high=off\nknobs.continue_fixes=on\nknobs.verify_depth=wave\n"));
  });
});

describe("a knob flag outside its vocabulary is refused before any record is written", () => {
  const refusals = [
    { flags: ["--concurrency-cap", "5"], reason: "--concurrency-cap 5 names no value — the values are 1, 2, 3, 4" },
    { flags: ["--concurrency-cap", "0"], reason: "--concurrency-cap 0 names no value — the values are 1, 2, 3, 4" },
    { flags: ["--inline-high", "no"], reason: "--inline-high no names no value — the values are on, off" },
    { flags: ["--verify-depth", "per-slice"], reason: "--verify-depth per-slice names no value — the values are wave, slice" },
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

  const refusedMirrors = [
    { record: "knobs.concurrency_cap=8\n", reason: "knobs.concurrency_cap=8 names no value — the values are 1, 2, 3, 4" },
    { record: "knobs.inline_high=maybe\n", reason: "knobs.inline_high=maybe names no value — the values are on, off" },
    { record: "knobs.verify_depth=deep\n", reason: "knobs.verify_depth=deep names no value — the values are wave, slice" },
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
