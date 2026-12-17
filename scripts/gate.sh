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
		echo "$file: $comments comment lines outside the external-API modules;" \
			"let a name, a type or a named constant carry the meaning" >&2
		bad=1
	fi
done < <(git ls-files 'src/*.ts' 'src/*.svelte' 'src-tauri/src/*.rs' \
	':!src/lib/bindings')
if ((total_comments * 20 > total)); then
	echo "comments: $total_comments of $total lines, over 5 %" >&2
	bad=1
fi
forbid() {
	local hits status=0
	hits=$(git grep -nE "$1" -- "${@:3}") || status=$?
	((status <= 1))
	if ((status == 0)); then
		printf '%s\n%s\n' "$2" "$hits" >&2
		bad=1
	fi
}
forbid 'ebus\.tycg\.gov\.tw' "only the ebus client calls the site" \
	src src-tauri/src ':!src-tauri/src/ebus.rs'
forbid '[Tt][Dd][Xx]|transportdata' "TDX is not a data source" \
	src src-tauri/src
forbid 'Result<[^;{]*, ?String>' "use a thiserror enum, not a String error" \
	src-tauri/src
forbid 'anyhow|Box<dyn (std::error::)?Error' \
	"define the module's error type with thiserror" src-tauri/src
forbid '^\s*(pub )?use [^;]*\{[^}]*,[^}]*\};' \
	"one item per line in a multi-item use, the last followed by an empty //" \
	src-tauri/src
forbid '^\s*(pub(\([a-z]+\))? )?type \w*Id\b' \
	"wrap an id in a newtype (struct RouteId(String)), not a type alias" \
	src-tauri/src
forbid '^\s*pub use ' "import from the defining module; no re-exports" \
	src-tauri/src
forbid '/home/|env::temp_dir|"/tmp' "use a TempDir guard, not a fixed path" \
	src src-tauri/src
forbid '#[0-9a-fA-F]{3,8}\b' "use a var(--...) token from tokens.css" \
	'src/*.svelte' 'src/*.css' 'src/*.ts'
forbid 'bigint' "no u64 or i64 in types sent to the UI" src/lib/bindings
forbid '\.css\?raw' "Vitest returns an empty string for .css?raw; read the file with node:fs" \
	src
forbid 'new Promise(<[^>]*>)?\(\(\w+\) => \(\w+ = ' \
	"hold a promise with deferred() from src/lib/deferred.ts" \
	src ':!src/lib/deferred.ts'
forbid '\bUint8Array\b' "use Uint8ClampedArray so computed pixel values clamp to 0..255 instead of wrapping" \
	src
forbid '^\s*(<[a-z][a-z0-9-]*\s[^>]*)?onpointer(up|cancel)(capture)?=' \
	"end a pointer gesture from <svelte:window>: a mouse is not captured until it drags, so its pointerup can land outside the element" \
	'src/*.svelte'
forbid "[\"']poll[\"']" \
	"only lib/poll.ts states a poll; a one-shot background request takes its Purpose in Rust, as check_route does" \
	src ':!src/lib/poll.ts' ':!src/lib/bindings' ':!*.test.ts'
forbid '\b(routes|stations|routeLine|unlistedRoutes)\([^()]*\)\s*(\.then\b|;|$)' \
	"ask for a list with fetchCommand from lib/poll.ts, which retries a failure until the list loads" \
	src ':!*.test.ts'
forbid 'with_extension\("tmp"\)|"[^"{}]*\.tmp"' \
	"name a temporary file uniquely (device_cache::replace); two writers of one fixed name cut each other's file short" \
	src-tauri/src
forbid 'device_cache::replace([^_a-z]|$)' \
	"save data the rider cannot fetch again, such as Favorites, with device_cache::replace_durably; replace skips the syncs, so a power loss can empty the file" \
	src-tauri/src ':!src-tauri/src/basemap.rs'
while read -r xml; do
	if awk '/<!--/,/-->/ { s = s "\n" $0 } END {
		while (match(s, /<!--([^-]|-[^-])*-->/)) {
			c = substr(s, RSTART + 4, RLENGTH - 7)
			if (index(c, "--")) exit 1
			s = substr(s, RSTART + RLENGTH)
		}
		if (match(s, /<!--/)) exit 1
	}' "$xml"; then :; else
		echo "$xml: '--' inside an Android XML comment makes aapt fail; name a token without its dashes" >&2
		bad=1
	fi
done < <(git ls-files 'src-tauri/icons/android/*.xml' 'src-tauri/icons/android/**/*.xml')
node scripts/check-feature-texts.mjs || bad=1
# A recorded answer no test parses hid that the app could not read sa.json
# (#203). These record endpoints the app never calls.
uncalled=" obuLls_route102.json routeInfo_route102.json routesByStopName_dongshanli.json "
while read -r sample; do
	name=${sample#samples/}
	if [[ $uncalled != *" $name "* ]] &&
		! git grep -qF "\"$name\"" -- src-tauri/src; then
		echo "$sample: no Rust test parses this recorded answer;" \
			"answer a command with it through sample(\"$name\")" >&2
		bad=1
	fi
done < <(git ls-files 'samples/*.json')
for commit in $(git rev-list --no-merges origin/main..HEAD); do
	scripts/check-commit-msg.sh <(git log -1 --format=%B "$commit") ||
		bad=1
done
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
