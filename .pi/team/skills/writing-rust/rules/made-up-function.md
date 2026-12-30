# Look it up in the version we use

A function that does not exist is stopped by the compiler, after you built on it. Worse is what compiles and means something else now: a default, a feature flag, what an empty value does. GPUI and `libghostty-vt` change fast, and what you remember is from another version, or from nowhere.

## Where to look

1. **This repository.** Search how we call it already.
2. **The source of the crate.** The versions in the root `Cargo.toml` count. This prints where the source of the locked version is:
   ```sh
   devenv shell -- .pi/team/skills/writing-rust/scripts/crate-source.sh gpui
   ```
   Search there with `grep -rn "fn name" <folder>/src`. The `examples/` next to it show how it is meant. A feature that is off in our `Cargo.toml` is not there.
3. **`std`:** our Rust version is in `devenv.nix`. Its pages are at `https://doc.rust-lang.org/<version>/std/`.

Pages about "the latest version" are about another version.

## Wrong

> "rustix has `pty::openpty`, it gives both ends."

Written from memory of another library.

## Right

> `grep -rn "pub fn " <rustix 1.1.7>/src/pty.rs` shows `openpt`, `grantpt`, `unlockpt`, `ptsname` and `ioctl_tiocgptpeer`, and no `openpty`.

A dependency that is new or gets a new version is pinned with `=` in the root `Cargo.toml`.

## Check yourself

- [ ] Is every new call seen in our code or in the source of our version?
- [ ] Did you read what it does on failure and on empty input, not only its name?
- [ ] Is the feature that holds it switched on?
