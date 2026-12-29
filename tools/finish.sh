#!/usr/bin/env bash
# Merges approved and tested tickets, and cleans up their worktrees and branches.
# Usage: finish.sh <ticket file name without .md>...
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
trees=~/.worktrees/$(basename "$PWD")

[ "$(git branch --show-current)" = feature/terminal ] || { echo "not on feature/terminal"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "there are uncommitted changes"; exit 1; }

for item in "$@"; do
  number=${item%%-*}
  git merge --no-ff -q -m "Merge ticket $number" "ticket/$item"
  sed -i 's/^status: .*/status: Done/' "tickets/$item.md"
  git mv "tickets/$item.md" tickets/archive/
  sed -i "/^- $number /d" tickets/ORDER.md
  git add tickets
  git commit -qm "Ticket $number: done"
done

# Without force: git refuses when something is not committed or not merged.
for item in "$@"; do
  git worktree remove "$trees/$item"
  git branch -qd "ticket/$item"
  echo "$item is merged and cleaned up"
done
