## Agent skills

### Issue tracker

GitHub Issues of Gurumi-glitch/Taoba, through the `gh` CLI. See
`docs/agents/issue-tracker.md`.

### Triage labels

See `docs/agents/triage-labels.md`.

### Domain docs

One context: root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.

## Working with the owner

Before starting work, read `docs/agents/workflow.md`.

When a question for the owner is about visuals or animation, render a small
HTML mock in the chat before you ask it. The mock puts the options side by
side, marks the problem spot, or plays the animation, so the owner sees which
visual choice they are deciding. In T3 Code, call `html_preview`, then
`html_render`. Ask the question in words after the mock.

A cloud session has no T3 Code, so it draws the mock in the prototype canvas
instead (`docs/design/SOURCE.md`). Read the 桃園公車 design system first and use
its tokens, components, type scale and wording; invent none of them. Add one
board per option, named `Proto<issue>-<option>` like `Proto132-A`, with the
problem spot marked. Post the canvas link and the board names on the issue,
and ask the question there. Make no new artifact.

Once the owner approves an option, from a T3 Code mock or a board, put the
approved screen into the design system and the canvas as the formal design
before any code follows (`docs/agents/workflow.md`).

## Coding standards

Before writing, reviewing or briefing code, read
`docs/agents/coding-standards.md` and follow it. Point subagent briefs at it.

## Commits and pull requests

Commit messages follow `docs/agents/commit-format.md`; PR bodies follow
`docs/agents/pr-format.md`. Point subagent briefs at both.

## Before a push

Never push with `--no-verify`: the pre-push hook, installed by `npm ci`,
runs `scripts/check-ci-security.sh`.

## Reviews of subagent work

When subagents implement tickets, the orchestrator runs the `code-review` skill
and the `verify-taoba` skill (`.agents/skills/verify-taoba/SKILL.md`) once,
after the last ticket, on the branch the PR will merge, before it opens that
PR. Implementer subagents run neither; they stop at the gates in
`docs/agents/coding-standards.md`. Put this rule in every implementer brief.
