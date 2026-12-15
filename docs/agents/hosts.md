# Hosts

Agents run on two hosts: the owner's PC and Claude Code cloud containers.
`CLAUDE_CODE_REMOTE=true` marks the cloud; `/etc/os-release` says Arch on the
PC and Ubuntu in the cloud. Everything not listed here is the same on both.

## How many agents at once

Each agent sets `CARGO_BUILD_JOBS=4`.

- PC: at most three agents at once, counting implementers, reviewers and PR
  openers together.
- Cloud: at most `nproc / 4` agents that build or run tests, so one on
  today's 4 cores; agents that only read, such as reviewers, may run beside
  it. Builds are what fill the cores: on 2026-12-15 the first gate in a new
  worktree compiled every crate in 275 s with nothing beside it; a warm gate
  took 38 s.

On both, a review that spawns its own sub-reviews runs them one after
another, and benchmarks run with no other agent running.

## Tools

`scripts/check.sh` and `scripts/gate.sh` run on both hosts. verify-taoba and
`npm run test:e2e` run on both once
`.agents/skills/verify-taoba/taoba-verify doctor` passes; it prints the
install command for each missing tool.

| Needed for | PC (Arch) | Cloud (Ubuntu 24.04) |
|---|---|---|
| Node matching `package.json` `engines`: everything | the default node 20.18 is too old: `export PATH="$(mise where node@24)/bin:$PATH"` | node 22 on `PATH` fits; `/opt/node24` is also there |
| Build deps, `shellcheck`, `actionlint`, `zizmor`, `gitleaks`: the gate and the pre-push hook | installed | the environment's setup script installs them |
| `scripts/android-clippy.sh` | the NDK under `~/Android/Sdk/ndk/<version>`, newest picked | `$ANDROID_NDK_LATEST_HOME` (`/opt/android-ndk-r30`) and the `aarch64-linux-android` rustup target, from the setup script; without them, leave the check to CI's `android-check` |
| Android phone or emulator | `~/Android/Sdk`; set `ANDROID_HOME` yourself | not available |

## Pushing

- PC: push any branch you created.
- Cloud: push only the branch the session names. Ask the owner before
  pushing another, such as a second PR group's branch.
- Cloud: the pre-push hook runs zizmor without the session's GitHub token,
  which github.com refuses, so zizmor skips its online audits, such as
  `known-vulnerable-actions`.
