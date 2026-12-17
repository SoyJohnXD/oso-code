import type { OwnedMcpName } from "../install/opencode-config.ts";
import type { Tier } from "../install/profile.ts";
import type { HostName } from "../routes/routes.ts";

export type SkillHost = Extract<HostName, "opencode">;

export type OpenCodePermission =
  | "glob"
  | "grep"
  | "edit"
  | "shell"
  | "fallow_fix_apply"
  | "subagent"
  | "question"
  | "todowrite"
  | "webfetch"
  | "websearch"
  | "oso_plan_approve"
  | "oso_plan_cancel";

export const OPENCODE_PERMISSION_ORDER: readonly OpenCodePermission[] = [
  "glob",
  "grep",
  "edit",
  "shell",
  "fallow_fix_apply",
  "subagent",
  "question",
  "todowrite",
  "webfetch",
  "websearch",
  "oso_plan_approve",
  "oso_plan_cancel",
];
export type ClaudeAgentSpec = Readonly<{ description: string; model: string; tools: readonly string[] }>;


export type OpenCodeAgentSpec = Readonly<{
  description: string;
  denies: readonly OpenCodePermission[];
  mcpServersTheClaudeTwinLists: readonly OwnedMcpName[];
}>;

export type AgentRole = Readonly<{
  id: string;
  sharesBodyOf?: string;
  claude: ClaudeAgentSpec | null;
  opencode: OpenCodeAgentSpec;
}>;

export function agentHosts(role: AgentRole): readonly HostName[] {
  return role.claude === null ? ["opencode"] : ["claude", "opencode"];
}

export const VERIFIER_AGENT = "oso-verifier";
export const EXPLORER_AGENT = "oso-explorer";

export const APPLIER_AGENT_BY_TIER: Readonly<Record<Tier, string>> = {
  light: "oso-applier-light",
  default: "oso-applier",
  strong: "oso-applier-strong",
};

