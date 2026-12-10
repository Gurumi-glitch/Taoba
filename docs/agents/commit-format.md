# Commit message format

Every commit follows [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/), with the type list of `@commitlint/config-conventional`. Reviewers check the format by reading; no hook or CI job enforces it.

```text
<type>(<Scope>)!: <subject>

<body>

Refs: #<issue>
Co-Authored-By: <name> <email>
```

`(<Scope>)`, `!`, the body and the `Co-Authored-By` footer are optional. `Refs` is required whenever the commit belongs to a ticket.

## Type

| Type | Use it when the commit |
|---|---|
| `feat` | adds something a user can see or do |
| `fix` | corrects behaviour that was wrong |
| `refactor` | changes code without changing behaviour |
| `perf` | makes something faster or smaller, measured |
| `test` | adds or corrects tests only |
| `docs` | changes documentation only, ADRs included |
| `build` | changes `Cargo.toml` dependencies, packaging or the build |
| `ci` | changes `.github/workflows/` |
| `style` | changes formatting only, no code meaning |
| `chore` | does upkeep that fits no other type, such as `.gitignore` |
| `revert` | reverts an earlier commit |

A commit that does two of these is two commits.

## Scope

The scope names the module or the part of the app a user sees and works with, such as `Server Racks`, `Quest Board`, `File Editor` or `Operator Console`. Use the name from `GLOSSARY.md` or the panel title when one exists.

- Use the user-visible name: `fix(Server Racks)`, not the module path `server_racks` or `ui`.
- Omit the scope when the commit spans several parts or none, as with most `docs`, `build`, `ci` and `chore` commits.

## Subject

- English, imperative, starting with a lowercase verb: `bind a pending delete to its Snapshot`.
- No period at the end.
- The whole header line, type and scope included, is at most 100 characters.
- The issue number goes in the `Refs` footer, not the subject.

## Body

- One blank line after the header.
- Say what changed and why, in whole sentences. The diff already shows how.
- Lines are at most 100 characters.

## Footers

One blank line after the body, one per line, in this order:

1. `BREAKING CHANGE: <what breaks and what to do>`, when a saved file, setting or command stops working. A `!` before the colon in the header says the same thing.
2. `Refs: #<issue>`, one line per issue. Leave it out only for housekeeping commits that have no ticket.
3. `Co-Authored-By:` trailers, last.

## `[skip ci]`

`[skip ci]` is only for a planning commit, such as an ADR or a spec, pushed to `main` before implementation starts, so that later agents' worktrees can sync it. Other commits do not carry it, docs-only ones included. GitHub reads it from the head commit of every push and every pull request event. It then skips both `ci.yml` and `pr-format.yml`, and the pull request shows no checks at all. GitHub matches the bare string anywhere in the message, so a commit that only mentions the marker also skips CI; name it in words, such as the skip-ci marker. Never leave a `[skip ci]` commit at the head of a branch you push for a pull request. Push it with a later commit that has no `[skip ci]`, or leave the marker out.

## Merges and reverts

- Merge commits keep git's default `Merge branch '<branch>'` header. commitlint skips them.
- A revert is `revert: <header of the reverted commit>`, with `This reverts commit <sha>.` and the reason in the body.

## Examples

```text
fix(Server Racks): bind a pending delete to the Snapshot it was asked for

Take Snapshot changed the selection under a pending delete, so confirming
deleted the new Snapshot. The confirmation now stores the Snapshot id.

Refs: #34
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```

```text
feat(Server Racks): add Git History with lazy commit detail

Refs: #34
```

```text
test: clean ui test scratch folders with RAII TempDir

Refs: #34
```

```text
docs: record review lessons in coding standards section 7

Refs: #34
```
