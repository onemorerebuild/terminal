#!/usr/bin/env bash
# Prints the version and source folder of a crate as locked in Cargo.lock.
set -euo pipefail

cargo metadata --format-version 1 --locked | node -e '
const name = process.argv[1];
const { packages } = JSON.parse(require("fs").readFileSync(0, "utf8"));
const found = packages.filter((p) => p.name === name);
if (!found.length) {
  console.error(name + ": not a dependency of this workspace");
  process.exit(1);
}
for (const p of found) {
  console.log(p.version, require("path").dirname(p.manifest_path));
}
' "${1:?usage: crate-source.sh <crate>}"