const APPLIER_ROLE: AgentRole = {
  id: APPLIER_AGENT_BY_TIER.default,
  claude: { description: "Implements exactly one oso-code assignment — a plan slice, a debt cleanup, judge findings, or a diagnosis packaged as a ledger. Launched by the /plan, /quick and /debug orchestrators — not for direct use.", model: "sonnet", tools: ["Read", "Edit", "Write", "NotebookEdit", "Glob", "Grep", "Bash", "mcp__plugin_oso-code_context7__resolve-library-id", "mcp__plugin_oso-code_context7__query-docs"] },
  opencode: { description: "Implements exactly one oso-code assignment: a plan slice, debt cleanup, accepted judge findings, or a diagnosis packaged as a ledger. Launched by the plan, quick, and debug orchestrators; not for direct use.", denies: ["subagent", "question", "todowrite", "webfetch", "websearch", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: ["context7"] },
};

const APPLIER_TIER_VARIANTS: readonly AgentRole[] = (["light", "strong"] as const).map((tier) => ({
  id: APPLIER_AGENT_BY_TIER[tier],
  sharesBodyOf: APPLIER_ROLE.id,
  claude: null,
  opencode: { ...APPLIER_ROLE.opencode, description: `The ${APPLIER_ROLE.id} on the ${tier} tier's model; not for direct use.` },
}));

export const AGENT_ROLES: readonly AgentRole[] = [
  APPLIER_ROLE,
  ...APPLIER_TIER_VARIANTS,
  {
    id: VERIFIER_AGENT,
    claude: { description: "Independently verifies one implemented fix against its criteria and the project's zero-warnings bar. Judges only — never edits files. Launched by the /debug orchestrator after each apply.", model: "sonnet", tools: ["Read", "Glob", "Grep", "Bash"] },
    opencode: { description: "Independently verifies one implemented fix against its criteria and the project's zero-warning bar. Judges only and never edits source files.", denies: ["edit", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: [] },
  },
  {
    id: EXPLORER_AGENT,
    claude: { description: "Read-only explorer for oso-code: maps the code a question names and returns a compact, cited answer. Launched by the oso-code orchestrators; never edits.", model: "sonnet", tools: ["Read", "Glob", "Grep", "Bash"] },
    opencode: { description: "Read-only explorer for oso-code: maps the code a question names and returns a compact, cited answer; never edits.", denies: ["edit", "fallow_fix_apply", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: [] },
  },
  {
    id: "oso-debt-sweep",
    claude: null,
    opencode: { description: "Fresh-context judge for the debt-sweep skill: judges code debt and frozen-ledger conformance separately and never edits.", denies: ["edit", "fallow_fix_apply", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: ["fallow"] },
  },
  {
    id: "oso-doubt-pass",
    claude: null,
    opencode: { description: "Fresh-context judge for the doubt-pass skill: attacks a candidate ledger using only intent, surface map, and bare decisions, and never edits.", denies: ["glob", "grep", "edit", "shell", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: [] },
  },
  {
    id: "oso-security-reviewer",
    claude: null,
    opencode: { description: "Fresh-context judge for the security-pass skill: reviews the supplied change surface as a judge and never edits, commits, or asks back.", denies: ["edit", "subagent", "question", "todowrite", "webfetch", "websearch", "oso_plan_approve", "oso_plan_cancel"], mcpServersTheClaudeTwinLists: [] },
  },
];

export type SkillStub = Readonly<{
  id: string;
  description: Readonly<Record<SkillHost, string>>;
  argumentHint: Readonly<Record<SkillHost, string>> | null;
  disableModelInvocation: boolean;
  referenceHosts: readonly SkillHost[];
}>;

export const SHARED_REFERENCE_HOSTS: readonly SkillHost[] = ["opencode"];

export const SKILL_STUBS: readonly SkillStub[] = [
  {
    id: "debt-sweep",
    description: { opencode: "Whole-change judge after functionality is confirmed, on two axes — code debt (dead code, duplication, over-documentation, rubric violations) and ledger conformance (the assembled change against the frozen decisions that shaped it). Reports both with evidence in separate sections — it never edits anything; fixes are applied by a separate applier. Use when a plan-mode change is complete, or when the operator asks to sweep a branch or recent work for debt." },
    argumentHint: { opencode: "[repository path] [base ref, e.g. main] [+ frozen ledger: bare decisions + scope] [+ other repositories with their base refs, read-only] [+ on re-invocation: every prior finding with its bare disposition]" },
    disableModelInvocation: false,
    referenceHosts: ["opencode"],
  },
  {
    id: "debug",
    description: { opencode: "Debugging and error-recovery mode for something that broke. Triages reproduce-first — reproduce, localize, reduce — then fixes it with a regression test through the apply/verify loop with a zero-warnings bar. Use when a bug, crash, or failing behavior needs diagnosis; also the landing point when a plan or quick ask turns out to be a bug." },
    argumentHint: { opencode: "[what is broken]" },
    disableModelInvocation: true,
    referenceHosts: ["opencode"],
  },
  {
    id: "doubt-pass",
    description: { opencode: "Fresh-context adversarial judge of a decision-ledger candidate. Launched by the plan orchestrator pre-freeze on irreversible-blast-radius triggers (migrations, security, or rollback surfaces); also invocable when the operator asks to stress a decision set. Reads only the intent, surface map, and bare decisions — never the author's rationale — and reports what is wrong, missing, or unconsidered. It judges only — never edits, never saves, never asks back." },
    argumentHint: { opencode: "[intent + surface map + bare decisions]" },
    disableModelInvocation: false,
    referenceHosts: [],
  },
  {
    id: "plan",
    description: { opencode: "Deep mode for substantial changes. Plans by the change's size and impact with operator-owned decisions, gets one Repaso-headed approval, then builds each slice itself under a verified receipt and its own commit, closed by one independent final review at a zero-warnings bar. Use for features, refactors, or architecture and contract decisions, in one repository or across several." },
    argumentHint: { opencode: "[change-name or what to build]" },
    disableModelInvocation: true,
    referenceHosts: ["opencode"],
  },
  {
    id: "quality-pass",
    description: { opencode: "Readability-only cleanup of touched code after functionality is confirmed. Verifies against the clean-code checklist, fixes what fails, and re-verifies — never changes behavior. Use when a change is functionally done, when the operator asks for cleanup or a quality pass, or as the closing step of quick and debug modes." },
    argumentHint: null,
    disableModelInvocation: false,
    referenceHosts: ["opencode"],
  },
  {
    id: "quick",
    description: { opencode: "Fast iteration mode for small, easily verifiable changes. Runs a one-exchange micro-intent, iterates with visible results, and closes with a quality pass. Use for visual tweaks, small fixes, and adjustments that fit in a handful of files." },
    argumentHint: { opencode: "[what to change or fix]" },
    disableModelInvocation: true,
    referenceHosts: ["opencode"],
  },
  {
    id: "roadmap",
    description: { opencode: "Auto mode for a queue of changes. Plans the whole queue with the operator — the children in order, the decisions that hold across all of them, and the policy that answers what surfaces later — takes one approval for the lot, then plans, executes and closes each child, sets aside any child that hits a decision only the operator can take, and chains the next. Use when several substantial changes are known up front and the operator wants to decide once." },
    argumentHint: { opencode: "[roadmap name or the changes to queue]" },
    disableModelInvocation: true,
    referenceHosts: ["opencode"],
  },
  {
    id: "security-pass",
    description: { opencode: "Fresh-context security judge of a change that has not shipped yet. Launched by the plan, quick, and debug orchestrators on operator acceptance before a commit, a push, or a PR, when the change touched auth, payments, or data-model surfaces. Runs the host's review path inside its dedicated agent over the invocation's selected scope. It judges only — never edits, never commits, never asks back." },
    argumentHint: { opencode: "[optional base ref for a branch range, e.g. main]" },
    disableModelInvocation: false,
    referenceHosts: ["opencode"],
  },
];
