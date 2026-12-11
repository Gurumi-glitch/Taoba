#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

command -v shellcheck >/dev/null ||
	{ echo "install shellcheck: actionlint checks run: scripts with it" >&2 && exit 1; }
actionlint
zizmor --no-progress .github/workflows
gitleaks git --redact --no-banner .
