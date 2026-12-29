#!/usr/bin/env bash
# Builds approved tickets one after another, see WORKFLOW.md.
# Usage: chain.sh <ticket file name without .md>...
set -euo pipefail

repo=$(git rev-parse --show-toplevel)
trees=~/.worktrees/$(basename "$repo")
base=feature/terminal
export CARGO_TARGET_DIR=$trees/target

for item in "$@"; do
  if ! git -C "$repo" show "$base:tickets/$item.md" | grep -qx 'status: Approved'; then
    echo "$item is not an approved ticket on $base"
    exit 1
  fi
done

mkdir -p "$trees/logs"
result="STOP for an unknown reason"
trap 'echo "$result" > "$trees/logs/signal"' EXIT

stop() {
  result="STOP $1"
  echo "$(date +%H:%M) STOP $1" >> "$trees/logs/chain.log"
  exit 1
}

agent() { # model, log, prompt
  pi -p -a --model "anthropic/$1:medium" "$3" > "$trees/logs/$2.log" 2>&1 < /dev/null
}

for item in "$@"; do
  git -C "$repo" worktree add -q "$trees/$item" -b "ticket/$item" "$base"
  cd "$trees/$item"

  agent claude-sonnet-5-6 "$item-build" "Create item 'tickets/$item.md' with the included unit tests. It is approved. Skip the full test, we will do that later. Commit on this branch, do not merge." || stop "$item: build failed"
  [ -n "$(git log --oneline "$base..HEAD")" ] || stop "$item: no commit"

  agent claude-opus-5-6 "$item-review" "Review item 'tickets/$item.md': the commits in $base..HEAD. Fix what is wrong or does not follow the ticket, a bug first with a failing unit test. Run the full test. Commit on this branch, do not merge." || stop "$item: review failed"
  [ -z "$(git status --porcelain)" ] || stop "$item: uncommitted changes"
  devenv test > "$trees/logs/$item-test.log" 2>&1 || stop "$item: tests failed"

  echo "$(date +%H:%M) DONE $item" >> "$trees/logs/chain.log"
  base=ticket/$item
done

result="DONE, all tickets are built. The last branch is $base"
