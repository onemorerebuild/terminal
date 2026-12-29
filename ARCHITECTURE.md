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

# Data flow

```
Output:  shell -> pty -> vt -> window
Input:   window -> vt -> pty -> shell
Replies: vt -> pty -> shell
Resize:  window -> vt and pty
```

- `pty` only passes on raw bytes.
- `vt` turns output into terminal state, and keys into bytes.
- `window` draws the state of `vt` and keeps no copy of its own.
- `terminal` connects the crates. They do not call each other.
