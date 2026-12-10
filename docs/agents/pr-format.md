# Pull Request Format & Writing Guide

Every pull request opened by a human or agent MUST follow this format and tone. It is enforced automatically by `.github/workflows/pr-format.yml`.

## Required Template

Use these exact five level-2 (`##`) headings in order:

```markdown
## Summary
You can now point ProjectNeon at an actual local Markdown folder (or Obsidian vault) and manage your daily quests straight from the Base!

Click the glowing Quest Board in the loft and a centered panel pops up with `Today`, `Quests`, and `Inbox` tabs, four-state checkboxes (`[ ]` / `[/]` / `[x]` / `[-]`), and an amber untriaged counter. When you check something off or add a new quest, we only touch that exact line—if you already changed it in Obsidian, ProjectNeon backs off and refreshes rather than overwriting your edit.

## Linked Issues
Closes #14

## Type of Change
- [ ] Bug fix
- [x] New feature
- [ ] Breaking change
- [ ] Documentation update
- [ ] Refactor

## How to test
- Drop a `today.md` and `inbox.md` into a test folder and run `cargo run -- --workspace <folder>`.
- Click the Quest Board hologram on the Base canvas; try filtering by status, toggling a checkbox, and adding a new quest, then hit `Esc` to close.
- Edit a line in your text editor while the panel is open and make sure ProjectNeon picks up the change without losing your prose.
- Run `cargo test --all-targets` and `/verify` (`base,quest_board`).

## Screenshot (UI/UX, visual changes)
![Quest Board open over Base](https://github.com/user-attachments/assets/00000000-0000-0000-0000-000000000000)
```

## Writing Style — Talk Like a Product-Minded Teammate

Write for a teammate who wants to understand what changed and try it out—not for a changelog parser.

- **Lead with the experience**: Start `## Summary` with what a user can now do, see, or stop worrying about when they open the app.
- **Keep it human and conversational**: Short paragraphs, plain active verbs ("Click the Quest Board…", "If Obsidian edited it first, we back off…").
- **Skip robotic AI filler**: Never open with *"This PR comprehensively implements..."*, *"Leverages robust architecture..."*, or a raw bullet-point dump of every modified filename and struct name (the Git diff already shows files).
- **Use canonical vocabulary**: Stick to `GLOSSARY.md` terms (`Base`, `Operator`, `Harness`, `Jack-in`, `Workspace`, `Mission`, `Quest`, `Station`, `Snapshot`, `Battle Report`, `Session`, `Steer`).
- **Make `## How to test` actually runnable**: Give concrete click paths and exact commands a reviewer can copy-paste.

## Section Rules (Enforced by CI)

1. **`## Summary`** — Required, non-empty, no leftover template placeholders (e.g., `[text]`).
2. **`## Linked Issues`** — At least one GitHub auto-link line using `Fixes #N`, `Closes #N`, or `Resolves #N` (case-insensitive; list one per line for multiple issues). Only write `None` for housekeeping PRs with no tracking issue.
3. **`## Type of Change`** — Keep the five canonical checkboxes (`Bug fix`, `New feature`, `Breaking change`, `Documentation update`, `Refactor`) and check (`[x]`) at least one.
4. **`## How to test`** — Required, non-empty, actionable steps or commands.
5. **`## Screenshot (UI/UX, visual changes)`** — Uploaded screenshots when anything on screen changes. When nothing on screen changes, write `None` and no screenshots, even if the PR touches `src/ui/` or `assets/` (a refactor whose `/verify` run matches the baseline). The `/verify` result still goes in the PR body.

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
    # ![Base overview](https://github.com/Gurumi-glitch/ProjectNeon/raw/$SHA/$DIR/base.png)
    ```
    This never checks the branch out, so it is safe from any worktree. CI accepts a `raw/<sha>/` link only when `<sha>` is on `pr-screenshot-files`.
    **Push the screenshot commit first**, before creating or editing the PR body that references `$SHA`. `pr-format.yml` fires immediately on `opened` / `edited` and checks `compareCommitsWithBasehead` against `pr-screenshot-files` on GitHub; if the PR is created or edited before the push lands, every `raw/$SHA/...` link fails until the screenshot branch is pushed and the check is re-run.
- **FORBIDDEN (rejected by CI)**:
  - Local filesystem or worktree paths (`/tmp/...`, `/home/...`, `/Users/...`, `file://...`, `C:\...`).
  - Relative repo/worktree links (`./...`, `../...`, `screenshots/...`).
  - Release assets (`github.com/.../releases/download/...`): a click downloads the file instead of showing it.
  - Links to any other branch, to a branch name instead of a commit, or to `blob/` and `raw.githubusercontent.com/` URLs.
  - Committing temporary screenshot `.png` files into the PR git tree (outside approved production `assets/base/`, `assets/operators/`, and the packaged app icon `packaging/project-neon.png`).
