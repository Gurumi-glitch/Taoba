#!/usr/bin/env bash
# Runs every gate from docs/agents/coding-standards.md. Fails on any warning.
set -euo pipefail
cd "$(dirname "$0")/.."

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
