#!/usr/bin/env bash
# Measures the ETA path and the Map the same way every run.
#   scripts/bench.sh baseline   on a clean tree, before any speed work
#   scripts/bench.sh compare    after it; writes src-tauri/target/bench/report.md
set -euo pipefail
cd "$(dirname "$0")/.."

out=src-tauri/target/bench
cases=("station 13209" "route 1" "route 102" "nearby")

rust_bench() {
	(
		cd src-tauri
		env "$1=base" cargo test --release --lib ebus::bench::eta_path \
			-- --ignored --exact --nocapture
	)
}

ui_bench() {
	BENCH_LABEL=$1 npx vitest bench --run
}

network() {
	(
		cd src-tauri
		cargo test --release --lib ebus::bench::network_and_own_code_apart \
			-- --ignored --exact
	)
	mv "$out/network.json" "$out/network-$1.json"
}

map_bench() {
	npx vite build
	[ -d "$out/nlsc" ] || node scripts/map-bench.mjs record
	node scripts/map-bench.mjs "$1"
}

machine() {
	printf '%s, %s\n' "$(hostname)" \
		"$(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2 | xargs)"
}

baseline() {
	if [ -n "$(git status --porcelain)" ]; then
		echo "baseline needs a clean tree; commit or stash first" >&2
		exit 1
	fi
	mkdir -p "$out"
	(cd src-tauri && cargo test --lib commands_match_their_golden_outputs)
	rust_bench BENCH_SAVE_BASELINE
	ui_bench base
	network base
	map_bench base
	git rev-parse --short HEAD >"$out/base-commit"
	machine >"$out/base-machine"
}

row() {
	jq -nr --arg name "$1" --argjson base "$2" --argjson new "$3" \
		--arg unit "$4" '
		def r: . * 100 | round / 100;
		"| \($name) | \($base | r) \($unit) | \($new | r) \($unit) " +
		"| \($base / $new | r)x |"'
}

criterion_mean_us() {
	jq '.mean.point_estimate / 1000' \
		"src-tauri/target/criterion/$1/$2/estimates.json"
}

report() {
	echo "Technique: #1 100 倍速度要求"
	echo "Prompt used: (paste the prompt, or note what you changed)"
	echo "Project: TaoyuanBusApp"
	echo "Baseline metric: commit $(cat "$out/base-commit")"
	echo "Result metric: commit $(git describe --always --dirty)"
	echo "Verification: scripts/gate.sh passed (golden outputs, cargo test,"
	echo "  vitest); measured on $(machine)"
	echo "Verdict: (keep / adjust / drop)"
	echo "Notes: (fill in)"
	echo
	echo "| Own code, Rust (criterion mean) | baseline | now | speed-up |"
	echo "|---|---|---|---|"
	for name in "${cases[@]}"; do
		row "$name" "$(criterion_mean_us "$name" base)" \
			"$(criterion_mean_us "$name" new)" µs
	done
	echo
	echo "| UI render, jsdom (mean) | baseline | now | speed-up |"
	echo "|---|---|---|---|"
	for name in station route; do
		row "$name" "$(jq .latency.mean "$out/ui-$name-base.json")" \
			"$(jq .latency.mean "$out/ui-$name-new.json")" ms
	done
	echo
	echo "| Live site, median of 3 | baseline | now | speed-up |"
	echo "|---|---|---|---|"
	for name in "station 13209" "route 1"; do
		for part in networkMs ownCodeMs; do
			row "$name $part" \
				"$(jq --arg n "$name" ".[\$n].$part" "$out/network-base.json")" \
				"$(jq --arg n "$name" ".[\$n].$part" "$out/network-new.json")" ms
		done
	done
	echo
	echo "| Map, headless Chromium | baseline | now | speed-up |"
	echo "|---|---|---|---|"
	jq -r 'keys_unsorted[]' "$out/map-base.json" | while read -r name; do
		unit=ms
		[[ $name == *tiles ]] && unit=tiles
		row "$name" \
			"$(jq --arg n "$name" '.[$n]' "$out/map-base.json")" \
			"$(jq --arg n "$name" '.[$n]' "$out/map-new.json")" "$unit"
	done
}

compare() {
	if [ ! -f "$out/base-commit" ]; then
		echo "no baseline; run scripts/bench.sh baseline first" >&2
		exit 1
	fi
	if [ "$(machine)" != "$(cat "$out/base-machine")" ]; then
		echo "baseline was measured on $(cat "$out/base-machine")" >&2
		exit 1
	fi
	scripts/gate.sh
	rust_bench BENCH_COMPARE_BASELINE
	ui_bench new
	network new
	map_bench new
	report >"$out/report.md"
	cat "$out/report.md"
}

case "${1:-}" in
baseline) baseline ;;
compare) compare ;;
*)
	echo "usage: scripts/bench.sh baseline|compare" >&2
	exit 2
	;;
esac
