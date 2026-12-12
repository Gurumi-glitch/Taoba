## Agent skills

### Issue tracker

Issues live in GitHub Issues of Gurumi-glitch/TaoyuanBusApp, read and written
through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The repo uses the default five labels: needs-triage, needs-info,
ready-for-agent, ready-for-human and wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

One context: root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.

## Working with the owner

Before starting work, read `docs/agents/workflow.md`: the language the owner
reads, what never goes into this public repo, which decisions to settle
yourself, how to branch and split pull requests, and how many agents may run
at once. `AGENTS.md` links to this file, so every agent tool reads the same
rules.

## Coding standards

Before writing, reviewing or briefing code, read
`docs/agents/coding-standards.md` and follow it. Point subagent briefs at it.

## Commits and pull requests

Commit messages follow `docs/agents/commit-format.md`, Conventional Commits
with a `Refs: #<issue>` footer. PR bodies follow `docs/agents/pr-format.md`,
five headings with screenshots uploaded or on the `pr-screenshot-files` branch.
Point subagent briefs at both.

## Before a push

Before pushing changes outside `docs/` and `*.md`, the orchestrator runs
`scripts/check-ci-security.sh`, which runs actionlint, zizmor and gitleaks.
The pre-push hook, installed by `npm ci`, runs it; never push with
`--no-verify`. On every push to `main` and every pull request into `main`,
`secret-scan.yml` runs the script again, `ci.yml` runs `scripts/gate.sh` and
`pr-body.yml` checks the PR body.

## Reviews of subagent work

When subagents implement tickets, the orchestrator runs
`/mattpocock-skills:code-review` and `/verify-taoba` once, after the last
ticket, on the branch the PR will merge, before it opens that PR. Implementer
subagents run neither; they stop at the gates in
`docs/agents/coding-standards.md`. Put this rule in every implementer brief.
