---
name: oso-fix
description: "Light skill for a small change or a bug outside oso-plan: restates the goal, reproduces a bug before touching code, fixes it with a regression check, then runs the project's checks at zero warnings and offers the debt-sweep review before a commit or push. Arms no state and blocks nothing; the operator decides. Use for a quick fix, a small adjustment, or diagnosing something that broke; recommends oso-plan when the change needs architecture or contract decisions."
argument-hint: "[what to change, or what broke]"
---

# Fix

The flow that follows this preface is the same on every host this harness runs on. It opens by pointing you at `references/opencode.md` — what it leaves to this host: the paths it resolves and how the judges are reached.


# Fix

A small change or a bug, outside the PLAN mode. This skill arms no state and blocks nothing: it keeps the bar high and leaves every decision to the operator.

## Files this flow reads

- `references/<host>.md` beside this file — read ALWAYS by this flow, now: the paths it interpolates and how the judges are reached. "Your host" below means this file.
- `_shared/rubric.md` — read at the first edit: its Hard blockers and its Debt markers, the inline comment among them, bind you while you write.

## 1. Goal and size

Say in one or two sentences what changes and how the operator will see it worked: a screen state, a command output, a passing test. Ask exactly one question only when you cannot tell what to change.

Recommend the PLAN mode instead, in one sentence with the reason, when the change needs architecture or contract decisions the operator has not made, touches a data model, auth or payments, spans new business logic across three or more files, or cannot be verified quickly. The operator decides; if they continue here, continue.

Something that worked and broke is a bug: follow §2b. Anything else follows §2a.

## 2a. A change

Work in small increments that each show a result: run the app, the affected test, or the command. A decision the operator has not made — a library, a contract, a visible behavior — goes to them as options with their tradeoffs and your recommendation. Stay inside the goal; new wants are welcome, silent scope growth is not. When the change touches a front surface, follow the project's `DESIGN.md` and `PRODUCT.md` where they exist.

## 2b. A bug

1. **Reproduce before reading code.** Capture the exact command or steps and the observed failure against what was expected, verbatim. A flaky failure is reproduced, never rerun until it passes. No reproduction, no fix: report what you tried and your ranked hypotheses; the operator may order a fix on a hypothesis, and you say it rests on one.
2. **Localize and reduce** with evidence — bisect, targeted output, a minimal case — never a guess.
3. **The regression check, before the fix.** When the project has a test harness, a test that fails without the fix. When it has none, a command or script that reproduces the failure. When neither is possible, say so; never invent a test.
4. **Fix** the root cause with the smallest change, then run the regression check again: it passes now.

Breakage the change did not cause is never fixed in passing: name it and let the operator decide.

## 3. Close

1. **The checks, always.** Discover the project's own lint, type, test and build commands — package.json scripts, Makefile, CI config — and run them to zero warnings: a warning left standing fails, whether or not it predates the change. When none exist, say what you searched.
2. **Offer the review, never require it**, before the operator commits or pushes: the debt-sweep judge in its own fresh context, with no ledger, so its conformance axis answers `Conformance: skipped — no ledger provided` and the debt axis alone decides. Its scope follows the moment:
   - before a commit, no base ref: the judge reviews the uncommitted changes;
   - before a push, the base ref is `git merge-base HEAD @{upstream}`, or the merge base with the default branch when the branch has no upstream, so the judge sees everything the branch adds;
   - across several repositories, one review per repository, each with its own base.
3. **On acceptance**, invoke the judge and bring its findings to the operator grouped: the ones you fix, one line each, and the ones that need their decision. Fix each accepted finding with the smallest behavior-preserving edit, then run the checks of step 1 again to zero warnings. Invoke the judge again only when the operator asks, with every earlier finding and its bare disposition; three rounds is the cap.
4. **Security.** When the change touched auth, payments or a data model, also offer the security-pass judge, with the same base ref as step 2.
5. Commit or push only when the operator asks, as a conventional commit.
