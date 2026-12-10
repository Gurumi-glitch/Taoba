## Agent skills

### Issue tracker

Issues live in GitHub Issues of Gurumi-glitch/TaoyuanBusApp (gh CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five labels: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` + `docs/adr/`. See `docs/agents/domain.md`.

## Coding standards

Before writing, reviewing or briefing code, read `docs/agents/coding-standards.md` and follow its rules. Point subagent briefs at it.

## Commits and pull requests

Every commit message follows `docs/agents/commit-format.md` (Conventional Commits, `Refs: #<issue>` footer). Every pull request body follows `docs/agents/pr-format.md` (five headings, screenshots uploaded or on the `pr-screenshot-files` branch). Point subagent briefs at both.

## Reviews under implement-spec

When work runs through `/mattpocock-skills:implement-spec`, the orchestrator runs `/mattpocock-skills:code-review` and `/verify-taoba` once, at the end, on the integration branch. Implementer subagents run neither: they stop at the gates in `docs/agents/coding-standards.md`. Put this line in every implementer brief.
