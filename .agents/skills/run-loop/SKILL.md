---
name: run-loop
description: >-
  Run Taoba's end-to-end delivery loop on GitHub issues: triage issues,
  implement in an isolated worktree, verify with gate and offline E2E,
  review, open and watch PRs, and merge on approval or green CI. Use when the
  owner invokes run-loop, asks to run the loop on an issue or batch of issues,
  or asks to triage and ship tickets.
---

# Run loop

Orchestrate Taoba's delivery loop from GitHub issue to merged pull request.
Follow `docs/agents/workflow.md`, `docs/agents/coding-standards.md`,
`docs/agents/commit-format.md`, `docs/agents/pr-format.md`,
`docs/agents/issue-tracker.md`, and `docs/agents/triage-labels.md` as the
single source of truth for their rules. Write every owner-facing message in
Traditional Chinese (zh-TW), including final summaries and handbacks, while
keeping GitHub issues, PRs, commits, and docs in English.

## Modes

- **Triage only** (`run-loop triage` or `run-loop triage #N...`): run Step 1
  on open `needs-triage` issues (or the named issues), report the
  classification, and stop before writing code.
- **Full loop** (`run-loop #N...`, default): run Steps 1 through 6 on the
  named issues. Group unrelated issues into separate worktrees and PRs per
  `docs/agents/workflow.md`.

## 1. Explore and triage

Read each issue through `gh` and check every claim against the codebase.
Search prior owner decisions with `git log -S` before changing existing
behaviour.

Classify each issue along two axes:

- **Readiness**: apply the matching label from `docs/agents/triage-labels.md`
  (`ready-for-agent`, `ready-for-human`, `needs-info`, `wontfix`).
- **Surface**: **visual** if the fix touches UI, layout, CSS, design tokens,
  or icons (`src/**/*.svelte`, `*.css`, `docs/design/**`,
  `src-tauri/icons/**`); **non-visual** otherwise.

Post the triage result as a GitHub issue comment so every run's findings
live in the ticket tracker rather than only in chat:

- **Ready to build** (`ready-for-agent`): record verified cause (`file:line`),
  scope, surface, and checkable acceptance criteria.
- **Needs owner decision or design artifact** (`needs-info`,
  `ready-for-human`, or a visual redesign needing design-artifact approval):
  record verified code evidence (`file:line` and prior commits), candidate
  options with trade-offs, and the specific decisions needed from the owner,
  so a local follow-up can resume discussion and design directly from the
  issue comments without re-investigating the codebase. For a visual
  decision, draw the options as boards in the prototype canvas and link them
  in the comment, as CLAUDE.md "Working with the owner" says.

**Done when** every issue has its triage comment and label on GitHub. Stop
and hand back if the mode is triage-only, or if the issue is `needs-info`,
`wontfix`, `ready-for-human`, or a visual redesign awaiting design-artifact
approval (`docs/agents/workflow.md`).

## 2. Implement in an isolated worktree

Cut a new worktree from freshly fetched `origin/main`, run `npm ci`, and
fix the issue's root cause by the rules in `docs/agents/coding-standards.md`.
Write or extend tests first and confirm each new test fails before the fix.
Iterate with `scripts/check.sh` (the loop in `docs/agents/coding-standards.md`).
Set `CARGO_BUILD_JOBS` and the number of agents by `docs/agents/hosts.md`.

An implementer brief points at the loop and at "Writing and designing code"
in `docs/agents/coding-standards.md`. "Mistakes not to repeat" is the
reviewer's list (Step 4).

**Done when** every acceptance criterion has a passing test and the main
checkout remains untouched on `main`.

## 3. Local deterministic gates

Run every applicable check in the worktree, once:

1. `scripts/gate.sh`
2. `npm run test:e2e` (offline desktop smoke test against `samples/`; needs
   `.agents/skills/verify-taoba/taoba-verify doctor` to pass)
3. `scripts/android-clippy.sh` whenever `src-tauri/` changed, on the hosts
   `docs/agents/hosts.md` lists for it

**Done when** every applicable check exits 0 with zero warnings.

## 4. Review, visual proof, and lesson encoding

- Run the `code-review` skill on `origin/main..HEAD`. Fix confirmed findings
  in at most two rounds, re-running Step 3 after each. After the second
  round, fix only real bugs (wrong behaviour, a duplicate request, a wrong
  error); list the rest in the PR body or a follow-up issue.
- For **visual** changes: capture headless proof with
  `.agents/skills/verify-taoba/SKILL.md` (and `docs/design/board-vs-app.md`
  when a canvas board applies) and push screenshots to `pr-screenshot-files`
  per `docs/agents/pr-format.md`.
- If this run uncovered a recurring or mechanically enforceable mistake: run
  `/no-prose` Steps 1–2 only (encode the rule into lint, `scripts/gate.sh`,
  or a test, verify it fails on a violation, and delete replaced prose; skip
  Step 3 ablation unless explicitly requested).

**Done when** every finding is fixed, listed in the PR body or filed as a
follow-up issue, and visual changes have pinned screenshots.

## 5. Open PR and watch CI

Commit atomically per `docs/agents/commit-format.md` (including `Refs: #<n>`).
Push without `--no-verify` so `scripts/check-ci-security.sh` runs. Validate
the PR body with `scripts/check-pr-body.sh`, open and link the PR, and watch
it until every check completes.

**Done when** every check (`gate`, `android-check`, `check`, `secret-scan`,
`audit`) reports success.

## 6. Merge and clean up

- **Visual changes, agent/rule docs, `.github/workflows/`, or security
  boundaries**: pause and present the PR link (and screenshots if visual) for
  owner approval before merging.
- **Non-visual code changes**: pause for owner confirmation unless the owner
  explicitly authorized merging on green CI in this run's prompt.

Once approved or authorized: merge with a merge commit (`--merge`), delete the
remote and local branch, remove the worktree, fast-forward local `main` to
`origin/main`, and unwatch the PR.

**Done when** `git worktree list` shows only the clean main checkout on the
merged commit.
