# TERMINAL AND REPLACEMENT FOR TMUX:

We are going to build a terminal in RUST. We are going to move slowly, understand what's what.
Solving problems, and challenges is what we do. Not suggesting it can't be done.

# GOAL:

One whole instead of loose tools tied together. README.md tells why.

1. **Terminal:** done, v0.1.0.
2. **Core:** keeps running and owns the work. Splits, tabs and sessions that stay alive. It replaces tmux without losing what tmux can do. The window is one way to look at it.
3. **More than a terminal:** what that becomes, we find out later.

We build our own core. Others, such as herdr-core, are only an example of how to solve something.

# FRAMEWORK:

- Rust : 1.101.0
- GPUI : 0.3.0 (Linux)
- async-channel : 2.5.0
- base64 : 0.23.1
- libghostty-vt : 1.1.0
- libghostty-rs : d02969b (GitHub)
- parking_lot : 0.12.5
- rustix : 1.1.7
- serde: V1.0.230
- toml : 0.9.8

# TESTING:

- Not a whole lot of agent tests.
- Human tests.
- Make sure that within devenv if something is build, it can be started.

| Crate | Tested by |
|---|---|
| `pty` | Unit tests, with a real PTY |
| `vt` | Unit tests: bytes in, terminal state out |
| `window` | Human, and unit tests for keys, the mouse and closing |
| `settings` | Unit tests: a file in, settings or an error out |
| `terminal` | Human |

- Unit tests are in `src/tests.rs` of each crate.
- A ticket's "Expected" says what someone notices. The builder chooses the unit tests.
- A bug gets a unit test that fails first, then the fix.
- For a human test, the ticket says what to do and what you should see.
