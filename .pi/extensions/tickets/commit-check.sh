#!/usr/bin/env bash
# The reference-transaction hook of git, see install-commit-check.sh. Gets node, and what git gives the hook.
node="$1" state="$2"

# Every devenv shell of an older worktree puts its own hook in the hooks folder again. Git runs that one
# after this one, so it is made to do nothing just before.
old="$(git rev-parse --git-path hooks)/reference-transaction"
if grep -qs commit-hook.ts "$old"; then
	# Moved over it in one step, another git can be running it.
	nothing="$(mktemp "$old.XXXXXX")"
	printf '#!/bin/sh\n' >"$nothing"
	chmod +x "$nothing"
	mv "$nothing" "$old"
fi

[ "$state" = prepared ] || exit 0
updates="$(cat)"
# Git also moves other refs, such as AUTO_MERGE while the files still have the markers of a conflict.
grep -qE ' (HEAD$|refs/heads/)' <<<"$updates" || exit 0
check="$(git rev-parse --show-toplevel 2>/dev/null)/.pi/extensions/tickets/commit-hook.ts"
[ -f "$check" ] || exit 0
exec "$node" "$check" <<<"$updates"
