# How tests work here

## Contents

- Where they are, and how to run them
- vt
- window
- pty
- settings
- Ticket tools

## Where they are, and how to run them

Rust tests are in `crates/<crate>/src/tests.rs`, included from `lib.rs` with `mod tests;`. They start with `use super::*;`. A test is a plain `#[test]` with a name that is a sentence about what the user gets: `lines_follow_the_width`, `bell_runs_the_command`. The `terminal` crate only starts and connects the parts and has one test, `tests/real_terminal`, that runs the real program from start to close: logic that needs a test belongs in another crate.

The tests of the ticket tools are in `.pi/extensions/tickets/rules.test.ts`, with `node:test` and `node:assert/strict`.

```sh
devenv shell -- cargo test -p vt                  # one crate
devenv shell -- cargo test -p vt bell_is_passed   # tests with this in their name
devenv shell -- node --test .pi/extensions/tickets/rules.test.ts
devenv shell -- node --test --test-name-pattern="refused" .pi/extensions/tickets/rules.test.ts
```

Test what the ticket touches. `devenv test` is only run when you are asked to. With a name filter, read the count: a filter that matches nothing is green with `0 passed`.

**A test of the whole way** is `tests/real_terminal`, `engine/whole-way.test.ts`, and every test of the ticket tools that uses `playBoard`. Only one process at a time runs those on this computer: the next one waits for its turn by itself. So the full `rules.test.ts` can stand still for a while. Run only your unit tests with a name filter, and start the full run in the background (`> /tmp/<ticket>.log 2>&1 &`) while you go on.

No test opens a window on the screen of the user.

## vt

A real `Vt`, with libghostty inside. Feed it what a program would send, and read what the user would see or what the shell would get.

- In: `vt.write(b"\x1b[31mred")`, `vt.resize`, `vt.paste`, keys through `encode`.
- Out: `screen(&vt)` for the text, `frame(&vt)` for cells and cursor, the `replies` receiver for bytes to the shell, the receivers of `with_clipboard` and `with_alerts` for requests to the window.
- Helpers at the bottom of `tests.rs`: `no_clipboard`, `no_alerts`, `select`, `selected_columns`, `first_row`. Use them, and add one there when you need the same setup a second time.

## window

`gpui::TestAppContext` gives a window without a screen. `open_window` makes a `TerminalView` with test settings.

- Keys and mouse go in through `view.key_down` and the events of `VisualTestContext`.
- `Session` is the set of closures through which the window talks to the shell and `vt`. `session()` gives one that does nothing. Replace only the closure you look at, with `..session()`. A real `Vt` can sit behind it, as in `bytes_for`.
- `cx.run_until_parked()` runs what was spawned. Without it, what goes through a channel has not happened yet.
- The test platform records what would go to the desktop: `cx.shown_system_notifications()`, `cx.window_title()`, `cx.windows()`.
- Drawing that is plain arithmetic is tested on the rectangles or pixels, see `table_lines_connect_in_every_size`.

## pty

A real PTY and real programs: `open()`, `spawn` with `sh -c`, and the shell itself tells what it sees (`stty size`, `test -t 0`). `read_until` waits for output; it comes in pieces, so never expect it in one `read`.

## settings

`parse(text)` with `VALID`, a file with nearly every setting, and `VALID.replace(..)` to change one line. What is left out of a text comes from the defaults, so a test that a setting is read uses another value than `config.toml` has. A wrong value is expected to be refused with a message that names it. `load` takes paths, and `installed_font` asks the real fontconfig of devenv.

A new setting is read by a test and has its row in `docs/settings.md` (`every_setting_is_on_the_page`).

## Ticket tools

- `rules.ts` is pure: build tickets with `approved(number, blockers, other)` and compare the result.
- Time is an argument. `moment(minute)` and `MINUTE` stand for the clock; nothing sleeps for minutes.
- Git is real: `repository(context)` makes one in a temporary folder.
- Files are real, in `fs.mkdtempSync`, removed with `context.after`.
- Two windows of pi are two real processes, see `two processes that look at the same time start a ticket once`. A restart is reading the file again.
- The computer of a played board never has too much to do, `board.tooMuch` changes that.
- Wait for something with `until(() => ..)`, not with a fixed sleep.
- GitHub is the one thing no test talks to. Keep the decision in a function that gets the tickets as data, and test that.
