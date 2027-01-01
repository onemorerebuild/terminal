#!/usr/bin/env bash
# All worktrees share the check. It is in the config of git, where an older devenv.nix does not write.
set -e
installed="$(git rev-parse --path-format=absolute --git-common-dir)/commit-check"
install "$(dirname "$0")/commit-check.sh" "$installed"
git config hook.commit-check.command "\"$installed\" \"$1\""
git config hook.commit-check.event reference-transaction
