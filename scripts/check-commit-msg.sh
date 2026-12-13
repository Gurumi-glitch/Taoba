#!/usr/bin/env bash
set -euo pipefail

types="feat|fix|refactor|perf|test|docs|build|ci|style|chore|revert"
header_re="^($types)(\([^)]+\))?!?: [a-z\`].*[^. ]$"
msg=$(grep -v '^#' "$1")
header=$(head -n1 <<<"$msg")
fail() {
	echo "commit message: $1 (docs/agents/commit-format.md)" >&2
	exit 1
}

[[ $header == Merge\ * ]] && exit 0
[[ $header != fixup!\ * ]] ||
	fail "no fixup! commits; amend the last commit or redo the branch's commits"
[[ $header =~ $header_re ]] ||
	fail "header must be '<type>(<Scope>)!: <lowercase subject>' with no period"
((${#header} <= 100)) || fail "header is over 100 characters"
[[ ! $header =~ \#[0-9] ]] || fail "the header names no issue; put it in a Refs line"
[[ -z $(sed -n 2p <<<"$msg") ]] || fail "line 2 must be blank"
long=$(awk 'length > 100' <<<"$msg")
[[ -z $long ]] || fail "line over 100 characters: $long"
bad_refs=$(grep -E '^Refs:' <<<"$msg" | grep -vE '^Refs: #[0-9]+$' || true)
[[ -z $bad_refs ]] || fail "write one 'Refs: #<issue>' per line, got: $bad_refs"
! grep -qE 'Generated with \[|/code/session_' <<<"$msg" ||
	fail "no tool footer or agent session link"
after_coauthor=$(awk '/^Co-Authored-By:/ { seen = 1; next }
	seen && NF { print }' <<<"$msg")
[[ -z $after_coauthor ]] || fail "Co-Authored-By trailers come last"
