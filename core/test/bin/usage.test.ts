import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..", "..");
const cliSource = path.join(repoRoot, "core", "src", "bin", "oso-state.ts");

const RESUME_LINE = "       oso-state --session <id> resume [--owner-gone]\n";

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
const CLOSE_SLICE_LINE =
  "       oso-state --session <id> close-slice <n>\n" +
  "       oso-state --session <id> reopen-slice <n>\n" +
  "       oso-state --session <id> accept-changes\n" +
  "       oso-state --session <id> adopt [--from <session>] [--owner-gone]\n" +
  "       oso-state --session <id> check-plan <file>\n" +
  "       oso-state --session <id> plan-delta <file>\n" +
  "       oso-state --session <id> cancel-delta\n";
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
const REPORT_LINE = "       oso-state report [--json|--reviews]\n";
const APPLIER_PARAGRAPH =
  "\napplier-launch records one applier launch of a slice with its model, its effort\n" +
  "(low, medium, high, xhigh, max or default) and its risk (low, high or none). Its\n" +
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
  "       oso-state --session <id> verify [--follow]\n" +
  "       oso-state --session <id> ready\n" +
  "       oso-state --session <id> review record\n" +
  "       oso-state --session <id> review left <finding and why it stays open>\n" +
  "       oso-state --session <id> review settled <the same text>\n" +
  "       oso-state --session <id> env-report [--park] <text>\n" +
  "       oso-state --session <id> strong-launch <model> <reason>\n" +
  "       oso-state --session <id> --repo <path> <any verb above>\n";
const REPORT_PARAGRAPH =
  "\nreport reads this repository's slice records and prints the armed slice, the\n" +
  "escalated slices, launches by route, tokens by model and by role, the\n" +
  "inline-written share and the launches since the armed slice's arming that no\n" +
  "applier-done answers; --json prints the same fields as one JSON object. A plan\n" +
  "with decided rows adds each row, its destination and whether every slice it goes\n" +
  "to is closed, read in that slice's own repository. An approved plan adds whether\n" +
  "its full bar passed on the current files, and each command that failed and then\n" +
  "passed on the same files; then the final review: what was left open, each round\n" +
  "with its verdicts and its important and minor findings, and the files changed\n" +
  "after the last one, or not recorded when nobody stored a report. --reviews\n" +
  "prints the stored reports whole. It also names the newest verify: the command it\n" +
  "is running, its place, the time so far and the last time; that it was cut short;\n" +
  "or how long each command took and on which files.\n";
const MARK_PARAGRAPH =
  "\nmark records a diagnosis, an escalation or an empty applier result against the\n" +
  "armed slice, and is refused when no slice is armed.\n";
const ENV_REPORT_PARAGRAPH =
  "\nverify runs the armed slice's approved Verify commands (the backticked commands\n" +
  "before failing-check: in the approved plan) under thin execution\n" +
  "(mode=plan execution=thin), each with its own exit status, and records a green\n" +
  "receipt bound to the plan digest and the exact files; any later change makes\n" +
  "the commit refuse until verify runs again. A Verify-exception slice is\n" +
  "receipted without commands and stays visible. With active_slice=close it runs\n" +
  "the plan's \"Full bar:\" line for this repository instead, and the closing commit\n" +
  "needs that receipt; a plan with no such line closes on verify_green.\n" +
  "verify says before each command which one starts and how long it took the last\n" +
  "time it passed here, and records how long each one takes.\n" +
  "--follow runs the same verify apart from this process and waits for it: when the\n" +
  "wait is cut, the run goes on, and the same command waits for it again instead of\n" +
  "starting another. It starts nothing when the slice is already green on the same\n" +
  "files. A second verify is refused while one runs in the same worktree.\n" +
  "\n" +
  "review record stores the final reviewer's report, read whole from stdin, with\n" +
  "the files it reviewed; a report without its Debt Sweep and Conformance verdicts\n" +
  "is refused by name, a blocked one is stored and never counted as a round. review\n" +
  "left notes one finding that stays open, and why; it is shown until review settled\n" +
  "names it with the same text. All need an approved plan, and none ever blocks a\n" +
  "commit or a close.\n" +
  "\ncheck-plan reads a plan document before the operator approves it and writes\n" +
  "nothing: it refuses what publishing would refuse, and prints how many decided\n" +
  "rows (the table headed | Id | Decided | Destination |) go to each destination.\n" +
  "A row without a destination, sent to a slice the plan lacks, repeated, skipped\n" +
  "in the numbering or dropped since the plan held here is refused by name.\n" +
  "So is a \"Full bar:\" line that is empty, repeated for a repository or not all\n" +
  "backticked commands; a repository the plan changes without one gets a notice.\n" +
  "A \"Close-only:\" line names the full bar's commands that test the whole system,\n" +
  "or none with its reason; a plan with a full bar and no such line is refused, and\n" +
  "so is a low-risk slice that runs one of them before the last slice of its\n" +
  "repository. A plan approved without the line is still amended without it.\n" +
  "\n--repo runs the verb in the git repository <path> names, as if started there.\n" +
  "A folder that is no git repository is never armed: there, set of mode,\n" +
  "active_slice, verify_green, execution or auto, capture-plan, approve-plan,\n" +
  "amend-plan, child-plan, restore-plan, verify and close-slice are refused; run\n" +
  "them for each repository with --repo <path>.\n" +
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
  `       oso-state --session <id> clear [--force]\n${RESUME_LINE}${CLOSE_LINE}${CLOSE_SLICE_LINE}`,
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
    "plus close-slice, deny-pattern add, scan, close, watch, report and mark",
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
