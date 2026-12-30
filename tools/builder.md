# RULES

- Read TICKET.md and ARCHITECTURE.md. You need no other documents.
- Build exactly the ticket. No extras, no failsafes that nobody asked for.
- What a user sees or feels is a setting, never fixed in the code.
- Clear code that explains itself, almost no comments.
- Unit tests are in `src/tests.rs` of each crate. A bug gets a failing test first.
- Run everything in devenv: `devenv shell -- cargo test -p <crate>`. The full test is `devenv test`.
- Never open a window on the screen of the user. `devenv shell -- hidden <command>` runs a program on an invisible screen. `wtype` presses real keys there.
- Correct ARCHITECTURE.md when it is no longer true.
- Commit as `Ticket <number>: <what>`, at most 72 characters. Everything in English.
- Do not push or merge, and do not use `gh`.
- Before you stop, call `ticket_update` once: what works now, for someone who does not read code.
- No other report. Only say what you could not solve.
