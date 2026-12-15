#!/usr/bin/env bash
# Lints the Android library target with the NDK's clang. Needs the
# aarch64-linux-android rustup target and a built dist/ (npm run build).
set -euo pipefail
cd "$(dirname "$0")/.."

ndk=${ANDROID_NDK_LATEST_HOME:-}
if [ -z "$ndk" ] && [ -d ~/Android/Sdk/ndk ]; then
	ndk=$(find ~/Android/Sdk/ndk -maxdepth 1 -mindepth 1 | sort -V | tail -n 1)
fi
if [ -z "$ndk" ]; then
	echo "no Android NDK: set ANDROID_NDK_LATEST_HOME or install one under" \
		"$HOME/Android/Sdk/ndk (docs/agents/hosts.md)" >&2
	exit 1
fi

toolchain="$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin"
api_clang=$(find "$toolchain" -maxdepth 1 -name 'aarch64-linux-android*-clang' | sort -V | head -n 1)
CC_aarch64_linux_android="$api_clang" \
	AR_aarch64_linux_android="$toolchain/llvm-ar" \
	cargo clippy --manifest-path src-tauri/Cargo.toml --lib --target aarch64-linux-android -- -D warnings
