#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

command -v shellcheck >/dev/null ||
	{ echo "install shellcheck: actionlint checks run: scripts with it" >&2 && exit 1; }
actionlint
# A cloud session's GitHub token reaches only this repository, and github.com
# refuses zizmor's online audits with it; there they are skipped instead.
if [[ ${CLAUDE_CODE_REMOTE:-} == true ]]; then
	env -u GH_TOKEN -u GITHUB_TOKEN zizmor --no-progress .github/workflows
else
	zizmor --no-progress .github/workflows
fi
gitleaks git --redact --no-banner .
