import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, test } from "node:test";
import { readProfile } from "../../src/install/profile.ts";
import { sha256Hex } from "../../src/state/store.ts";
import { withHookEnvironment } from "../support/gate-fixture.ts";

const cliSource = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "bin", "oso.ts");
const sandbox = mkdtempSync(path.join(tmpdir(), "oso-profile-verifier-retired-"));
const stateDirectory = path.join(sandbox, "state");
const project = realpathSync(mkdtempSync(path.join(sandbox, "project-")));
const mirror = path.join(stateDirectory, "profiles", `${sha256Hex(project)}.profile`);

after(() => rmSync(sandbox, { recursive: true, force: true }));

function runProfile(...profileArguments: readonly string[]) {
  return spawnSync(process.execPath, ["--experimental-strip-types", cliSource, "profile", ...profileArguments], {
    cwd: project,
    encoding: "utf8",
    env: { ...process.env, HOME: sandbox, USERPROFILE: sandbox, XDG_CONFIG_HOME: path.join(sandbox, ".config"), OSO_STATE_DIR: stateDirectory },
  });
}

describe("the verifier profile role is retired", () => {
  test("a mirror written before the retirement, still carrying verifier records, loads with the verifier ignored", () => {
    mkdirSync(path.dirname(mirror), { recursive: true });
    writeFileSync(mirror, "model_profile=custom\napplier.tier=default\nverifier.tier=light\nverifier.effort=low\njudges.tier=strong\n");
    const reading = withHookEnvironment({ OSO_STATE_DIR: stateDirectory }, () => readProfile(project));
    assert.equal(reading.kind, "mirrored");
    if (reading.kind !== "mirrored") return;
    assert.deepEqual(Object.keys(reading.roles).sort(), ["applier", "explorer", "judges"]);
    assert.equal(reading.roles.applier.tier, "default");
  });

  test("profile set refuses --verifier, naming the flag retired", () => {
    const refused = runProfile("set", "custom", "--applier", "default", "--verifier", "default", "--judges", "strong");
    assert.equal(refused.status, 1, refused.stdout);
    assert.match(refused.stderr, /--verifier is retired/);
  });
});
