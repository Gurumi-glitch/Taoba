#!/usr/bin/env bash
# Lints the Android library target with the NDK's clang, on a Linux x86_64
# host. Needs the aarch64-linux-android rustup target and a built dist/
# (npm run build).
set -euo pipefail
cd "$(dirname "$0")/.."

fail() {
	echo "android-clippy: $1 (docs/agents/hosts.md)" >&2
	exit 1
}

ndk=${ANDROID_NDK_LATEST_HOME:-}
if [ -z "$ndk" ] && [ -d ~/Android/Sdk/ndk ]; then
	ndk=$(find ~/Android/Sdk/ndk -mindepth 1 -maxdepth 1 -type d | sort -V | tail -n 1)
fi
[ -n "$ndk" ] ||
	fail "no NDK; set ANDROID_NDK_LATEST_HOME or install one under $HOME/Android/Sdk/ndk"

toolchain="$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin"
[ -d "$toolchain" ] || fail "no Linux x86_64 toolchain at $toolchain"
api_clang=$(find "$toolchain" -maxdepth 1 -name 'aarch64-linux-android*-clang' | sort -V | head -n 1)
[ -n "$api_clang" ] || fail "no aarch64-linux-android clang in $toolchain"

CC_aarch64_linux_android="$api_clang" \
	AR_aarch64_linux_android="$toolchain/llvm-ar" \
	cargo clippy --manifest-path src-tauri/Cargo.toml --lib --target aarch64-linux-android -- -D warnings
