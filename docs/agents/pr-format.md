# Pull request format

Start from `.github/pull_request_template.md`. `scripts/check-pr-body.sh`
checks the headings, the linked issues, the Type of Change boxes and the image
links. `.github/workflows/pr-body.yml` runs it on every pull request. Run it
locally with `scripts/check-pr-body.sh < body.md`. This file holds what the
script cannot check.

## Writing

Write for a teammate who wants to understand what changed and try it out.

- Start `## Summary` with what a rider can now do, see, or stop worrying about.
  Example: "You can now see how much a bus has slipped before you walk to the
  stop."
- Write short paragraphs with plain active verbs, such as "Tap the row…". Skip
  openers like "This PR comprehensively implements…" and lists of every changed
  file.
- Use `GLOSSARY.md` terms.
- `## How to test` gives tap or click paths and commands a reviewer can copy,
  and says whether it was tried on Android, Linux desktop or both.
- `## Screenshot` shows every on-screen change, the dark theme first when dark
  and light differ. Write `None` when nothing on screen changes.

## Screenshots from an agent

Screenshots go on the orphan `pr-screenshot-files` branch, one folder per PR,
never in the PR's own tree. The branch only gains commits. Never delete, rebase
or force-push it. Push the screenshot commit before the PR body that links it:

```sh
# $DIR is the PR's folder name (e.g. pr22); $OUT holds the PNGs.
git fetch -q origin pr-screenshot-files
BASE=$(git rev-parse origin/pr-screenshot-files)
SUB=$(for f in "$OUT"/*.png; do printf '100644 blob %s\t%s\n' "$(git hash-object -w "$f")" "$(basename "$f")"; done | git mktree)
ROOT=$( (git ls-tree "$BASE" | grep -vP "\t$DIR\$"; printf '040000 tree %s\t%s\n' "$SUB" "$DIR") | git mktree)
SHA=$(git commit-tree "$ROOT" -p "$BASE" -m "screenshots: $DIR")
git push origin "${SHA}:refs/heads/pr-screenshot-files"
# Embed as:
# ![Stop sheet](https://github.com/Gurumi-glitch/TaoyuanBusApp/raw/${SHA}/${DIR}/stop-sheet.png)
```
