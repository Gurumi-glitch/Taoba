#!/usr/bin/env bash
# Builds the app, runs it on a private Xvfb display, screenshots it, stops it.
# Nothing opens on the owner's desktop. Usage: scripts/headless-shot.sh OUT.png
set -euo pipefail
cd "$(dirname "$0")/.."

out=$(realpath "$1")

# A build with the UI embedded, so no dev server is left to start or to stop.
npm run tauri build -- --debug --no-bundle >&2

# GTK picks Wayland when it can; unset it so the app draws on Xvfb only.
env -u WAYLAND_DISPLAY GDK_BACKEND=x11 \
	xvfb-run -a -s "-screen 0 1280x800x24" bash -c '
	src-tauri/target/debug/taoba &
	sleep 5
	import -window root "$1"
	kill $!
' _ "$out"

echo "$out"
