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

web=() rust=()
for file in "${files[@]}"; do
	case $file in
	src-tauri/*) rust+=("$file") ;;
	*) if [ -e "$file" ]; then web+=("$file"); fi ;;
	esac
done

# A Rust file under src-tauri/src/ maps to its module path, the prefix of its
# test names. Anything else in src-tauri/ can reach every test.
rust_filters() {
	local file module
	for file in "${rust[@]}"; do
		case $file in
		src-tauri/src/lib.rs | src-tauri/src/main.rs) return 1 ;;
		src-tauri/src/*.rs)
			module=${file#src-tauri/src/}
			module=${module%.rs}
			echo "${module//\//::}::"
			;;
		*) return 1 ;;
		esac
	done
}

status=0
if ((${#web[@]} > 0)); then
	npx vitest related --run "${web[@]}" || status=1
fi
if ((${#rust[@]} > 0)); then
	# Every run also exports every ts-rs binding, because a run that exports
	# only some of them rewrites src/lib/bindings/ipc.ts without the rest.
	if filters=$(rust_filters); then
		mapfile -t filters <<<"$filters"
		filters+=(export_bindings_)
	else
		filters=()
	fi
	(cd src-tauri && cargo test -- "${filters[@]}") || status=1
fi
exit "$status"
