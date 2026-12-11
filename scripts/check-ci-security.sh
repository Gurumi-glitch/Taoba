#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

actionlint
zizmor --no-progress .github/workflows
gitleaks git --redact --no-banner .
