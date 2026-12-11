# Commit message format

[Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/).
`scripts/check-commit-msg.sh` checks the shape. It runs as the commit-msg hook,
which `npm ci` installs, and in `scripts/gate.sh`. This file holds the choices
the script cannot check.

## Type

| Type | Use it when the commit |
|---|---|
| `feat` | adds something a user can see or do |
| `fix` | corrects behaviour that was wrong |
| `refactor` | changes code without changing behaviour |
| `perf` | makes something faster or smaller, measured |
| `test` | adds or corrects tests only |
| `docs` | changes documentation only, ADRs included |
| `build` | changes dependencies, packaging or the build |
| `ci` | changes `.github/workflows/` |
| `style` | changes formatting only, no code meaning |
| `chore` | does upkeep that fits no other type, such as `.gitignore` |
| `revert` | reverts an earlier commit |

A commit that does two of these is two commits.

## Scope

The scope names the part of the app a rider sees: `Map`, `Sheet`, `Stop Row`,
`Evidence Panel`, `Search`, `Favorites`. For work the rider never sees, use the
`GLOSSARY.md` term it serves (`ETA`, `Trip change`) or the module name from
`docs/architecture.md` (`ebus client`). Omit it when the commit spans several
parts or none.

## Subject and body

- The subject is English and imperative, and names no issue number.
- The body says what changed and why, in whole sentences. The diff shows how.
- `Refs: #<issue>` is required whenever the commit belongs to a ticket.
- Mark the commit with `BREAKING CHANGE:`, or `!` before the colon, when saved
  Favorites, a setting or a command stops working.
- A revert is `revert: <header of the reverted commit>`, with
  `This reverts commit <sha>.` and the reason in the body.

## The skip-ci marker

GitHub skips every workflow when the head commit of a push or pull request
event contains the bracketed `skip ci` string anywhere, even in a sentence that
only mentions it. Use it only on a commit pushed to `main` that changes no
code: documentation, an ADR or spec, images and other assets. Source, tests,
scripts, `.github/workflows/`, dependencies and build or app configuration
count as code. Never leave it at the head of a branch you push for a pull
request.

## Example

```text
fix(Stop Row): keep a cancelled Trip at its scheduled place in the list

Cancelled Trips sorted to the bottom with 末班已過, so a rider missed that the
16:40 bus was gone. They now sort by their Scheduled time.

Refs: #8
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```
