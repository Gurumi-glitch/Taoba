# Working with the owner

Rules the owner set for every agent on this repo, whatever tool it runs in.

## Talking to the owner

- Write everything the owner reads in Traditional Chinese (zh-TW): replies,
  status lines and the short notes before a command. Never Simplified Chinese.
  Code, paths, commands and quoted output stay as they are. Issues, PRs,
  commits and docs stay in English, except `README.md`, which is written in
  Traditional Chinese for riders.
- The repo is public. Never write the owner's phone model, OS version, serial
  number or measured pixel ratio in anything pushed to GitHub: issues, PR
  bodies, commits, docs, branches. Write "an Android phone" or "smartphones in
  general", and test devices as phones in general.
- Report concisely; drop grammar before you drop a fact.
- Mark a claim you have not verified as not yet checked. A later correction
  costs the owner more than an honest "not yet checked" up front.

## Deciding

- Settle details yourself and report the choice; ask the owner only about
  direction. Weigh details by battery use, performance and efficiency,
  accessibility, no clutter, easy reading, a codebase that stays easy to
  maintain, and modern UI/UX. Where an established rule exists (WCAG, Material,
  Android guidance), follow it instead of inventing one.
- Never change an approved design silently. Say what you want to change and
  why before you change it.
- Redesign a UI change in the design system and canvas artifacts
  (`docs/design/SOURCE.md`) first. The owner judges UI by looking at it, so
  code follows only after the owner approves the artifacts.
- The UI/UX overhaul's decisions are on issue #67 and its sub-issues. Do not
  reopen them.

## Branches and pull requests

- Others work in the main checkout at the same time. Start new work in a new
  worktree cut from freshly fetched `origin/main`, then run `npm ci` in it:

  ```sh
  git fetch origin
  main=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
  git worktree add -b <branch> "$main-wt-<name>" origin/main
  ```

  Never switch branches inside the main checkout.
- When a batch of tickets fixes unrelated bugs, open one PR per group (same
  area or same cause), each branched off `main`. Stack a PR on another only
  when its code depends on it or conflicts with it
  (`git merge-tree --write-tree a b` shows conflicts).
- Merge PRs with a merge commit unless the owner asks otherwise. Do not
  rewrite a branch just to make it rebase-able.

## Releases

- A release starts from a version bump PR: it changes the version in
  `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`,
  `src-tauri/Cargo.lock` and `.agents/skills/verify-taoba/features/about.md`.
- Merging it to `main` is the whole release step. `release.yml` builds every
  package into a draft Release for `v<version>`, and the owner publishes the
  draft, which creates the tag. Do not push a tag yourself; a cloud session
  cannot.
- A pushed `v*` tag still builds a draft. Whichever of the two runs first
  builds the version, and the other stops.
- When the build fails, rerun its failed jobs; the run builds nothing when the
  version already has a draft or a Release.

## Tools

- For code questions, use the codebase-memory MCP server first when your tool
  has it; fall back to reading and searching files.
- For web searches, use the owner's SearXNG MCP server first when your tool
  has it, with at most two requests in flight (it rate-limits); fall back to
  another search when its results are poor.

## Hosts

Read `docs/agents/hosts.md` before you install a tool, start another agent
or push: the owner's PC and cloud containers differ in those.
