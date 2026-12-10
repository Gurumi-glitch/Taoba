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
| `build` | changes `Cargo.toml` or `package.json` dependencies, packaging or the build |
| `ci` | changes `.github/workflows/` |
| `style` | changes formatting only, no code meaning |
| `chore` | does upkeep that fits no other type, such as `.gitignore` |
| `revert` | reverts an earlier commit |

A commit that does two of these is two commits.

## Scope

The scope names the part of the app a rider sees and works with: `Map`, `Sheet`, `Stop Row`, `Evidence Panel`, `Search`, `Favorites`. For work the rider never sees, use the `GLOSSARY.md` term it serves (`ETA`, `Trip change`, `Vehicle position`) or the module name from `docs/architecture.md` (`ebus client`).

- Use the user-visible name: `fix(Stop Row)`, not the module path `src/lib/StopRow.svelte` or `ui`.
- Omit the scope when the commit spans several parts or none, as with most `docs`, `build`, `ci` and `chore` commits.

## Subject

- English, imperative, starting with a lowercase verb: `show the cancel reason under a cancelled Trip`.
- No period at the end.
- The whole header line, type and scope included, is at most 100 characters.
- The issue number goes in the `Refs` footer, not the subject.

## Body

- One blank line after the header.
- Say what changed and why, in whole sentences. The diff already shows how.
- Lines are at most 100 characters.

## Footers

One blank line after the body, one per line, in this order:

1. `BREAKING CHANGE: <what breaks and what to do>`, when saved favorites, a setting or a command stops working. A `!` before the colon in the header says the same thing.
2. `Refs: #<issue>`, one line per issue. Leave it out only for housekeeping commits that have no ticket.
3. `Co-Authored-By:` trailers, last.

## `[skip ci]`

The repo has no CI workflow yet; this rule applies once `.github/workflows/` exists. `[skip ci]` is only for a planning commit, such as an ADR or a spec, pushed to `main` before implementation starts, so that later agents' worktrees can sync it. Other commits do not carry it, docs-only ones included. GitHub reads it from the head commit of every push and every pull request event and then skips every workflow, so the pull request shows no checks at all. GitHub matches the bare string anywhere in the message, so a commit that only mentions the marker also skips CI; name it in words, such as the skip-ci marker. Never leave a `[skip ci]` commit at the head of a branch you push for a pull request. Push it with a later commit that has no `[skip ci]`, or leave the marker out.

## Merges and reverts

- Merge commits keep git's default `Merge branch '<branch>'` header.
- A revert is `revert: <header of the reverted commit>`, with `This reverts commit <sha>.` and the reason in the body.

## Examples

```text
fix(Stop Row): keep a cancelled Trip at its scheduled place in the list

Cancelled Trips sorted to the bottom with 末班已過, so a rider missed that the
16:40 bus was gone. They now sort by their Scheduled time.

Refs: #8
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```

```text
feat(Evidence Panel): add the ETA history since the app opened

Refs: #8
```

```text
test(ebus client): parse stopArrivals time strings from saved samples

Refs: #4
```

```text
docs: record the stop row states in the design system

Refs: #9
```
