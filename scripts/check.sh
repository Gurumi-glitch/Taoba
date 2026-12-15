#!/usr/bin/env bash
# Runs the tests that the changed files can affect: the inner loop before
# scripts/gate.sh. Without arguments it checks the files changed since
# origin/main, committed or not; with paths it checks those.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)

if (($# > 0)); then
	mapfile -t files < <(realpath -m --relative-to="$root" "$@")
	cd "$root"
else
	cd "$root"
	base=$(git merge-base origin/main HEAD)
	mapfile -t files < <({
		git diff --name-only "$base"
		git ls-files --others --exclude-standard
	} | sort -u)
fi

web=() rust=0 deleted_test_input=0
for file in "${files[@]}"; do
	case $file in
	src-tauri | src-tauri/*) rust=1 ;;
	*) if [ -e "$file" ]; then
		web+=("$file")
	elif [[ $file == src/* || $file == relay/* ]]; then
		deleted_test_input=1
	fi ;;
	esac
done

status=0
if ((deleted_test_input)); then
	npx vitest run || status=1
elif ((${#web[@]} > 0)); then
	npx vitest related --run "${web[@]}" || status=1
fi
if ((rust)); then
	# The whole suite: a filtered run rewrites src/lib/bindings without the
	# types whose tests it skipped.
	(cd src-tauri && cargo test) || status=1
	# The bindings hold only types, which no Vitest run checks.
	if [ -n "$(git status --porcelain -- src/lib/bindings)" ]; then
		echo "src/lib/bindings changed; commit it with the Rust change" >&2
		npx svelte-check --fail-on-warnings || status=1
	fi
fi
exit "$status"
