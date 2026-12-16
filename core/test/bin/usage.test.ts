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
       oso-state --session <id> capture-plan <sha256>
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
  "       oso-state [--session <id>] applier-launch <slice> <model> <effort> <risk> [inline|fresh|continued|piece] [child] [--files <file> ...]\n" +
  "       oso-state [--session <id>] applier-done <slice> <child> <done|blocked|empty>\n";
const REPORT_LINE = "       oso-state report [--json]\n";
const APPLIER_PARAGRAPH =
  "\napplier-launch records one applier launch of a slice with its model, its effort\n" +
  "(low, medium, high, xhigh, max or default) and its risk (low, high or none), so\n" +
  "report can cross each slice's first verdict with the model that built it. Its\n" +
  "route is inline when the orchestrator writes the slice itself, fresh (the\n" +
  "default) for a new child, continued for a child resumed by its id, which a\n" +
  "continued launch must name, and piece for any separable assignment inside a\n" +
  "slice, allowed only before the slice's first verdict since its wave start and\n" +
  "counted neither as a fix launch nor in the blocked streak. --files names the\n" +
  "files the launch writes; a file another open launch of the armed wave also\n" +
  "names is warned on stderr, never refused. applier-done records the outcome of a\n" +
  "child's report once it was read. Both record the session --session names, or\n" +
  "none without it. Any other argument list is refused with this usage. wave start\n" +
  "and applier-launch are also refused when they break the model profile's knobs.\n" +
  "\nstrong-launch records the reason one main-thread launch under an armed flow\n" +
  "runs on an opus- or fable-class model, or as a fork when <model> is fork; the\n" +
  "next such launch of the session nothing else justifies uses it up. It is\n" +
  "refused for any other model.\n";
const MARK_LINE =
  "       oso-state --session <id> mark <diagnosed|escalated|empty-result> [slice]\n" +
  "       oso-state --session <id> wave start <wave> [--change <name>] [--narrowed <cause>] [--generated <pathspec> ...] <member> [<member> ...]\n" +
  "       oso-state --session <id> wave files <wave> <slice> <file> [<file> ...]\n" +
  "       oso-state --session <id> launch-token <wave> <token> <slice> [<slice> ...]\n" +
  "       oso-state --session <id> gate <wave> <pass|fail> <failing-check|none>\n" +
  "       oso-state --session <id> promote <slice> <reason>\n" +
  "       oso-state --session <id> recheck [slice] [--verify <command> ...]\n" +
  "       oso-state --session <id> verify\n" +
  "       oso-state --session <id> integrate <change> <wave> [--generated <pathspec> ... --regenerate <cmd> --check <cmd>]\n" +
  "       oso-state --session <id> env-report [--park] <text>\n" +
  "       oso-state --session <id> strong-launch <model> <reason>\n";
const REPORT_PARAGRAPH =
  "\nreport reads this repository's verdict records and prints the armed slice with\n" +
  "its rounds since its arming and since its newest diagnosis, the first-fail\n" +
  "rate, rounds per slice, escalated slices, verdicts by model, applier models by\n" +
  "risk band, launches and first-fail rate by route, the launches since the\n" +
  "newest wave start that no applier-done answers, malformed reports, unreceipted\n" +
  "greens and the slices a recheck-pass closed; --json prints the same fields as\n" +
  "one JSON object.\n";
const MARK_PARAGRAPH =
  "\nmark records a diagnosis, an escalation or an empty applier result against the\n" +
  "armed slice, and is refused when no slice is armed; inside a started wave it\n" +
  "takes the id of one of the wave's slices instead.\n" +
  "\nwave start records a wave's slices with their risk, place and planned files,\n" +
  "and the HEAD and branch of the checkout it runs in as the wave start, and arms\n" +
  "each slice, so its rounds are counted per slice. A member is\n" +
  "<slice>=<low|high>@<main|worktree>[:<file>,...], and a member written without @\n" +
  "is a main member, which names its planned files. It is refused when two main\n" +
  "members plan the same file outside the --generated pathspecs, or a main member\n" +
  "plans a lockfile or the package.json of the repository root or of a declared\n" +
  "workspace; the wave records those pathspecs as its generated outputs. The wave\n" +
  "belongs to --change, or to the state's auto_change, and --narrowed\n" +
  "<conflict-twice|gate-red-twice|chain> records why the wave is narrower than the\n" +
  "graph. Started again for the same change and wave, it keeps the stored record,\n" +
  "its start and its verdicts, and only moves a member from main to a worktree or\n" +
  "adds planned files. wave files appends files to a\n" +
  "main member's planned files, refused when one collides with another main\n" +
  "member's planned files or is a lockfile or the package.json of the root or of\n" +
  "a workspace. launch-token registers the slices one verifier launch covers and is\n" +
  "refused for an id outside the wave, a batch of more than 3 slices or a batch\n" +
  "holding a high-risk slice.\n" +
  "gate records the verdict of a started wave's scripted integration gate with the\n" +
  "check that failed, or none when it passed, and logs a failing one as an\n" +
  "integration red.\n" +
  "\npromote records that a slice of the armed wave became high risk, with its\n" +
  "reason; the slice is then refused a verify recheck and needs its own verifier\n" +
  "pass.\n" +
  "\nrecheck runs the recheck commands of the armed slice's newest fail verdict in\n" +
  "the main checkout, or in its worktree for a worktree member of a started wave,\n" +
  "and records a recheck-pass only when every one exits 0; it is refused when a\n" +
  "finding carries no recheck, and inside a started wave it takes the id of one of\n" +
  "the wave's slices. With --verify <command>, given once per command, it instead\n" +
  "runs those commands of a low-risk member of the started wave in that member's\n" +
  "checkout and records a verify-recheck-pass only when every one exits 0; it is\n" +
  "refused for a high-risk member, which keeps its own verifier pass.\n" +
  "\nintegrate merges each worktree member's branch oso/<change>/<slice> of a\n" +
  "started wave into the main checkout in the recorded order, then removes their\n" +
  "worktrees and deletes their branches without forcing either; a main member is\n" +
  "never merged and must already be committed. It refuses before merging anything\n" +
  "when git does not hold what the wave recorded, exits 2 on a conflict and 3 on\n" +
  "any other failed merge. --generated, --regenerate and --check come together,\n" +
  "and --generated names exactly the wave's recorded generated outputs: conflicts\n" +
  "confined to them keep this side, pending ones are discarded, the regenerate\n" +
  "command rebuilds them once every branch is in and the check must then pass.\n";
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
    `       oso-state --session <id> amend-plan <slice-id>\n${DENY_PATTERN_LINE}${WATCH_LINE}${MARK_LINE}`,
  )
  .replace(
    "       oso-state journal --path\n",
    `       oso-state journal --path\n${SCAN_LINES}${APPLIER_LAUNCH_LINE}${REPORT_LINE}${ENV_REPORT_PARAGRAPH}${SCAN_PARAGRAPH}${APPLIER_PARAGRAPH}${REPORT_PARAGRAPH}${MARK_PARAGRAPH}${WATCH_PARAGRAPH}`,
  );

test(
  "the CLI's usage text names the set, get, show, clear, event, plan and journal verbs " +
    "plus close-slice, deny-pattern add, scan, close, watch, report, mark, recheck and integrate",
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
