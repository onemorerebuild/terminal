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

make_worktree() { # ticket
  git -C "$repo" worktree add -q --no-checkout "$trees/$1" -b "ticket/$1" "$base"
  cd "$trees/$1"
  # The builders only see the code, ARCHITECTURE.md and their own ticket.
  git sparse-checkout set --no-cone '/*' '!/AGENTS.md' '!/WORKFLOW.md' '!/PLAN.md' '!/.pi/' '!/tools/' '!/tickets/*' "/tickets/$1.md"
  git checkout -q
}

agent() { # model, log, prompt
  pi -p -a --model "anthropic/$1:medium" --append-system-prompt "$repo/tools/builder.md" "$3" > "$trees/logs/$2.log" 2>&1 < /dev/null
}

for item in "$@"; do
  make_worktree "$item"

  agent claude-sonnet-5-6 "$item-build" "Build 'tickets/$item.md'. Skip the full test." || stop "$item: build failed"
  [ -n "$(git log --oneline "$base..HEAD")" ] || stop "$item: no commit"

  agent claude-opus-5-6 "$item-review" "Review 'tickets/$item.md', the commits in $base..HEAD. Fix what is wrong. Run the full test." || stop "$item: review failed"
  [ -z "$(git status --porcelain)" ] || stop "$item: uncommitted changes"
  devenv test > "$trees/logs/$item-test.log" 2>&1 || stop "$item: tests failed"

  echo "$(date +%H:%M) DONE $item" >> "$trees/logs/chain.log"
  base=ticket/$item
done

result="DONE, all tickets are built. The last branch is $base"
