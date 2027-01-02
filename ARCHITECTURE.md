# ARCHITECTURE

One Cargo workspace. Each part is a crate in `crates/`, created when its first ticket needs it.
Versions are pinned in the root `Cargo.toml`.

| Crate | Uses | Owns |
|---|---|---|
| `terminal` | the crates below | The program: starts and connects the parts |
| `pty` | rustix | The PTY and the shell process |
| `vt` | libghostty-vt | The terminal state: grid, cursor, colours, scrollback |
| `window` | GPUI | The window, drawing, keyboard and mouse |
| `settings` | serde, toml | The settings file and its defaults, from `config.toml`. Finds the installed font with fontconfig (`fc-match`, `fc-list`) |

`pty` and `vt` never depend on `window`.

`engine/` is not part of the terminal: it is the new engine for tickets, in TypeScript, beside the tools in `.pi/`. `agreement.ts` has the types and paths that all its parts use, with an example. `flow.ts` reads a flow from YAML, with `yq`, and refuses a wrong one. `memory.ts` keeps the tickets and their runs, with what each run cost, in one SQLite file. `node engine/memory.ts [ticket]` shows the runs. `board.ts` reads its tickets from the board and writes under them, with the account and the rules of the tools in `.pi/`.

`node engine/main.ts <flow>` is the engine itself. At each look it takes the results of the runs that ended, reads the board, and then `decide.ts` says for each ticket what happens now, from its own flow, its runs and its place on the board. `main.ts` does that. It writes in the memory before it starts something, so it can be killed at any moment. The unit of a run shows by a file in the run folder that it started, and only one unit can do that for each start. A lock on `engine.lock` in its folder keeps a second engine out. `status` and `again` are other processes, that only use the memory.

`agent.ts` does one step with `pi`, and takes the outcome and the costs from its session.

`flow.yaml` is the flow of one ticket. `install.sh` makes the engine a service of the user from `terminal-engine.service`, and runs it in the main folder in `devenv shell`. A run is a unit of its own, so it goes on when the service starts again.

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
  settings/         serde, toml: settings file
    src/lib.rs
engine/             the new engine for tickets
  flow.yaml         the flow of one ticket
  install.sh        installs and starts the service
  terminal-engine.service  the service, without its folder
  agreement.ts      the types and paths of its parts
  main.ts           the engine: looks, and does what is decided
  decide.ts         what a ticket does now
  job.ts            what the program of a new try gets to know
  status.ts         what the user sees of every ticket
  board.ts          reads its tickets from the board, writes under them
  flow.ts           reads and checks a flow
  agent.ts          one step with an agent
  step-done.ts      the tool with which the agent ends it, loaded by pi
  profiles/         what each kind of agent is told
  memory.ts         SQLite: tickets, runs and their cost
  script.ts         reads the job of a script and writes its result
  steps/            one script for each step of the flow that needs no agent
  units.ts          a run as a `systemd` unit of the user: start, look, stop
```

# Data flow

```
Output:  shell -> pty -> vt -> window
Input:   window -> vt -> pty -> shell
Replies: vt -> pty -> shell
Clipboard: vt -> window, and for a read: window -> pty -> shell
Links:   vt -> window, and a click: terminal -> the program that opens it
Alerts:  vt -> window -> the desktop, or terminal -> the bell command
Search:  window -> vt
Resize:  window -> vt and pty
```

- `pty` only passes on raw bytes.
- `vt` turns output into terminal state, and keys, the mouse and focus into bytes.
- `window` draws a copy of one frame, taken from `vt`.
- When a program starts drawing, `vt` keeps the last complete frame and gives that one until the program is done.
- `terminal` connects the crates. Only `window` uses another crate: the types `Frame`, `Capture`, `KeyPress`, `Scroll`, `Select`, `Pointer`, `MouseEvent`, `MouseAction`, `MouseButton`, `ClipboardRequest`, `Alert`, `Link` and `Find` of `vt`.

# Threads

| Thread | Runs |
|---|---|
| main | `window`: draws frames, handles keys and resize |
| reader | Reads from `pty` and feeds the bytes to `vt` |
| writer | Writes bytes to `pty` |
| waiter | Waits until the shell exits |

- `vt` is shared between main and reader, behind one fair lock: whoever waits gets the next turn.
- reader holds the lock for one chunk of output at a time. That includes the copy of a frame when a program starts drawing.
- main holds the lock only to update its frame, read the title, find a link, search, encode a key, the mouse or focus, scroll, select, copy, paste or resize.
- Nobody draws, reads from `pty` or writes to `pty` while holding the lock.
- main and reader send bytes for the shell to writer through a channel.
- reader tells main when there is something new to draw, what programs want from the clipboard, and their bell and notifications.
- waiter tells main when the shell has exited, also when background processes still run.

# Checks

The git hook of devenv refuses a commit that `cargo fmt` or `clippy` finds wrong, and `devenv test` runs the same hook. The lints are in the root `Cargo.toml`, their limits in `clippy.toml`. Every crate takes them over with `[lints] workspace = true`.

A second hook, `.pi/extensions/tickets/commit-hook.ts`, refuses a new commit with a wrong name, without our signature, or with the path of a home folder. The rules are in `rules.ts`. `install-commit-check.sh` puts it in the config of git, not in the hooks folder: an older worktree can not put an old hook over it.

`crates/terminal/tests/real_terminal` runs the real program on an invisible screen with its own clipboard, from start to close, with the keys of `wtype` and a mouse of its own. It draws with the software driver lavapipe, here and in CI, which has no graphics card. After 25 seconds `timeout` ends the screen, and every step that still waits ends with it.

`engine/whole-way.test.ts` lets the real engine bring one ticket from its column to `main`, with `flow.yaml` and real git, and kills the engine twice on the way. GitHub, `pi` and `systemd` are played by the `*-in-test.ts` files beside it, and a look comes sooner than in `flow.yaml`. After 30 seconds at one step it stops, and says at which.

Only one test of the whole way runs at a time on a computer: `real_terminal`, `whole-way.test.ts`, or those of the ticket tools that play the board. Each one locks the file `/tmp/terminal-whole-way.lock` first, and the lock is gone when its process ends. One that hangs is ended after 25 seconds, and the engine and the ticket tools after 10 minutes.

CI tests the push of a `ticket/**` branch, pull requests to `main`, and the merge queue of GitHub. A ticket is pushed as it is merged with `dev`, and after the review that same commit becomes `dev`. So the push of `dev` and of `to-main` starts nothing. A pull request runs no tests when its branch has all of `main` and its commit was green at the push of that same branch.

When every file that was changed is in `.pi/` or is a document, CI only tests the ticket tools, without Nix. A ticket is compared with `dev`, a pull request with `main`. A document is a `*.md` file or `LICENSE`, but not `docs/settings.md`: a test of Rust reads it. A branch that ends in `-start` is always tested in full, and so is the merge queue.

CI takes its caches of Nix and Cargo from `main`: after each merge the workflow Test fills them there, without running the tests. Branches only read them.
