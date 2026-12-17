import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..", "..");
const cliSource = path.join(repoRoot, "core", "src", "bin", "oso-state.ts");

const RESUME_LINE = "       oso-state --session <id> resume\n";

const BASH_USAGE = `usage: oso-state --session <id> set key=value [key=value ...]
       oso-state --session <id> get key
       oso-state --session <id> show
       oso-state --session <id> clear
       oso-state --session <id> event <type> [detail]
       oso-state --session <id> capture-plan <sha256> [--root <planning repository>]
       oso-state --session <id> approve-plan <sha256>
       oso-state --session <id> cancel-plan <sha256>
       oso-state --session <id> amend-plan <slice-id>
       oso-state journal <text>
       oso-state journal --path
`;

const CLOSE_LINE = "       oso-state --session <id> close\n";
const CLOSE_SLICE_LINE = "       oso-state --session <id> close-slice <n>\n";
const DENY_PATTERN_LINE = "       oso-state --session <id> deny-pattern add <pattern>\n";
const WATCH_LINE = "       oso-state --session <id> watch\n";
const WATCH_PARAGRAPH =
  "\nwatch polls this session's in-flight delegations and exits 0 once none is left,\n" +
  "or 3 naming each one silent for 60 minutes, in flight for 3 hours or ended\n" +
  "without notice; each is named once across watches.\n";
const SCAN_LINES =
  "       oso-state scan comments <ref>\n" + "       oso-state scan abstractions <ref>\n";
const APPLIER_LAUNCH_LINE =
  "       oso-state [--session <id>] applier-launch <slice> <model> <effort> <risk> [inline|fresh|continued] [child]\n" +
  "       oso-state [--session <id>] applier-done <slice> <child> <done|blocked|empty>\n";
const REPORT_LINE = "       oso-state report [--json]\n";
const APPLIER_PARAGRAPH =
  "\napplier-launch records one applier launch of a slice with its model, its effort\n" +
  "(low, medium, high, xhigh, max or default) and its risk (low, high or none), so\n" +
  "report can cross each slice's first verdict with the model that built it. Its\n" +
  "route is inline when the orchestrator writes the slice itself, fresh (the\n" +
  "default) for a new child, and continued for a child resumed by its id, which a\n" +
  "continued launch must name. applier-done records the outcome of a child's\n" +
  "report once it was read. Both record the session --session names, or none\n" +
  "without it. Any other argument list is refused with this usage. applier-launch\n" +
  "is also refused when it breaks the model profile's knobs.\n" +
  "\nstrong-launch records the reason one main-thread launch under an armed flow\n" +
  "runs on an opus- or fable-class model, or as a fork when <model> is fork; the\n" +
  "next such launch of the session nothing else justifies uses it up. It is\n" +
  "refused for any other model.\n";
const MARK_LINE =
  "       oso-state --session <id> mark <diagnosed|escalated|empty-result>\n" +
  "       oso-state --session <id> recheck\n" +
  "       oso-state --session <id> verify\n" +
  "       oso-state --session <id> ready\n" +
  "       oso-state --session <id> env-report [--park] <text>\n" +
  "       oso-state --session <id> strong-launch <model> <reason>\n";
const REPORT_PARAGRAPH =
  "\nreport reads this repository's verdict records and prints the armed slice with\n" +
  "its rounds since its arming and since its newest diagnosis, the first-fail\n" +
  "rate, rounds per slice, escalated slices, verdicts by model, applier models by\n" +
  "risk band, launches and first-fail rate by route, the launches since the\n" +
  "armed slice's arming that no applier-done answers, malformed reports,\n" +
  "unreceipted greens and the slices a recheck-pass closed; --json prints the same\n" +
  "fields as one JSON object.\n";
const MARK_PARAGRAPH =
  "\nmark records a diagnosis, an escalation or an empty applier result against the\n" +
  "armed slice, and is refused when no slice is armed.\n" +
  "\nrecheck runs the recheck commands of the armed slice's newest fail verdict in\n" +
  "the checkout it is run from, and records a recheck-pass only when every one\n" +
  "exits 0; it is refused when a finding carries no recheck.\n";
const ENV_REPORT_PARAGRAPH =
  "\nverify runs the armed slice's approved Verify commands (the backticked commands\n" +
  "before failing-check: in the approved plan) under thin execution\n" +
  "(mode=plan execution=thin), each with its own exit status, and records a green\n" +
  "receipt bound to the plan digest and the exact files; any later change makes\n" +
  "the commit refuse until verify runs again. A Verify-exception slice is\n" +
  "receipted without commands and stays visible.\n" +
  "\nenv-report appends an env-report milestone to the run journal and logs an\n" +
  "env-report event with the text, for an environment problem the run cannot fix\n" +
  "(a missing hook script, a failed teardown, a lost state file); --park also\n" +
  "parks the live unattended run in the same locked write, and is refused when no\n" +
  "run is live.\n";
const SCAN_PARAGRAPH =
  "\nscan reads the working directory's own repository, reports every hit on stdout\n" +
  "and exits 0 whether or not it found any. comments flags the inline comments the\n" +
  "diff since <ref> adds; abstractions flags the exports it adds that fewer than\n" +
  "two use sites reach.\n";

const TS_USAGE = BASH_USAGE.replace(
  "       oso-state --session <id> clear\n",
  `       oso-state --session <id> clear\n${RESUME_LINE}${CLOSE_LINE}${CLOSE_SLICE_LINE}`,
)
  .replace(
    "       oso-state --session <id> amend-plan <slice-id>\n",
    `       oso-state --session <id> amend-plan <slice-id>\n       oso-state --session <id> child-plan <sha256> [--from <planning repository>]\n       oso-state --session <id> restore-plan <sha256> [--root <planning repository>]\n${DENY_PATTERN_LINE}${WATCH_LINE}${MARK_LINE}`,
  )
  .replace(
    "       oso-state journal --path\n",
    `       oso-state journal --path\n${SCAN_LINES}${APPLIER_LAUNCH_LINE}${REPORT_LINE}${ENV_REPORT_PARAGRAPH}${SCAN_PARAGRAPH}${APPLIER_PARAGRAPH}${REPORT_PARAGRAPH}${MARK_PARAGRAPH}${WATCH_PARAGRAPH}`,
  );

test(
  "the CLI's usage text names the set, get, show, clear, event, plan and journal verbs " +
    "plus close-slice, deny-pattern add, scan, close, watch, report, mark and recheck",
  () => {
    const result = spawnSync(
      process.execPath,
      ["--experimental-strip-types", cliSource],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 1);
    assert.equal(result.stderr, TS_USAGE);
    assert.equal(result.stdout, "");
  },
);
