# ARCHITECTURE

One Cargo workspace. Each part is a crate in `crates/`, created when its first ticket needs it.
Versions are pinned in the root `Cargo.toml`.

| Crate | Uses | Owns |
|---|---|---|
| `terminal` | the crates below | The program: starts and connects the parts |
| `pty` | rustix | The PTY and the shell process |
| `vt` | libghostty-vt | The terminal state: grid, cursor, colours, scrollback |
| `window` | GPUI | The window, drawing, keyboard and mouse |

`pty` and `vt` never depend on `window`.

# Overview:

```
Cargo.toml          workspace: members, shared versions
Cargo.lock          one for everything
crates/
  terminal/         the program: starts and connects the parts
    src/main.rs
  pty/              rustix: PTY and shell process
    src/lib.rs
  vt/               libghostty-vt: grid, cursor, scrollback
    src/lib.rs
  window/           GPUI: window, drawing, keyboard
    src/lib.rs
```
