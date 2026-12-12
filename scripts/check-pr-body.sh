#!/usr/bin/env bash
set -euo pipefail

body=$(tr -d '\r')
fail() {
	echo "PR body: $1 (docs/agents/pr-format.md)" >&2
	exit 1
}
section() {
	awk -v h="## $1" '$0 == h { on = 1; next } /^## / { on = 0 } on' <<<"$body"
}

expected=$'## Summary\n## Linked Issues\n## Type of Change\n## How to test\n## Screenshot (UI/UX, visual changes)'
[[ $(grep '^## ' <<<"$body") == "$expected" ]] ||
	fail "use exactly these headings in order: ${expected//$'\n'/, }"
for name in "Summary" "How to test" "Screenshot (UI/UX, visual changes)"; do
	grep -q '[^[:space:]]' <<<"$(section "$name")" || fail "## $name is empty"
done
section "Linked Issues" | grep -qiE '^((fixes|closes|resolves) #[0-9]+|none)$' ||
	fail "## Linked Issues needs a 'Closes #N' line, or None"
boxes=$(section "Type of Change" | grep -E '^- \[[ x]\] ' | sed 's/^- \[[ x]\] //')
[[ $boxes == $'Bug fix\nNew feature\nBreaking change\nDocumentation update\nRefactor' ]] ||
	fail "keep the five Type of Change boxes"
section "Type of Change" | grep -q '^- \[x\]' || fail "check at least one Type of Change box"
! grep -qE 'Generated with \[|/code/session_' <<<"$body" ||
	fail "no tool footer or agent session link"
images=$(grep -oE '!\[[^]]*\]\([^)]*\)' <<<"$body" | sed -E 's/.*\(([^)]*)\)/\1/' || true)
allowed='^https://(github\.com/user-attachments/assets/|user-images\.githubusercontent\.com/|github\.com/Gurumi-glitch/Taoba/raw/[0-9a-f]{40}/)'
while read -r url; do
	[[ -z $url || $url =~ $allowed ]] ||
		fail "image $url must be an upload or pinned to a pr-screenshot-files commit"
done <<<"$images"
