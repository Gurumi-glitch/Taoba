# Pull Request Format & Writing Guide

Every pull request opened by a human or agent MUST follow this format and tone. Reviewers check it by reading; no CI job enforces it yet.

## Required Template

Use these exact five level-2 (`##`) headings in order:

```markdown
## Summary
You can now see how much a bus has slipped before you walk to the stop.

Tap a row in the Sheet and its Evidence panel opens under it: the plate, how many stops away the bus is, how old its position is, and every ETA the app has seen since you opened it. A row whose ETA keeps moving shows 已延後 3 次，共 +7 分 in orange, so you can judge it yourself instead of trusting one number.

## Linked Issues
Closes #8

## Type of Change
- [ ] Bug fix
- [x] New feature
- [ ] Breaking change
- [ ] Documentation update
- [ ] Refactor

## How to test
- Run `npm run tauri dev` and open 東山里 from the 附近 tab.
- Tap the 5068 row; check that the Evidence panel lists plate, position, data age and ETA history.
- Wait for two refreshes and check that the ETA history grows by one line each time.
- Run `cargo test --all-targets` and `npm test`.

## Screenshot (UI/UX, visual changes)
![Evidence panel open under a stop row](https://github.com/user-attachments/assets/00000000-0000-0000-0000-000000000000)
```

## Writing Style — Talk Like a Product-Minded Teammate

Write for a teammate who wants to understand what changed and try it out—not for a changelog parser.

- **Lead with the experience**: Start `## Summary` with what a rider can now do, see, or stop worrying about when they open the app.
- **Keep it human and conversational**: Short paragraphs, plain active verbs ("Tap the row…", "If the fetch fails, the bar turns orange…").
- **Skip robotic AI filler**: Never open with *"This PR comprehensively implements..."*, *"Leverages robust architecture..."*, or a raw bullet-point dump of every modified filename and struct name (the Git diff already shows files).
- **Use canonical vocabulary**: Stick to `GLOSSARY.md` terms (`Route`, `Direction`, `Stop`, `Trip`, `Trip change`, `Vehicle`, `Vehicle position`, `Data age`, `ETA`, `Scheduled time`, `Source label`, `Backing vehicle`, `ETA slip`, `Stalled vehicle`, `Evidence panel`).
- **Make `## How to test` actually runnable**: Give concrete tap or click paths and exact commands a reviewer can copy-paste. Say whether it was tried on Android, Linux desktop or both.

## Section Rules

1. **`## Summary`** — Required, non-empty, no leftover template placeholders (e.g., `[text]`).
2. **`## Linked Issues`** — At least one GitHub auto-link line using `Fixes #N`, `Closes #N`, or `Resolves #N` (case-insensitive; list one per line for multiple issues). Only write `None` for housekeeping PRs with no tracking issue.
3. **`## Type of Change`** — Keep the five canonical checkboxes (`Bug fix`, `New feature`, `Breaking change`, `Documentation update`, `Refactor`) and check (`[x]`) at least one.
4. **`## How to test`** — Required, non-empty, actionable steps or commands.
5. **`## Screenshot (UI/UX, visual changes)`** — Uploaded screenshots when anything on screen changes; for a change that differs between dark and light, show dark first. When nothing on screen changes, write `None` and no screenshots.

## Screenshot Hosting Rule (CRITICAL — Upload or Screenshot Branch, Never Feature Branches or Releases)

Temporary worktrees and feature branches get deleted after merge, and release assets download instead of opening when clicked. Screenshots therefore live in one of two places, and nowhere else.

- **ALLOWED**:
  - **GitHub Web UI upload**: Drag and drop PNGs into the PR editor (`https://github.com/user-attachments/assets/...` or `https://user-images.githubusercontent.com/...`).
  - **Agent / CLI: the `pr-screenshot-files` branch**: an orphan branch (no shared history with `main`) that only holds screenshots, one folder per PR. It is never deleted, rebased or force-pushed; commits are only appended. Embed each image by a link pinned to that branch's commit, so clicking it opens the image in the browser:
    ```sh
    # $DIR is the PR-scoped folder name (e.g. pr22 or the branch slug); $OUT holds the PNGs.
    git fetch -q origin pr-screenshot-files
    BASE=$(git rev-parse origin/pr-screenshot-files)
    SUB=$(for f in "$OUT"/*.png; do printf '100644 blob %s\t%s\n' "$(git hash-object -w "$f")" "$(basename "$f")"; done | git mktree)
    ROOT=$( (git ls-tree "$BASE" | grep -vP "\t$DIR\$"; printf '040000 tree %s\t%s\n' "$SUB" "$DIR") | git mktree)
    SHA=$(git commit-tree "$ROOT" -p "$BASE" -m "screenshots: $DIR")
    git push origin "$SHA:refs/heads/pr-screenshot-files"
    # Embed as:
    # ![Stop sheet](https://github.com/Gurumi-glitch/TaoyuanBusApp/raw/$SHA/$DIR/stop-sheet.png)
    ```
    This never checks the branch out, so it is safe from any worktree. The branch does not exist yet: the first PR that needs it creates it as an orphan (`git commit-tree` with no `-p`, then push).
    **Push the screenshot commit first**, before creating or editing the PR body that references `$SHA`, so every `raw/$SHA/...` link resolves when a reviewer opens the PR.
- **FORBIDDEN**:
  - Local filesystem or worktree paths (`/tmp/...`, `/home/...`, `file://...`).
  - Relative repo/worktree links (`./...`, `../...`, `screenshots/...`).
  - Release assets (`github.com/.../releases/download/...`): a click downloads the file instead of showing it.
  - Links to any other branch, to a branch name instead of a commit, or to `blob/` and `raw.githubusercontent.com/` URLs.
  - Committing temporary screenshot `.png` files into the PR git tree (outside the app's real icons and packaging assets).
