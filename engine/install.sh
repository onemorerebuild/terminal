#!/usr/bin/env bash
# Installs the engine as a service of the user and starts it, again when it already runs.
set -euo pipefail

here=$(dirname "$(realpath "$0")")
# Also from a worktree, the service runs in the main folder
folder=$(dirname "$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)")
units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"

mkdir -p "$units"
sed "s|@FOLDER@|$folder|" "$here/terminal-engine.service" >"$units/terminal-engine.service"
systemctl --user daemon-reload
systemctl --user enable terminal-engine
systemctl --user restart terminal-engine
