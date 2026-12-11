#!/usr/bin/env bash
# Runs every gate from docs/agents/coding-standards.md. Fails on any warning.
set -euo pipefail
cd "$(dirname "$0")/.."

# Comments only in the external-API modules; at most 5 % of all lines.
allowed=" src-tauri/src/ebus.rs src/lib/basemap.ts "
bad=0 total=0 total_comments=0
while read -r file; do
	read -r lines comments < <(awk '
		NF { n++ }
		/^[[:space:]]*(\/\/|\/\*|\*( |\/|$)|<!--)/ { c++ }
		END { print n + 0, c + 0 }' "$file")
	total=$((total + lines))
	total_comments=$((total_comments + comments))
	if ((comments > 0)) && [[ $allowed != *" $file "* ]]; then
		echo "$file: $comments comment lines outside the external-API modules" >&2
		bad=1
	fi
done < <(git ls-files 'src/*.ts' 'src/*.svelte' 'src-tauri/src/*.rs' \
	':!src/lib/bindings')
if ((total_comments * 20 > total)); then
	echo "comments: $total_comments of $total lines, over 5 %" >&2
	bad=1
fi
((bad == 0))

npx prettier --check .
npx eslint --max-warnings 0 .
npx svelte-check --fail-on-warnings
npx vitest run
npx vite build

(
	cd src-tauri
	cargo fmt --check
	cargo clippy --all-targets -- -D warnings
	cargo test
)

# cargo test rewrites the ts-rs bindings; they must match HEAD, not the index.
git diff --exit-code HEAD -- src/lib/bindings
untracked=$(git ls-files --others --exclude-standard src/lib/bindings)
if [ -n "$untracked" ]; then
	echo "uncommitted ts-rs bindings: $untracked" >&2
	exit 1
fi
