---
name: writing-rust
description: >
  How to write Rust that stays easy to change and does not stop the program at
  one error: errors, the shape of functions and types, ownership, locks, and the
  APIs of the versions we use. Use before writing, changing or reviewing Rust
  code.
paths:
  - "*.rs"
  - "Cargo.toml"
  - "clippy.toml"
---

# Writing Rust

Rust that compiles and passes its test can still stop the whole terminal at one error, or be hard to change. The compiler does not tell you. This skill is about the places where you go there by yourself.

## The way of working

1. **Read before you write.** The function you change, who calls it, and the threads in `ARCHITECTURE.md`. Search for a function that already does it.
2. **Look up what you call.** Every function, method or feature of a crate that you have not seen used in this repository is looked up in the version we use. Not from memory. [scripts/crate-source.sh](scripts/crate-source.sh) prints where its source is, [made-up-function](rules/made-up-function.md) says how to search there.
3. **Write,** with the rules below at hand. Read the rule when you are about to do what its line says.
4. **Run the tools** on each crate you touched, and fix what they report:
   ```sh
   devenv shell -- cargo fmt
   devenv shell -- cargo clippy -p <crate> --all-targets
   devenv shell -- cargo test -p <crate>
   ```
5. **Read your diff** with the "Check yourself" list of every rule it touches. Only your own lines: what was already there is not yours to change.

What the linter reports, the rules here only show how to do right. It checks only what it is set to check, see `Cargo.toml`: it does not see indexing or slicing that can panic.

## Errors

| When you are about to | Rule |
|---|---|
| Write `unwrap` or `expect`, or meet one in the code you copy from | [unwrap](rules/unwrap.md) |
| Write `let _ =`, `.ok();` or `unwrap_or_default()` on a `Result` | [thrown-away-error](rules/thrown-away-error.md) |
| Index, slice or subtract | [hidden-panic](rules/hidden-panic.md) |

## Shape

| When you are about to | Rule |
|---|---|
| Add lines to a function that already does something else | [one-function-does-everything](rules/one-function-does-everything.md) |
| Pass `true` or `false` as an argument | [bool-arguments](rules/bool-arguments.md) |
| Write a `trait`, or a `<T>` | [trait-or-generic-for-one-use](rules/trait-or-generic-for-one-use.md) |

## Types and ownership

| When you are about to | Rule |
|---|---|
| Write `_ =>` in a `match` | [catch-all-arm](rules/catch-all-arm.md) |
| Add `clone()` because the compiler complains | [clone-for-the-compiler](rules/clone-for-the-compiler.md) |
| Turn one number type into another with `as` | [number-cast](rules/number-cast.md) |

## Threads

| When you are about to | Rule |
|---|---|
| Call `lock()` | [lock-held-too-long](rules/lock-held-too-long.md) |

## The tools

| When you are about to | Rule |
|---|---|
| Call a function of a crate or of `std` | [made-up-function](rules/made-up-function.md) |
| Write `#[allow]` | [switched-off-warning](rules/switched-off-warning.md) |
